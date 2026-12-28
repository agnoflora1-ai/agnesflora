from __future__ import annotations

import contextlib
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, Self
from urllib.parse import quote, urlsplit

import httpx
from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.config import Settings, get_settings
from app.core.errors import AppError, NotFoundError
from app.core.logging import request_id_ctx
from app.core.redis import get_cache_service
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, require_roles
from app.core.supabase import check_supabase_readiness, get_supabase_admin
from app.monitoring.resource_monitor import collect_resource_snapshot
from app.security.ip_management import blocked_ip_registry

router = APIRouter(prefix="/admin/security", tags=["Security Centre"])


class IncidentActionRequest(BaseModel):
    notes: str | None = Field(default=None, max_length=2000)


class BlockIPRequest(BaseModel):
    ip_address: str = Field(min_length=7, max_length=45)
    reason: str = Field(min_length=4, max_length=500)
    duration_minutes: int = Field(default=15, ge=1, le=1440)
    incident_id: str | None = None


class LoadTestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    environment_id: Literal["staging-api", "staging-web"]
    profile: Literal["SMOKE", "NORMAL", "GRADUAL", "RECOVERY"] = "SMOKE"
    scenario: Literal["HEALTH", "PUBLIC_READ_ONLY", "PUBLIC_VISITOR"] = "HEALTH"
    virtual_users: int = Field(default=1, ge=1, le=10)
    request_rate: int = Field(default=1, ge=1, le=5)
    duration_seconds: int = Field(default=10, ge=10, le=60)
    ramp_up_seconds: int = Field(default=2, ge=0, le=30)
    max_request_count: int = Field(default=10, ge=1, le=1000)
    idempotency_key: str | None = Field(
        default=None,
        min_length=8,
        max_length=128,
        pattern=r"^[A-Za-z0-9._:-]+$",
    )

    @model_validator(mode="after")
    def validate_profile_budget(self) -> Self:
        profile_limits = {
            "SMOKE": (2, 15, 1, 15),
            "NORMAL": (5, 30, 2, 60),
            "GRADUAL": (10, 60, 5, 1000),
            "RECOVERY": (2, 30, 1, 30),
        }
        max_users, max_duration, max_rate, max_requests = profile_limits[self.profile]
        if (
            self.virtual_users > max_users
            or self.duration_seconds > max_duration
            or self.request_rate > max_rate
            or self.max_request_count > max_requests
        ):
            raise ValueError(f"{self.profile} profile exceeds its server-side safety budget.")
        if self.profile == "RECOVERY":
            expected_scenario = (
                "PUBLIC_VISITOR" if self.environment_id == "staging-web" else "HEALTH"
            )
            if self.scenario != expected_scenario or self.max_request_count < 2:
                raise ValueError("Recovery requires health checks and a separate recovery request.")
        return self


def _is_staging_origin(target: str | None) -> bool:
    if not target:
        return False
    parsed = urlsplit(target)
    return bool(
        parsed.scheme == "https"
        and parsed.hostname
        and "staging" in parsed.hostname.lower()
        and not parsed.username
        and not parsed.password
        and not parsed.query
        and not parsed.fragment
        and parsed.path in ("", "/")
    )


def _github_actions_configured(settings: Settings) -> bool:
    repository = settings.load_test_github_repository or ""
    return bool(
        re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository)
        and settings.load_test_github_token
        and settings.load_test_github_workflow
        and settings.load_test_github_ref
    )


def _dispatch_load_test_job(settings: Settings, job_id: str) -> None:
    repository = settings.load_test_github_repository
    workflow = quote(settings.load_test_github_workflow, safe="")
    url = f"https://api.github.com/repos/{repository}/actions/workflows/{workflow}/dispatches"
    try:
        response = httpx.post(
            url,
            headers={
                "Accept": "application/vnd.github+json",
                "Authorization": f"Bearer {settings.load_test_github_token}",
                "X-GitHub-Api-Version": "2026-03-10",
            },
            json={
                "ref": settings.load_test_github_ref,
                "inputs": {"job_id": job_id},
            },
            timeout=httpx.Timeout(10.0, connect=3.0),
            follow_redirects=False,
        )
    except httpx.HTTPError as exc:
        raise RuntimeError("Could not contact GitHub Actions to dispatch the worker.") from exc
    if response.status_code != status.HTTP_204_NO_CONTENT:
        raise RuntimeError(
            f"GitHub Actions workflow dispatch returned HTTP {response.status_code}."
        )


