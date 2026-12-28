from __future__ import annotations

import contextlib
import hashlib
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field, HttpUrl

from app.core.errors import AppError, NotFoundError
from app.core.logging import request_id_ctx
from app.core.redis import get_cache_service
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, require_roles
from app.core.supabase import check_supabase_readiness, get_supabase_admin
from app.monitoring.resource_monitor import collect_resource_snapshot
from app.security.ip_management import blocked_ip_registry

router = APIRouter(prefix="/admin/security", tags=["Security Centre"])

_load_runs: dict[str, dict[str, Any]] = {}


class IncidentActionRequest(BaseModel):
    notes: str | None = Field(default=None, max_length=2000)


class BlockIPRequest(BaseModel):
    ip_address: str = Field(min_length=7, max_length=45)
    reason: str = Field(min_length=4, max_length=500)
    duration_minutes: int = Field(default=15, ge=1, le=1440)
    incident_id: str | None = None


class LoadTestRequest(BaseModel):
    target_url: HttpUrl
    profile: Literal["SMOKE", "NORMAL", "CONCURRENCY", "GRADUAL", "ENDPOINT", "RECOVERY"] = "SMOKE"
    virtual_users: int = Field(default=5, ge=1, le=10)
    request_rate: int = Field(default=5, ge=1, le=20)
    duration_seconds: int = Field(default=30, ge=10, le=60)
    ramp_up_seconds: int = Field(default=10, ge=0, le=30)
    max_request_count: int = Field(default=300, ge=1, le=1000)


def _safe_table_rows(client: Any, table: str, **kwargs: Any) -> list[dict[str, Any]]:
    try:
        query = client.table(table).select(kwargs.pop("select", "*"))
        if "order" in kwargs:
            query = query.order(kwargs["order"], desc=kwargs.get("desc", False))
        if "limit" in kwargs:
            query = query.limit(kwargs["limit"])
        return list(query.execute().data or [])
    except Exception:
        return []


