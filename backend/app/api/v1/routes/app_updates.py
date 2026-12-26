from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.core.config import get_settings
from app.core.errors import NotImplementedPhaseError
from app.core.redis import rate_limit
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, get_current_user, require_roles
from app.core.storage import BUCKET_APK_RELEASES, get_storage_service
from app.core.supabase import get_supabase_admin
from app.models.schemas import AppReleaseSummary, AppUpdateCheckResponse, ReleaseChannel

router = APIRouter(prefix="/app-updates", tags=["App Updates (Android APK)"])


@router.get(
    "/check",
    response_model=APIResponse[AppUpdateCheckResponse],
    summary="Check latest published Android APK release for authenticated app users",
    dependencies=[Depends(rate_limit("auth"))],
)
async def check_for_app_update(
    current_version_code: int = Query(ge=1),
    channel: ReleaseChannel = Query(default="production"),
    _user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[AppUpdateCheckResponse]:
    settings = get_settings()
    rows = (
        get_supabase_admin()
        .table("app_releases")
        .select(
            "id, channel, version_name, version_code, release_notes, "
            "min_supported_version_code, is_mandatory, storage_bucket, storage_path, "
            "file_size_bytes, sha256_checksum, status, published_at"
        )
        .eq("channel", channel)
        .eq("status", "PUBLISHED")
        .order("version_code", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        return APIResponse(
            data=AppUpdateCheckResponse(
                channel=channel,
                current_version_code=current_version_code,
                update_available=False,
                is_mandatory=False,
                latest_release=None,
            )
        )

    latest = rows[0]
    latest_code = int(latest["version_code"])
    min_supported = int(latest["min_supported_version_code"])
    update_available = latest_code > current_version_code
    mandatory = update_available and (
        bool(latest.get("is_mandatory", False)) or current_version_code < min_supported
    )

    download_url: str | None = None
    ttl: int | None = None
    if update_available:
        ttl = settings.apk_signed_url_ttl_seconds
        download_url = get_storage_service().create_signed_download_url(
            bucket=latest.get("storage_bucket") or BUCKET_APK_RELEASES,
            storage_path=latest["storage_path"],
            expires_in_seconds=ttl,
        )

    return APIResponse(
        data=AppUpdateCheckResponse(
            channel=channel,
            current_version_code=current_version_code,
            update_available=update_available,
            is_mandatory=mandatory,
            latest_release=AppReleaseSummary(
                id=str(latest["id"]),
                channel=latest["channel"],
                version_name=str(latest["version_name"]),
                version_code=latest_code,
                release_notes=str(latest.get("release_notes") or ""),
                min_supported_version_code=min_supported,
                is_mandatory=bool(latest.get("is_mandatory", False)),
                file_size_bytes=latest.get("file_size_bytes"),
                sha256_checksum=str(latest["sha256_checksum"]),
                status=latest["status"],
                published_at=latest.get("published_at"),
            ),
            download_url=download_url,
            download_url_expires_in_seconds=ttl,
        )
    )


@router.get(
    "/releases",
    response_model=APIResponse[list[AppReleaseSummary]],
    summary="List all APK releases across channels (SUPER_ADMIN only)",
)
async def list_all_releases(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[AppReleaseSummary]]:
    rows = (
        get_supabase_admin()
        .table("app_releases")
        .select(
            "id, channel, version_name, version_code, release_notes, "
            "min_supported_version_code, is_mandatory, file_size_bytes, "
            "sha256_checksum, status, published_at"
        )
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return APIResponse(data=[AppReleaseSummary.model_validate(row) for row in rows])


@router.post(
    "/releases",
    summary="Upload and publish APK release (deferred to later phase)",
)
async def publish_release(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> None:
    raise NotImplementedPhaseError("Super Admin APK release management UI/upload", phase="Phase 5")