class WorkerHeartbeatRequest(BaseModel):
    worker_id: str = Field(min_length=1, max_length=100)
    active_job_id: str | None = None
    queue_size: int = Field(ge=0, le=10000)
    timestamp: float
    metrics: dict[str, float | int | None] = Field(default_factory=dict)
    environments: list[Literal["staging-api", "staging-web"]] = Field(default_factory=list)
    targets: dict[Literal["staging-api", "staging-web"], str] = Field(default_factory=dict)


class JobHeartbeatRequest(BaseModel):
    metrics: dict[str, float | int | None]


class LoadTestResultRequest(BaseModel):
    total_requests: int = Field(ge=0, le=1000)
    successful_requests: int = Field(ge=0, le=1000)
    failed_requests: int = Field(ge=0, le=1000)
    requests_per_second: float = Field(ge=0, le=5)
    median_latency_ms: float | None = Field(default=None, ge=0)
    p95_latency_ms: float | None = Field(default=None, ge=0)
    p99_latency_ms: float | None = Field(default=None, ge=0)
    error_rate: float = Field(ge=0, le=100)
    peak_cpu_percent: float = Field(ge=0, le=1000)
    peak_memory_mb: float = Field(ge=0, le=10000)
    duration_seconds: float = Field(ge=0, le=120)
    recovery_time_seconds: float | None = Field(default=None, ge=0, le=30)


class FinishLoadTestRequest(BaseModel):
    status: Literal["COMPLETED", "FAILED", "CANCELLED", "TIMED_OUT", "STOPPED_BY_SAFETY_LIMIT"]
    result: LoadTestResultRequest | None = None
    reason: str | None = Field(default=None, max_length=500)
    logs: str = Field(default="", max_length=8000)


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