@router.get("/overview", response_model=APIResponse[dict[str, Any]])
async def security_overview(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    resources = collect_resource_snapshot()
    database = check_supabase_readiness()
    redis = get_cache_service().ping()
    db_ok = database.get("status") == "connected"
    redis_ok = redis.get("status") in ("connected", "unconfigured")

    incidents: list[dict[str, Any]] = []
    alerts: list[dict[str, Any]] = []
    blocked: list[dict[str, Any]] = []
    with contextlib.suppress(Exception):
        client = get_supabase_admin()
        incidents = _safe_table_rows(
            client, "security_incidents", select="id,severity,status,created_at,title,category",
            order="created_at", desc=True, limit=20,
        )
        alerts = _safe_table_rows(
            client, "system_alerts", select="id,severity,status,title,created_at",
            order="created_at", desc=True, limit=20,
        )
        blocked = _safe_table_rows(
            client, "blocked_ip_addresses", select="id,ip_address,reason,expires_at,is_active",
            order="created_at", desc=True, limit=100,
        )

    active_incidents = sum(1 for item in incidents if item.get("status") in ("OPEN", "ACKNOWLEDGED", "REOPENED"))
    active_blocks = sum(
        1 for item in blocked
        if item.get("is_active") and str(item.get("expires_at", "")) > datetime.now(UTC).isoformat()
    )
    return APIResponse(data={
        "overall_status": "HEALTHY" if db_ok and redis_ok else "DEGRADED",
        "backend_availability": "AVAILABLE",
        "frontend_availability": "UNAVAILABLE",
        "database": database,
        "redis": redis,
        "resources": resources,
        "active_api_requests": "UNAVAILABLE",
        "average_api_response_time": "UNAVAILABLE",
        "failed_request_count": "UNAVAILABLE",
        "rate_limit_violations": "UNAVAILABLE",
        "suspicious_ip_activity": "UNAVAILABLE",
        "authentication_failures": "UNAVAILABLE",
        "blocked_requests": active_blocks,
        "active_security_incidents": active_incidents,
        "recent_alerts": alerts,
        "source": resources["source"],
        "collected_at": resources["collected_at"],
    })


@router.get("/metrics", response_model=APIResponse[dict[str, Any]])
async def security_metrics(
    window: Literal["15m", "1h", "24h", "7d"] = Query(default="1h"),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    resources = collect_resource_snapshot()
    hours = {"15m": 0.25, "1h": 1, "24h": 24, "7d": 168}[window]
    return APIResponse(data={
        "window": window,
        "collected_since": (datetime.now(UTC) - timedelta(hours=hours)).isoformat(),
        "samples": [resources] if window in ("15m", "1h") else [],
        "source": resources["source"],
        "collection_time": resources["collected_at"],
        "note": "Only real host measurements are shown. Historical persistence requires the collection schedule to run.",
    })


@router.get("/incidents", response_model=APIResponse[list[dict[str, Any]]])
async def list_incidents(
    severity: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    query = client.table("security_incidents").select("*").order("created_at", desc=True).limit(200)
    if severity:
        query = query.eq("severity", severity.upper())
    if status_filter:
        query = query.eq("status", status_filter.upper())
    rows = query.execute().data or []
    return APIResponse(data=list(rows))


@router.get("/incidents/{incident_id}", response_model=APIResponse[dict[str, Any]])
async def incident_detail(
    incident_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    rows = (
        get_supabase_admin()
        .table("security_incidents").select("*").eq("id", incident_id).limit(1).execute().data or []
    )
    if not rows:
        raise NotFoundError("Incident not found.", code="INCIDENT_NOT_FOUND")
    return APIResponse(data=rows[0])


def _incident_action(incident_id: str, admin: AuthenticatedUser, action: str, notes: str | None) -> dict[str, Any]:
    client = get_supabase_admin()
    rows = client.table("security_incidents").select("*").eq("id", incident_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Incident not found.", code="INCIDENT_NOT_FOUND")
    now = datetime.now(UTC).isoformat()
    updates: dict[str, Any] = {"updated_at": now}
    if action == "acknowledge":
        updates.update({"status": "ACKNOWLEDGED", "acknowledged_by": admin.user_id, "acknowledged_at": now})
    elif action == "resolve":
        updates.update({"status": "RESOLVED", "resolution_status": "RESOLVED", "resolved_by": admin.user_id, "resolved_at": now})
    elif action == "reopen":
        updates.update({"status": "REOPENED", "resolution_status": "OPEN", "resolved_by": None, "resolved_at": None})
    if notes:
        updates["administrator_notes"] = notes
    updated = client.table("security_incidents").update(updates).eq("id", incident_id).execute().data or []
    client.table("security_events").insert({
        "actor_id": admin.user_id,
        "event_type": f"INCIDENT_{action.upper()}",
        "severity": "INFO",
        "outcome": "SUCCESS",
        "target_id": incident_id,
        "request_id": request_id_ctx.get(),
        "metadata": {"notes": notes[:200] if notes else None},
    }).execute()
    return updated[0] if updated else {**rows[0], **updates}


@router.post("/incidents/{incident_id}/acknowledge", response_model=APIResponse[dict[str, Any]])
async def acknowledge_incident(
    incident_id: str,
    body: IncidentActionRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return APIResponse(data=_incident_action(incident_id, admin, "acknowledge", body.notes))


@router.post("/incidents/{incident_id}/resolve", response_model=APIResponse[dict[str, Any]])
async def resolve_incident(
    incident_id: str,
    body: IncidentActionRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return APIResponse(data=_incident_action(incident_id, admin, "resolve", body.notes))


@router.post("/incidents/{incident_id}/reopen", response_model=APIResponse[dict[str, Any]])
async def reopen_incident(
    incident_id: str,
    body: IncidentActionRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return APIResponse(data=_incident_action(incident_id, admin, "reopen", body.notes))


@router.get("/blocked-ips", response_model=APIResponse[list[dict[str, Any]]])
async def list_blocked_ips(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin().table("blocked_ip_addresses").select("*")
        .eq("is_active", True).order("created_at", desc=True).execute().data or []
    )
    return APIResponse(data=list(rows))


@router.post("/blocked-ips", response_model=APIResponse[dict[str, Any]], status_code=status.HTTP_201_CREATED)
async def block_ip(
    body: BlockIPRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    expires = datetime.now(UTC) + timedelta(minutes=body.duration_minutes)
    entry = blocked_ip_registry.block(body.ip_address, body.duration_minutes * 60, body.reason, body.incident_id)
    created = client.table("blocked_ip_addresses").insert({
        "ip_address": body.ip_address,
        "reason": body.reason,
        "incident_id": body.incident_id,
        "expires_at": expires.isoformat(),
        "is_active": True,
        "created_by": admin.user_id,
    }).execute().data or []
    return APIResponse(data=created[0] if created else {
        "ip_address": entry.ip_address,
        "reason": entry.reason,
        "expires_at": expires.isoformat(),
        "is_active": True,
    })


@router.delete("/blocked-ips/{block_id}", response_model=APIResponse[dict[str, Any]])
async def unblock_ip(
    block_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = client.table("blocked_ip_addresses").select("*").eq("id", block_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Blocked IP record not found.", code="BLOCKED_IP_NOT_FOUND")
    blocked_ip_registry.unblock(str(rows[0]["ip_address"]))
    now = datetime.now(UTC).isoformat()
    updated = client.table("blocked_ip_addresses").update({
        "is_active": False,
        "removed_by": admin.user_id,
        "removed_at": now,
    }).eq("id", block_id).execute().data or []
    return APIResponse(data=updated[0] if updated else {**rows[0], "is_active": False})


@router.get("/load-tests", response_model=APIResponse[list[dict[str, Any]]])
async def list_load_tests(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    with contextlib.suppress(Exception):
        rows = get_supabase_admin().table("load_test_runs").select("*").order("created_at", desc=True).limit(100).execute().data or []
        if rows:
            return APIResponse(data=list(rows))
    safe_runs = [
        {key: value for key, value in run.items() if key != "authorization_key"}
        for run in list(_load_runs.values())[-100:]
    ]
    return APIResponse(data=safe_runs)


@router.post("/load-tests", response_model=APIResponse[dict[str, Any]], status_code=status.HTTP_201_CREATED)
async def create_load_test(
    body: LoadTestRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    url = str(body.target_url)
    if not url.startswith(("http://localhost", "http://127.0.0.1", "https://staging.", "https://")):
        raise AppError("UNAPPROVED_TARGET", "Only approved staging or localhost endpoints may be tested.", 400)
    # Production targets require an explicit staged hostname and are never auto-approved.
    if "staging" not in url.lower() and not url.startswith(("http://localhost", "http://127.0.0.1")):
        raise AppError("PRODUCTION_LOAD_TEST_DISABLED", "Production load testing is disabled.", 403)

    test_id = str(uuid.uuid4())
    authorization = hashlib.sha256(f"{test_id}:{admin.user_id}:{time.time_ns()}".encode()).hexdigest()
    run = {
        "id": test_id,
        "environment": "STAGING",
        "profile": body.profile,
        "target_url": url,
        "virtual_users": body.virtual_users,
        "request_rate": body.request_rate,
        "duration_seconds": body.duration_seconds,
        "ramp_up_seconds": body.ramp_up_seconds,
        "max_request_count": body.max_request_count,
        "status": "PENDING",
        "authorization_key": authorization,
        "created_by": admin.user_id,
        "created_at": datetime.now(UTC).isoformat(),
    }
    _load_runs[test_id] = run
    with contextlib.suppress(Exception):
        created = get_supabase_admin().table("load_test_runs").insert(run).execute().data or []
        if created:
            run = {**created[0], "authorization_key": authorization}
            _load_runs[test_id] = run
    safe_run = {key: value for key, value in run.items() if key != "authorization_key"}
    return APIResponse(data=safe_run)


@router.post("/load-tests/{test_id}/cancel", response_model=APIResponse[dict[str, Any]])
async def cancel_load_test(
    test_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    run = _load_runs.get(test_id)
    if not run:
        raise NotFoundError("Load test not found.", code="LOAD_TEST_NOT_FOUND")
    run["status"] = "CANCELLED"
    run["finished_at"] = datetime.now(UTC).isoformat()
    with contextlib.suppress(Exception):
        get_supabase_admin().table("load_test_runs").update({
            "status": "CANCELLED", "finished_at": run["finished_at"]
        }).eq("id", test_id).execute()
    safe_run = {key: value for key, value in run.items() if key != "authorization_key"}
    return APIResponse(data=safe_run)


@router.get("/load-tests/{test_id}/results", response_model=APIResponse[dict[str, Any]])
async def load_test_results(
    test_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    if test_id not in _load_runs:
        raise NotFoundError("Load test not found.", code="LOAD_TEST_NOT_FOUND")
    run = _load_runs[test_id]
    with contextlib.suppress(Exception):
        rows = get_supabase_admin().table("load_test_results").select("*").eq("run_id", test_id).limit(1).execute().data or []
        if rows:
            return APIResponse(data=rows[0])
    return APIResponse(data={
        "run_id": test_id,
        "status": run["status"],
        "total_requests": None,
        "successful_requests": None,
        "failed_requests": None,
        "note": "No worker-generated measurements are available. Do not interpret this as a test result.",
    })
