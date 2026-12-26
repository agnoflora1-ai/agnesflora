from __future__ import annotations

import contextlib
import hashlib
import logging
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, UploadFile, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.errors import AppError, NotFoundError
from app.core.logging import request_id_ctx
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, require_roles
from app.core.storage import BUCKET_APK_RELEASES, get_storage_service
from app.core.supabase import get_supabase_admin
from app.services.apk_validator import validate_apk_artifact

logger = logging.getLogger("agnesflora.operations")

router = APIRouter(tags=["Platform Operations (Phase 10)"])


class CreateReleaseRequest(BaseModel):
    channel: Literal["internal", "staging", "production"] = "production"
    version_name: str = Field(pattern=r"^[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$")
    version_code: int = Field(ge=1)
    release_notes: str = Field(default="", max_length=4000)
    min_supported_version_code: int = Field(default=1, ge=1)
    is_mandatory: bool = False
    rollout_percentage: int = Field(default=100, ge=0, le=100)
    target_audience: Literal["INTERNAL", "TEACHERS", "ALL"] = "ALL"


class WithdrawReleaseRequest(BaseModel):
    reason: str = Field(min_length=4, max_length=500)


class RolloutUpdateRequest(BaseModel):
    rollout_percentage: int = Field(ge=0, le=100)
    target_audience: Literal["INTERNAL", "TEACHERS", "ALL"] = "ALL"


class MaintenancePatchRequest(BaseModel):
    web_enabled: bool | None = None
    mobile_enabled: bool | None = None
    message: str | None = Field(default=None, min_length=4, max_length=500)
    expected_completion_at: str | None = None