def _record_load_test_audit(
    client: Any,
    *,
    job_id: str | None,
    actor_type: Literal["SUPER_ADMIN", "WORKER", "SYSTEM"],
    event_type: str,
    actor_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    client.table("load_test_audit_logs").insert(
        {
            "job_id": job_id,
            "actor_id": actor_id,
            "actor_type": actor_type,
            "event_type": event_type,
            "details": details or {},
        }
    ).execute()


def _require_worker_token(authorization: str | None) -> None:
    expected = get_settings().load_test_worker_token
    if not expected or len(expected) < 32:
        raise AppError(
            "WORKER_UNCONFIGURED",
            "The isolated load-test worker is not configured.",
            status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not authorization or not authorization.startswith("Bearer "):
        raise AppError(
            "WORKER_UNAUTHORIZED", "Worker authentication required.", status.HTTP_401_UNAUTHORIZED
        )
    supplied = authorization[7:].strip()
    if not secrets.compare_digest(supplied, expected):
        raise AppError(
            "WORKER_UNAUTHORIZED", "Worker authentication failed.", status.HTTP_401_UNAUTHORIZED
        )


def _get_load_test_job(client: Any, job_id: str) -> dict[str, Any]:
    rows = client.table("load_test_jobs").select("*").eq("id", job_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Load-test job not found.", code="LOAD_TEST_NOT_FOUND")
    return dict(rows[0])


def _public_load_test_job(row: dict[str, Any]) -> dict[str, Any]:
    return {
        key: value for key, value in row.items() if key not in {"idempotency_key", "created_by"}
    }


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
            client,
            "security_incidents",
            select="id,severity,status,created_at,title,category",
            order="created_at",
            desc=True,
            limit=20,
        )
        alerts = _safe_table_rows(
            client,
            "system_alerts",
            select="id,severity,status,title,created_at",
            order="created_at",
            desc=True,
            limit=20,
        )
        blocked = _safe_table_rows(
            client,
            "blocked_ip_addresses",
            select="id,ip_address,reason,expires_at,is_active",
            order="created_at",
            desc=True,
            limit=100,
        )

    active_incidents = sum(
        1 for item in incidents if item.get("status") in ("OPEN", "ACKNOWLEDGED", "REOPENED")
    )
    active_blocks = sum(
        1
        for item in blocked
        if item.get("is_active") and str(item.get("expires_at", "")) > datetime.now(UTC).isoformat()
    )
    return APIResponse(
        data={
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
        }
    )


@router.get("/metrics", response_model=APIResponse[dict[str, Any]])
async def security_metrics(
    window: Literal["15m", "1h", "24h", "7d"] = Query(default="1h"),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    resources = collect_resource_snapshot()
    hours = {"15m": 0.25, "1h": 1, "24h": 24, "7d": 168}[window]
    return APIResponse(
        data={
            "window": window,
            "collected_since": (datetime.now(UTC) - timedelta(hours=hours)).isoformat(),
            "samples": [resources] if window in ("15m", "1h") else [],
            "source": resources["source"],
            "collection_time": resources["collected_at"],
            "note": (
                "Only real host measurements are shown. Historical persistence requires "
                "the collection schedule to run."
            ),
        }
    )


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
        .table("security_incidents")
        .select("*")
        .eq("id", incident_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError("Incident not found.", code="INCIDENT_NOT_FOUND")
    return APIResponse(data=rows[0])


def _incident_action(
    incident_id: str, admin: AuthenticatedUser, action: str, notes: str | None
) -> dict[str, Any]:
    client = get_supabase_admin()
    rows = (
        client.table("security_incidents").select("*").eq("id", incident_id).limit(1).execute().data
        or []
    )
    if not rows:
        raise NotFoundError("Incident not found.", code="INCIDENT_NOT_FOUND")
    now = datetime.now(UTC).isoformat()
    updates: dict[str, Any] = {"updated_at": now}
    if action == "acknowledge":
        updates.update(
            {"status": "ACKNOWLEDGED", "acknowledged_by": admin.user_id, "acknowledged_at": now}
        )
    elif action == "resolve":
        updates.update(
            {
                "status": "RESOLVED",
                "resolution_status": "RESOLVED",
                "resolved_by": admin.user_id,
                "resolved_at": now,
            }
        )
    elif action == "reopen":
        updates.update(
            {
                "status": "REOPENED",
                "resolution_status": "OPEN",
                "resolved_by": None,
                "resolved_at": None,
            }
        )
    if notes:
        updates["administrator_notes"] = notes
    updated = (
        client.table("security_incidents").update(updates).eq("id", incident_id).execute().data
        or []
    )
    client.table("security_events").insert(
        {
            "actor_id": admin.user_id,
            "event_type": f"INCIDENT_{action.upper()}",
            "severity": "INFO",
            "outcome": "SUCCESS",
            "target_id": incident_id,
            "request_id": request_id_ctx.get(),
            "metadata": {"notes": notes[:200] if notes else None},
        }
    ).execute()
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
        get_supabase_admin()
        .table("blocked_ip_addresses")
        .select("*")
        .eq("is_active", True)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.post(
    "/blocked-ips", response_model=APIResponse[dict[str, Any]], status_code=status.HTTP_201_CREATED
)
async def block_ip(
    body: BlockIPRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    expires = datetime.now(UTC) + timedelta(minutes=body.duration_minutes)
    entry = blocked_ip_registry.block(
        body.ip_address, body.duration_minutes * 60, body.reason, body.incident_id
    )
    created = (
        client.table("blocked_ip_addresses")
        .insert(
            {
                "ip_address": body.ip_address,
                "reason": body.reason,
                "incident_id": body.incident_id,
                "expires_at": expires.isoformat(),
                "is_active": True,
                "created_by": admin.user_id,
            }
        )
        .execute()
        .data
        or []
    )
    return APIResponse(
        data=created[0]
        if created
        else {
            "ip_address": entry.ip_address,
            "reason": entry.reason,
            "expires_at": expires.isoformat(),
            "is_active": True,
        }
    )


@router.delete("/blocked-ips/{block_id}", response_model=APIResponse[dict[str, Any]])
async def unblock_ip(
    block_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = (
        client.table("blocked_ip_addresses").select("*").eq("id", block_id).limit(1).execute().data
        or []
    )
    if not rows:
        raise NotFoundError("Blocked IP record not found.", code="BLOCKED_IP_NOT_FOUND")
    blocked_ip_registry.unblock(str(rows[0]["ip_address"]))
    now = datetime.now(UTC).isoformat()
    updated = (
        client.table("blocked_ip_addresses")
        .update(
            {
                "is_active": False,
                "removed_by": admin.user_id,
                "removed_at": now,
            }
        )
        .eq("id", block_id)
        .execute()
        .data
        or []
    )
    return APIResponse(data=updated[0] if updated else {**rows[0], "is_active": False})


@router.get("/worker-status", response_model=APIResponse[dict[str, Any]])
async def load_test_worker_status(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    cache = get_cache_service()
    heartbeat = cache.get_load_test_worker_heartbeat()
    try:
        queue_size = cache.load_test_queue_size()
    except Exception as exc:
        raise AppError(
            "QUEUE_UNAVAILABLE",
            "Could not read the isolated worker queue status.",
            status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from exc
    heartbeat_age = (
        max(0, round(datetime.now(UTC).timestamp() - float(heartbeat.get("timestamp", 0)), 1))
        if heartbeat
        else None
    )
    runner_ready = (
        settings.load_testing_enabled
        and bool(settings.load_test_worker_token and len(settings.load_test_worker_token) >= 32)
        and _github_actions_configured(settings)
    )
    heartbeat_fresh = heartbeat_age is not None and heartbeat_age <= 60
    return APIResponse(
        data={
            "available": runner_ready,
            "health": "HEALTHY"
            if heartbeat_fresh
            else "ON_DEMAND_READY"
            if runner_ready
            else "DISABLED"
            if not settings.load_testing_enabled
            else "UNAVAILABLE",
            "worker_id": heartbeat.get("worker_id")
            if heartbeat_fresh
            else "GitHub Actions"
            if runner_ready
            else None,
            "active_job_id": heartbeat.get("active_job_id") if heartbeat_fresh else None,
            "queue_size": queue_size,
            "last_heartbeat_age_seconds": heartbeat_age,
            "environments": heartbeat.get("environments", []) if heartbeat_fresh else [],
            "cpu_percent": (heartbeat.get("metrics") or heartbeat).get("cpu_percent")
            if heartbeat_fresh
            else None,
            "memory_mb": (heartbeat.get("metrics") or heartbeat).get("memory_mb")
            if heartbeat_fresh
            else None,
        }
    )


@router.get("/environments", response_model=APIResponse[list[dict[str, Any]]])
async def list_load_test_environments(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    settings = get_settings()
    rows = (
        get_supabase_admin()
        .table("load_test_environments")
        .select("id,display_name,enabled")
        .eq("enabled", True)
        .execute()
        .data
        or []
    )
    configured_targets = {
        "staging-api": _is_staging_origin(settings.load_test_staging_api_url),
        "staging-web": _is_staging_origin(settings.load_test_staging_web_url),
    }
    runner_ready = (
        settings.load_testing_enabled
        and bool(settings.load_test_worker_token and len(settings.load_test_worker_token) >= 32)
        and _github_actions_configured(settings)
    )
    return APIResponse(
        data=[
            row
            for row in rows
            if runner_ready and configured_targets.get(str(row.get("id")), False)
        ]
    )


@router.get("/load-tests", response_model=APIResponse[list[dict[str, Any]]])
@router.get("/history", response_model=APIResponse[list[dict[str, Any]]])
async def list_load_tests(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("load_test_jobs")
        .select("*")
        .order("created_at", desc=True)
        .limit(100)
        .execute()
        .data
        or []
    )
    return APIResponse(data=[_public_load_test_job(dict(row)) for row in rows])


@router.post(
    "/load-tests",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_load_test(
    body: LoadTestRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    if not settings.load_testing_enabled:
        raise AppError(
            "LOAD_TESTING_DISABLED",
            "Load testing is disabled until explicitly enabled for the staging runner.",
            503,
        )
    if not settings.load_test_worker_token or len(settings.load_test_worker_token) < 32:
        raise AppError(
            "WORKER_UNCONFIGURED", "The isolated load-test worker is not configured.", 503
        )
    if not _github_actions_configured(settings):
        raise AppError(
            "WORKER_UNCONFIGURED", "The GitHub Actions worker dispatcher is not configured.", 503
        )
    if not get_cache_service().is_available:
        raise AppError("QUEUE_UNAVAILABLE", "Load-test jobs require the Upstash Redis queue.", 503)

    configured_target = (
        settings.load_test_staging_api_url
        if body.environment_id == "staging-api"
        else settings.load_test_staging_web_url
    )
    if not configured_target:
        raise AppError(
            "ENVIRONMENT_UNAVAILABLE", "The selected staging environment is not configured.", 503
        )
    if not _is_staging_origin(configured_target):
        raise AppError(
            "ENVIRONMENT_INVALID",
            "Configured load-test origins must be HTTPS staging origins.",
            503,
        )
    env_rows = (
        get_supabase_admin()
        .table("load_test_environments")
        .select("id,enabled")
        .eq("id", body.environment_id)
        .eq("enabled", True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not env_rows:
        raise AppError(
            "ENVIRONMENT_UNAVAILABLE", "The selected staging environment is not enabled.", 400
        )
    if body.max_request_count > body.request_rate * body.duration_seconds:
        raise AppError(
            "REQUEST_BUDGET_EXCEEDED",
            "Maximum requests cannot exceed request rate multiplied by duration.",
            400,
        )

    client = get_supabase_admin()
    if body.idempotency_key:
        duplicate = (
            client.table("load_test_jobs")
            .select("*")
            .eq("idempotency_key", body.idempotency_key)
            .limit(1)
            .execute()
            .data
            or []
        )
        if duplicate:
            return APIResponse(data=_public_load_test_job(dict(duplicate[0])))

    job = {
        "id": str(uuid.uuid4()),
        "idempotency_key": body.idempotency_key,
        "created_by": admin.user_id,
        "environment_id": body.environment_id,
        "profile": body.profile,
        "scenario": body.scenario,
        "virtual_users": body.virtual_users,
        "request_rate": body.request_rate,
        "duration_seconds": body.duration_seconds,
        "ramp_up_seconds": body.ramp_up_seconds,
        "max_request_count": body.max_request_count,
        "status": "CREATED",
        "expires_at": (datetime.now(UTC) + timedelta(minutes=30)).isoformat(),
    }
    inserted = client.table("load_test_jobs").insert(job).execute().data or []
    if not inserted:
        raise AppError("JOB_CREATE_FAILED", "Could not persist the load-test job.", 503)
    job = dict(inserted[0])
    try:
        _record_load_test_audit(
            client,
            job_id=job["id"],
            actor_id=admin.user_id,
            actor_type="SUPER_ADMIN",
            event_type="JOB_CREATED",
            details={
                "environment_id": body.environment_id,
                "profile": body.profile,
                "scenario": body.scenario,
            },
        )
    except Exception as exc:
        client.table("load_test_jobs").update(
            {
                "status": "FAILED",
                "error_summary": (
                    "Required audit record could not be saved; no test traffic was sent."
                ),
                "finished_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job["id"]).eq("status", "CREATED").execute()
        raise AppError(
            "AUDIT_UNAVAILABLE", "Could not record authorization; no test traffic was sent.", 503
        ) from exc
    client.table("load_test_jobs").update(
        {
            "status": "QUEUED",
            "updated_at": datetime.now(UTC).isoformat(),
        }
    ).eq("id", job["id"]).eq("status", "CREATED").execute()
    _record_load_test_audit(
        client,
        job_id=job["id"],
        actor_id=admin.user_id,
        actor_type="SUPER_ADMIN",
        event_type="JOB_QUEUED",
    )
    try:
        get_cache_service().enqueue_load_test(str(job["id"]))
    except Exception as exc:
        client.table("load_test_jobs").update(
            {
                "status": "FAILED",
                "error_summary": "Queue service unavailable; job was not executed.",
                "finished_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job["id"]).eq("status", "QUEUED").execute()
        _record_load_test_audit(
            client,
            job_id=job["id"],
            actor_id=admin.user_id,
            actor_type="SYSTEM",
            event_type="QUEUE_FAILED",
        )
        raise AppError(
            "QUEUE_UNAVAILABLE", "The job could not be queued; no test traffic was sent.", 503
        ) from exc
    try:
        _dispatch_load_test_job(settings, str(job["id"]))
    except Exception as exc:
        client.table("load_test_jobs").update(
            {
                "status": "FAILED",
                "error_summary": "GitHub Actions dispatch failed; no test traffic was sent.",
                "finished_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job["id"]).eq("status", "QUEUED").execute()
        _record_load_test_audit(
            client,
            job_id=job["id"],
            actor_id=admin.user_id,
            actor_type="SYSTEM",
            event_type="WORKFLOW_DISPATCH_FAILED",
        )
        try:
            get_cache_service().remove_load_test_queue_item(str(job["id"]))
        except Exception as cleanup_error:
            raise AppError(
                "WORKER_DISPATCH_FAILED",
                "GitHub Actions did not start the worker; the job failed closed, "
                "but queue cleanup must be checked.",
                503,
            ) from cleanup_error
        raise AppError(
            "WORKER_DISPATCH_FAILED",
            "Could not start the isolated GitHub Actions worker; no test traffic was sent.",
            503,
        ) from exc

    queued = _get_load_test_job(client, str(job["id"]))
    return APIResponse(data=_public_load_test_job(queued))


@router.get("/load-tests/{job_id}", response_model=APIResponse[dict[str, Any]])
async def get_load_test_job(
    job_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return APIResponse(data=_public_load_test_job(_get_load_test_job(get_supabase_admin(), job_id)))


@router.post("/load-tests/{job_id}/cancel", response_model=APIResponse[dict[str, Any]])
async def cancel_load_test(
    job_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    job = _get_load_test_job(client, job_id)
    current = str(job["status"])
    if current in {"COMPLETED", "FAILED", "CANCELLED", "TIMED_OUT", "STOPPED_BY_SAFETY_LIMIT"}:
        return APIResponse(data=_public_load_test_job(job))

    now = datetime.now(UTC).isoformat()
    if current == "QUEUED":
        updated = (
            client.table("load_test_jobs")
            .update(
                {
                    "status": "CANCELLED",
                    "cancellation_reason": "Cancelled by Super Admin before execution.",
                    "finished_at": now,
                    "updated_at": now,
                }
            )
            .eq("id", job_id)
            .eq("status", "QUEUED")
            .execute()
            .data
            or []
        )
        if not updated:
            job = _get_load_test_job(client, job_id)
            current = str(job["status"])
            if current in {"RUNNING", "CANCELLING"}:
                try:
                    get_cache_service().set_load_test_cancellation(
                        job_id, "Cancelled by Super Admin."
                    )
                except Exception as exc:
                    raise AppError(
                        "CANCELLATION_UNAVAILABLE",
                        "Could not notify the worker; job status was not changed.",
                        503,
                    ) from exc
                updated = (
                    client.table("load_test_jobs")
                    .update(
                        {
                            "status": "CANCELLING",
                            "cancellation_reason": "Cancelled by Super Admin.",
                            "updated_at": now,
                        }
                    )
                    .eq("id", job_id)
                    .eq("status", "RUNNING")
                    .execute()
                    .data
                    or []
                )
            elif current in {
                "COMPLETED",
                "FAILED",
                "CANCELLED",
                "TIMED_OUT",
                "STOPPED_BY_SAFETY_LIMIT",
            }:
                return APIResponse(data=_public_load_test_job(job))
    elif current in {"RUNNING", "CANCELLING"}:
        try:
            get_cache_service().set_load_test_cancellation(job_id, "Cancelled by Super Admin.")
        except Exception as exc:
            raise AppError(
                "CANCELLATION_UNAVAILABLE",
                "Could not notify the worker; job status was not changed.",
                503,
            ) from exc
        updated = (
            client.table("load_test_jobs")
            .update(
                {
                    "status": "CANCELLING",
                    "cancellation_reason": "Cancelled by Super Admin.",
                    "updated_at": now,
                }
            )
            .eq("id", job_id)
            .eq("status", "RUNNING")
            .execute()
            .data
            or []
        )
        if not updated:
            updated = [_get_load_test_job(client, job_id)]
    else:
        raise AppError("INVALID_JOB_STATE", f"Cannot cancel a job in state {current}.", 409)

    _record_load_test_audit(
        client,
        job_id=job_id,
        actor_id=admin.user_id,
        actor_type="SUPER_ADMIN",
        event_type="JOB_CANCELLATION_REQUESTED",
    )
    return APIResponse(
        data=_public_load_test_job(
            dict(updated[0]) if updated else _get_load_test_job(client, job_id)
        )
    )


@router.get("/load-tests/{job_id}/results", response_model=APIResponse[dict[str, Any]])
async def load_test_results(
    job_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    job = _get_load_test_job(client, job_id)
    rows = (
        client.table("load_test_results").select("*").eq("job_id", job_id).limit(1).execute().data
        or []
    )
    return APIResponse(
        data={
            "job": _public_load_test_job(job),
            "result": rows[0] if rows else None,
        }
    )


@router.get("/load-tests/{job_id}/logs", response_model=APIResponse[list[dict[str, Any]]])
async def load_test_logs(
    job_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    _get_load_test_job(client, job_id)
    rows = (
        client.table("load_test_audit_logs")
        .select("actor_type,event_type,details,created_at")
        .eq("job_id", job_id)
        .order("created_at")
        .limit(100)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


async def _verify_worker(request: Request) -> None:
    _require_worker_token(request.headers.get("authorization"))


@router.post("/worker/heartbeat", include_in_schema=False)
async def worker_heartbeat(
    body: WorkerHeartbeatRequest,
    request: Request,
) -> APIResponse[dict[str, bool]]:
    await _verify_worker(request)
    settings = get_settings()
    configured_targets = {
        "staging-api": settings.load_test_staging_api_url,
        "staging-web": settings.load_test_staging_web_url,
    }
    approved_targets = {
        environment_id: target
        for environment_id, target in body.targets.items()
        if environment_id in body.environments
        and _is_staging_origin(target)
        and target.rstrip("/") == (configured_targets[environment_id] or "").rstrip("/")
    }
    heartbeat = body.model_dump()
    heartbeat["timestamp"] = datetime.now(UTC).timestamp()
    heartbeat["environments"] = list(approved_targets)
    heartbeat["targets"] = approved_targets
    get_cache_service().set_load_test_worker_heartbeat(heartbeat)
    return APIResponse(data={"accepted": True})


@router.post("/worker/jobs/{job_id}/claim", include_in_schema=False)
async def worker_claim_job(
    job_id: str,
    request: Request,
) -> APIResponse[dict[str, Any]]:
    await _verify_worker(request)
    client = get_supabase_admin()
    job = _get_load_test_job(client, job_id)
    if job["status"] != "QUEUED":
        raise AppError("JOB_NOT_CLAIMABLE", "The load-test job is no longer queued.", 409)
    settings = get_settings()
    environment_id = str(job["environment_id"])
    configured_target = (
        settings.load_test_staging_api_url
        if environment_id == "staging-api"
        else settings.load_test_staging_web_url
    )
    worker_heartbeat = get_cache_service().get_load_test_worker_heartbeat() or {}
    if (
        not settings.load_testing_enabled
        or datetime.now(UTC).timestamp() - float(worker_heartbeat.get("timestamp", 0)) > 60
        or not _is_staging_origin(configured_target)
        or worker_heartbeat.get("targets", {}).get(environment_id, "").rstrip("/")
        != (configured_target or "").rstrip("/")
    ):
        client.table("load_test_jobs").update(
            {
                "status": "CANCELLED",
                "error_summary": (
                    "Load-test authorization or staging configuration "
                    "was disabled before execution."
                ),
                "finished_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job_id).eq("status", "QUEUED").execute()
        _record_load_test_audit(
            client,
            job_id=job_id,
            actor_type="SYSTEM",
            event_type="JOB_CANCELLED_BEFORE_START",
        )
        raise AppError(
            "JOB_NOT_CLAIMABLE",
            "Load-test authorization or staging configuration is disabled.",
            409,
        )
    enabled_environment = (
        client.table("load_test_environments")
        .select("id")
        .eq("id", environment_id)
        .eq("enabled", True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not enabled_environment:
        client.table("load_test_jobs").update(
            {
                "status": "CANCELLED",
                "error_summary": "Staging environment was disabled before execution.",
                "finished_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job_id).eq("status", "QUEUED").execute()
        _record_load_test_audit(
            client,
            job_id=job_id,
            actor_type="SYSTEM",
            event_type="JOB_CANCELLED_BEFORE_START",
        )
        raise AppError(
            "JOB_NOT_CLAIMABLE", "Staging environment was disabled before execution.", 409
        )
    if datetime.fromisoformat(str(job["expires_at"]).replace("Z", "+00:00")) <= datetime.now(UTC):
        client.table("load_test_jobs").update(
            {
                "status": "TIMED_OUT",
                "error_summary": "Job authorization expired before execution.",
                "finished_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job_id).eq("status", "QUEUED").execute()
        raise AppError("JOB_EXPIRED", "The load-test job has expired.", 409)

    now = datetime.now(UTC).isoformat()
    claimed = (
        client.table("load_test_jobs")
        .update(
            {
                "status": "RUNNING",
                "worker_id": request.headers.get("x-worker-id", "isolated-worker")[:100],
                "started_at": now,
                "heartbeat_at": now,
                "updated_at": now,
            }
        )
        .eq("id", job_id)
        .eq("status", "QUEUED")
        .execute()
        .data
        or []
    )
    if not claimed:
        raise AppError("JOB_NOT_CLAIMABLE", "Another worker already claimed this job.", 409)
    _record_load_test_audit(
        client,
        job_id=job_id,
        actor_type="WORKER",
        event_type="JOB_STARTED",
    )
    row = dict(claimed[0])
    return APIResponse(
        data={
            key: row[key]
            for key in (
                "id",
                "environment_id",
                "profile",
                "scenario",
                "virtual_users",
                "request_rate",
                "duration_seconds",
                "ramp_up_seconds",
                "max_request_count",
                "expires_at",
            )
        }
    )


@router.post("/worker/jobs/{job_id}/heartbeat", include_in_schema=False)
async def worker_job_heartbeat(
    job_id: str,
    body: JobHeartbeatRequest,
    request: Request,
) -> APIResponse[dict[str, bool]]:
    await _verify_worker(request)
    client = get_supabase_admin()
    job = _get_load_test_job(client, job_id)
    if job["status"] not in {"RUNNING", "CANCELLING"}:
        raise AppError("JOB_NOT_RUNNING", "Worker heartbeat received for a non-running job.", 409)
    now = datetime.now(UTC).isoformat()
    client.table("load_test_jobs").update(
        {
            "heartbeat_at": now,
            "updated_at": now,
            "worker_id": request.headers.get(
                "x-worker-id", job.get("worker_id") or "isolated-worker"
            )[:100],
        }
    ).eq("id", job_id).execute()
    client.table("load_test_metrics").insert(
        {
            "job_id": job_id,
            "metrics": body.metrics,
        }
    ).execute()
    cache = get_cache_service()
    worker_heartbeat = cache.get_load_test_worker_heartbeat() or {}
    cache.set_load_test_worker_heartbeat(
        {
            "worker_id": request.headers.get(
                "x-worker-id", job.get("worker_id") or "isolated-worker"
            )[:100],
            "active_job_id": job_id,
            "queue_size": cache.load_test_queue_size(),
            "timestamp": datetime.now(UTC).timestamp(),
            "environments": worker_heartbeat.get("environments", []),
            "targets": worker_heartbeat.get("targets", {}),
            "metrics": body.metrics,
            "cpu_percent": body.metrics.get("cpu_percent"),
            "memory_mb": body.metrics.get("memory_mb"),
        }
    )
    return APIResponse(data={"accepted": True})


@router.get("/worker/jobs/{job_id}/cancellation", include_in_schema=False)
async def worker_job_cancellation(
    job_id: str,
    request: Request,
) -> APIResponse[dict[str, bool]]:
    await _verify_worker(request)
    job = _get_load_test_job(get_supabase_admin(), job_id)
    if job["status"] not in {"RUNNING", "CANCELLING"}:
        raise AppError("JOB_NOT_RUNNING", "The job is no longer active.", 409)
    cancelled = (
        get_cache_service().is_load_test_cancelled(job_id)
        or job["status"] == "CANCELLING"
        or not get_settings().load_testing_enabled
    )
    return APIResponse(data={"cancelled": cancelled})


@router.post("/worker/jobs/{job_id}/finish", include_in_schema=False)
async def worker_finish_job(
    job_id: str,
    body: FinishLoadTestRequest,
    request: Request,
) -> APIResponse[dict[str, bool]]:
    await _verify_worker(request)
    client = get_supabase_admin()
    job = _get_load_test_job(client, job_id)
    if job["status"] not in {"RUNNING", "CANCELLING"}:
        if job["status"] in {
            "CANCELLED",
            "COMPLETED",
            "FAILED",
            "TIMED_OUT",
            "STOPPED_BY_SAFETY_LIMIT",
        }:
            return APIResponse(data={"accepted": True})
        if job["status"] == "QUEUED" and body.status == "FAILED":
            # A worker may have moved a queued id into the processing list just before restart.
            pass
        else:
            raise AppError("JOB_NOT_RUNNING", "Cannot finish a job that is not active.", 409)
    if body.status == "COMPLETED" and body.result is None:
        raise AppError("RESULT_REQUIRED", "Completed jobs must include measured results.", 422)
    result = body.result.model_dump() if body.result else None
    if result:
        result["error_rate"] = round(
            result["failed_requests"] / result["total_requests"] * 100
            if result["total_requests"]
            else 0,
            3,
        )
        if (
            result["successful_requests"] + result["failed_requests"] != result["total_requests"]
            or result["total_requests"] > int(job["max_request_count"])
            or result["requests_per_second"] > int(job["request_rate"]) + 0.1
        ):
            raise AppError(
                "INVALID_RESULT", "Worker result violates the authorized request budget.", 422
            )

    final_status = (
        "CANCELLED" if job["status"] == "CANCELLING" and body.status == "COMPLETED" else body.status
    )
    now = datetime.now(UTC).isoformat()
    if result:
        result_row = {
            "run_id": None,
            "job_id": job_id,
            "total_requests": result["total_requests"],
            "successful_requests": result["successful_requests"],
            "failed_requests": result["failed_requests"],
            "requests_per_second": result["requests_per_second"],
            "median_latency_ms": result["median_latency_ms"],
            "p95_latency_ms": result["p95_latency_ms"],
            "p99_latency_ms": result["p99_latency_ms"],
            "error_rate": result["error_rate"],
            "duration_seconds": result["duration_seconds"],
            "recovery_time_seconds": result["recovery_time_seconds"],
            "peak_cpu": result["peak_cpu_percent"],
            "peak_cpu_percent": result["peak_cpu_percent"],
            "peak_ram": result["peak_memory_mb"],
            "peak_memory_mb": result["peak_memory_mb"],
            "raw_metrics": {"profile": job["profile"], "scenario": job["scenario"]},
        }
        existing_result = (
            client.table("load_test_results")
            .select("id")
            .eq("job_id", job_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if not existing_result:
            client.table("load_test_results").insert(result_row).execute()
    client.table("load_test_jobs").update(
        {
            "status": final_status,
            "error_summary": body.reason,
            "finished_at": now,
            "updated_at": now,
        }
    ).eq("id", job_id).execute()
    _record_load_test_audit(
        client,
        job_id=job_id,
        actor_type="WORKER",
        event_type=f"JOB_{final_status}",
        details={"reason": body.reason, "logs": body.logs[-8000:]},
    )
    return APIResponse(data={"accepted": True})