def _log_security_event(
    client: Any,
    *,
    actor: AuthenticatedUser,
    event_type: str,
    severity: str = "INFO",
    outcome: str = "SUCCESS",
    target_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    with contextlib.suppress(Exception):
        client.table("security_events").insert(
            {
                "actor_id": actor.user_id,
                "event_type": event_type,
                "severity": severity,
                "outcome": outcome,
                "target_id": target_id,
                "request_id": request_id_ctx.get(),
                "metadata": metadata or {},
            }
        ).execute()


def _user_in_rollout(user_id: str, release_id: str, percentage: int) -> bool:
    if percentage >= 100:
        return True
    if percentage <= 0:
        return False
    bucket = int(hashlib.sha256(f"{user_id}:{release_id}".encode()).hexdigest()[:8], 16) % 100
    return bucket < percentage


# =============================================================================
# 1. Public System Status / Maintenance Mode
# =============================================================================


@router.get(
    "/public/system-status",
    response_model=APIResponse[dict[str, Any]],
    summary="Public maintenance status banner (non-sensitive)",
)
async def get_public_system_status() -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    data: dict[str, Any] = {
        "api_version": settings.app_version,
        "environment": settings.environment,
        "web_maintenance": False,
        "mobile_maintenance": False,
        "message": None,
        "expected_completion_at": None,
    }
    if settings.is_supabase_admin_configured:
        with contextlib.suppress(Exception):
            rows = (
                get_supabase_admin()
                .table("maintenance_settings")
                .select("web_enabled, mobile_enabled, message, expected_completion_at")
                .eq("id", 1)
                .limit(1)
                .execute()
                .data
                or []
            )
            if rows:
                data["web_maintenance"] = bool(rows[0].get("web_enabled", False))
                data["mobile_maintenance"] = bool(rows[0].get("mobile_enabled", False))
                data["message"] = rows[0].get("message")
                data["expected_completion_at"] = rows[0].get("expected_completion_at")
    return APIResponse(data=data)


@router.get(
    "/admin/maintenance",
    response_model=APIResponse[dict[str, Any]],
    summary="Read maintenance mode settings (SUPER_ADMIN only)",
)
async def admin_get_maintenance(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    rows = (
        get_supabase_admin()
        .table("maintenance_settings")
        .select("*")
        .eq("id", 1)
        .limit(1)
        .execute()
        .data
        or []
    )
    return APIResponse(
        data=rows[0] if rows else {"id": 1, "web_enabled": False, "mobile_enabled": False}
    )


@router.patch(
    "/admin/maintenance",
    response_model=APIResponse[dict[str, Any]],
    summary="Update maintenance mode settings (SUPER_ADMIN only, audited)",
)
async def admin_update_maintenance(
    body: MaintenancePatchRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    updates: dict[str, Any] = {
        "updated_by": admin.user_id,
        "updated_at": datetime.now(UTC).isoformat(),
    }
    for k, v in body.model_dump(exclude_none=True).items():
        updates[k] = v
    res = client.table("maintenance_settings").update(updates).eq("id", 1).execute().data or []
    _log_security_event(
        client,
        actor=admin,
        event_type="MAINTENANCE_UPDATED",
        severity="WARNING"
        if updates.get("web_enabled") or updates.get("mobile_enabled")
        else "INFO",
        target_id="1",
        metadata=updates,
    )
    return APIResponse(data=res[0] if res else updates)


# =============================================================================
# 2. Android APK Release Lifecycle & Rollouts (SUPER_ADMIN only)
# =============================================================================


@router.get(
    "/app-updates/latest",
    response_model=APIResponse[dict[str, Any]],
    summary="Get latest published Android APK release metadata",
)
async def get_latest_app_release() -> APIResponse[dict[str, Any]]:
    rows = (
        get_supabase_admin()
        .table("app_releases")
        .select(
            "id, channel, version_name, version_code, release_notes, min_supported_version_code, "
            "is_mandatory, file_size_bytes, sha256_checksum, status, rollout_percentage, "
            "target_audience, published_at"
        )
        .eq("status", "PUBLISHED")
        .order("version_code", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    return APIResponse(data={"latest_release": rows[0] if rows else None})


@router.get(
    "/admin/app-releases",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="List all APK releases with validation, rollout & download analytics",
)
async def admin_list_releases(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("app_releases")
        .select("*")
        .order("version_code", desc=True)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.post(
    "/admin/app-releases",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
    summary="Create a new DRAFT APK release record",
)
async def admin_create_release(
    body: CreateReleaseRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    if body.min_supported_version_code > body.version_code:
        raise AppError(
            code="INVALID_MIN_VERSION",
            message="min_supported_version_code cannot exceed version_code.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    client = get_supabase_admin()
    placeholder_path = f"releases/{body.channel}/v{body.version_code}_pending.apk"
    created = (
        client.table("app_releases")
        .insert(
            {
                "channel": body.channel,
                "version_name": body.version_name,
                "version_code": body.version_code,
                "release_notes": body.release_notes,
                "min_supported_version_code": body.min_supported_version_code,
                "is_mandatory": body.is_mandatory,
                "storage_bucket": BUCKET_APK_RELEASES,
                "storage_path": placeholder_path,
                "sha256_checksum": "0" * 64,
                "status": "DRAFT",
                "package_id": get_settings().expected_apk_package_id,
                "rollout_percentage": body.rollout_percentage,
                "target_audience": body.target_audience,
                "validation_status": "PENDING",
            }
        )
        .execute()
        .data
        or []
    )
    rel = created[0] if created else {}
    _log_security_event(
        client,
        actor=admin,
        event_type="APK_RELEASE_CREATED",
        target_id=str(rel.get("id")),
        metadata={"version_name": body.version_name, "version_code": body.version_code},
    )
    return APIResponse(data=rel)


@router.post(
    "/admin/app-releases/{release_id}/upload",
    response_model=APIResponse[dict[str, Any]],
    summary="Upload signed APK artifact to private storage and run integrity validation",
)
async def admin_upload_release_apk(
    release_id: str,
    file: UploadFile = File(...),
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    client = get_supabase_admin()
    rows = client.table("app_releases").select("*").eq("id", release_id).limit(1).execute().data
    if not rows:
        raise NotFoundError("Release not found.", code="RELEASE_NOT_FOUND")
    rel = rows[0]
    if rel.get("status") == "PUBLISHED":
        raise AppError(
            code="RELEASE_LOCKED",
            message="Published release artifacts cannot be overwritten. Create a new version code.",
            status_code=status.HTTP_409_CONFLICT,
        )

    content = await file.read()
    report = validate_apk_artifact(
        content,
        file.filename or "agnesflora.apk",
        expected_package_id=settings.expected_apk_package_id,
        expected_cert_sha256=settings.expected_apk_cert_sha256,
        max_bytes=settings.apk_max_upload_bytes,
    )
    if not report.valid:
        client.table("app_releases").update(
            {
                "validation_status": "INVALID",
                "validation_report": report.to_dict(),
            }
        ).eq("id", release_id).execute()
        _log_security_event(
            client,
            actor=admin,
            event_type="APK_VALIDATION_FAILED",
            severity="WARNING",
            outcome="FAILED",
            target_id=release_id,
            metadata={"errors": report.errors},
        )
        raise AppError(
            code="INVALID_APK_ARTIFACT",
            message="APK validation failed: " + "; ".join(report.errors),
            status_code=status.HTTP_400_BAD_REQUEST,
            details=report.to_dict(),
        )

    storage_path = f"releases/{rel['channel']}/v{rel['version_code']}_{release_id[:8]}.apk"
    if settings.is_supabase_admin_configured:
        get_storage_service().upload_bytes(
            BUCKET_APK_RELEASES,
            storage_path,
            content,
            "application/vnd.android.package-archive",
            upsert=False,
        )

    upd = (
        client.table("app_releases")
        .update(
            {
                "storage_path": storage_path,
                "file_size_bytes": report.file_size_bytes,
                "sha256_checksum": report.sha256_checksum,
                "validation_status": "VALID",
                "validation_report": report.to_dict(),
            }
        )
        .eq("id", release_id)
        .execute()
        .data
        or [rel]
    )
    _log_security_event(
        client,
        actor=admin,
        event_type="APK_UPLOADED",
        target_id=release_id,
        metadata={"sha256": report.sha256_checksum, "bytes": report.file_size_bytes},
    )
    return APIResponse(data={"release": upd[0], "validation": report.to_dict()})


@router.post(
    "/admin/app-releases/{release_id}/validate",
    response_model=APIResponse[dict[str, Any]],
    summary="Return stored validation report for an APK release",
)
async def admin_validate_release(
    release_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    rows = (
        get_supabase_admin()
        .table("app_releases")
        .select("id, validation_status, validation_report, sha256_checksum")
        .eq("id", release_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError("Release not found.", code="RELEASE_NOT_FOUND")
    return APIResponse(data=rows[0])


@router.post(
    "/admin/app-releases/{release_id}/publish",
    response_model=APIResponse[dict[str, Any]],
    summary="Publish a validated APK release (blocks unvalidated/invalid APKs)",
)
async def admin_publish_release(
    release_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = client.table("app_releases").select("*").eq("id", release_id).limit(1).execute().data
    if not rows:
        raise NotFoundError("Release not found.", code="RELEASE_NOT_FOUND")
    rel = rows[0]
    if rel.get("validation_status") != "VALID":
        raise AppError(
            code="APK_NOT_VALIDATED",
            message="Only validated APK releases can be published.",
            status_code=status.HTTP_409_CONFLICT,
        )

    now_iso = datetime.now(UTC).isoformat()
    upd = (
        client.table("app_releases")
        .update({"status": "PUBLISHED", "published_by": admin.user_id, "published_at": now_iso})
        .eq("id", release_id)
        .execute()
        .data
        or [rel]
    )
    _log_security_event(
        client,
        actor=admin,
        event_type="APK_PUBLISHED",
        severity="WARNING",
        target_id=release_id,
        metadata={"version_name": rel.get("version_name"), "version_code": rel.get("version_code")},
    )
    return APIResponse(data=upd[0])


@router.post(
    "/admin/app-releases/{release_id}/withdraw",
    response_model=APIResponse[dict[str, Any]],
    summary="Withdraw a faulty APK release and stop rollout immediately",
)
async def admin_withdraw_release(
    release_id: str,
    body: WithdrawReleaseRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    now_iso = datetime.now(UTC).isoformat()
    upd = (
        client.table("app_releases")
        .update(
            {
                "status": "REVOKED",
                "rollout_percentage": 0,
                "withdrawn_reason": body.reason.strip(),
                "withdrawn_at": now_iso,
            }
        )
        .eq("id", release_id)
        .execute()
        .data
        or []
    )
    if not upd:
        raise NotFoundError("Release not found.", code="RELEASE_NOT_FOUND")
    _log_security_event(
        client,
        actor=admin,
        event_type="APK_WITHDRAWN",
        severity="CRITICAL",
        target_id=release_id,
        metadata={"reason": body.reason.strip()},
    )
    return APIResponse(data=upd[0])


@router.post(
    "/admin/app-releases/{release_id}/rollout",
    response_model=APIResponse[dict[str, Any]],
    summary="Update staged rollout percentage and target audience",
)
async def admin_update_rollout(
    release_id: str,
    body: RolloutUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    upd = (
        client.table("app_releases")
        .update(
            {
                "rollout_percentage": body.rollout_percentage,
                "target_audience": body.target_audience,
            }
        )
        .eq("id", release_id)
        .execute()
        .data
        or []
    )
    if not upd:
        raise NotFoundError("Release not found.", code="RELEASE_NOT_FOUND")
    _log_security_event(
        client,
        actor=admin,
        event_type="APK_ROLLOUT_UPDATED",
        target_id=release_id,
        metadata=body.model_dump(),
    )
    return APIResponse(data=upd[0])


@router.get(
    "/admin/app-releases/{release_id}/analytics",
    response_model=APIResponse[dict[str, Any]],
    summary="Download & rollout analytics for a specific release",
)
async def admin_release_analytics(
    release_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    events = list(
        client.table("app_release_download_events")
        .select("status")
        .eq("release_id", release_id)
        .execute()
        .data
        or []
    )
    counts: dict[str, int] = {}
    for ev in events:
        st = str(ev.get("status") or "UNKNOWN")
        counts[st] = counts.get(st, 0) + 1
    return APIResponse(
        data={"release_id": release_id, "total_events": len(events), "by_status": counts}
    )


# =============================================================================
# 3. Security Centre, Health History, Backups & Scheduled Jobs
# =============================================================================


@router.get("/admin/system-health/history", response_model=APIResponse[list[dict[str, Any]]])
async def admin_health_history(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("system_health_checks")
        .select("*")
        .order("checked_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.get("/admin/security/events", response_model=APIResponse[list[dict[str, Any]]])
async def admin_security_events(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("security_events")
        .select("*")
        .order("created_at", desc=True)
        .limit(100)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.get("/admin/security/alerts", response_model=APIResponse[list[dict[str, Any]]])
async def admin_security_alerts(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("system_alerts")
        .select("*")
        .order("created_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.post(
    "/admin/security/alerts/{alert_id}/acknowledge",
    response_model=APIResponse[dict[str, Any]],
)
async def admin_acknowledge_alert(
    alert_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    now_iso = datetime.now(UTC).isoformat()
    upd = (
        get_supabase_admin()
        .table("system_alerts")
        .update(
            {
                "status": "ACKNOWLEDGED",
                "acknowledged_by": admin.user_id,
                "acknowledged_at": now_iso,
            }
        )
        .eq("id", alert_id)
        .execute()
        .data
        or []
    )
    if not upd:
        raise NotFoundError("Alert not found.", code="ALERT_NOT_FOUND")
    return APIResponse(data=upd[0])


@router.get("/admin/backups", response_model=APIResponse[list[dict[str, Any]]])
async def admin_list_backups(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("backup_history")
        .select("*")
        .order("created_at", desc=True)
        .limit(30)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.post("/admin/backups", response_model=APIResponse[dict[str, Any]])
async def admin_request_backup_check(
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    """Records a backup verification request honestly without fabricating a completed dump."""
    created = (
        get_supabase_admin()
        .table("backup_history")
        .insert(
            {
                "backup_type": "MANUAL_CHECK",
                "status": "UNAVAILABLE",
                "requested_by": admin.user_id,
                "notes": (
                    "Automated database backups are managed via Supabase PITR / scheduled "
                    "external pg_dump worker. See docs/BACKUP_AND_RECOVERY.md."
                ),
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
            "status": "UNAVAILABLE",
            "notes": "See docs/BACKUP_AND_RECOVERY.md for scheduled pg_dump configuration.",
        }
    )


@router.get("/admin/scheduled-jobs", response_model=APIResponse[list[dict[str, Any]]])
async def admin_list_scheduled_jobs(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("scheduled_job_runs")
        .select("*")
        .order("started_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))
