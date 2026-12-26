from __future__ import annotations

import contextlib
import csv
import io
import logging
import re
import time
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field

from app.core.config import get_settings
from app.core.errors import AppError, NotFoundError
from app.core.geo import find_nearby_location
from app.core.logging import request_id_ctx
from app.core.redis import get_cache_service, invalidate_public_catalog_cache, rate_limit
from app.core.responses import APIResponse, PaginatedResponse, build_pagination
from app.core.security import AppRole, AuthenticatedUser, require_roles
from app.core.supabase import check_supabase_readiness, get_supabase_admin
from app.models.schemas import ConservationStatus, NotificationItem

logger = logging.getLogger("agnesflora.admin")

router = APIRouter(prefix="/admin", tags=["Administration"])


class CreateUserRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    role: Literal["STUDENT", "TEACHER"]
    initial_password: str | None = Field(default=None, min_length=8, max_length=128)
    department_code: str | None = Field(default=None, max_length=32)
    register_number: str | None = Field(default=None, max_length=40)
    academic_year: str | None = Field(default=None, max_length=40)
    designation: str | None = Field(default=None, max_length=80)


class EditUserRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    department_code: str | None = Field(default=None, max_length=32)
    academic_year: str | None = Field(default=None, max_length=40)
    designation: str | None = Field(default=None, max_length=80)


class AccountStatusReasonRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class ChangeRoleRequest(BaseModel):
    new_role: AppRole
    reason: str | None = Field(default=None, max_length=500)
    confirm_promotion: bool = False


class AdminCategoryRequest(BaseModel):
    code: str = Field(pattern=r"^[A-Z0-9_]{2,40}$")
    slug: str | None = Field(default=None, max_length=60)
    display_name: str = Field(min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    icon_name: str | None = Field(default="leaf-outline", max_length=60)
    display_order: int = 0
    is_active: bool = True


class AdminCategoryUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    icon_name: str | None = Field(default=None, max_length=60)
    display_order: int | None = None
    is_active: bool | None = None


class AdminTaxonomyRequest(BaseModel):
    kingdom: str = Field(default="Plantae", max_length=120)
    phylum: str | None = Field(default=None, max_length=120)
    class_name: str | None = Field(default=None, max_length=120)
    order_name: str | None = Field(default=None, max_length=120)
    family: str = Field(min_length=2, max_length=120)
    genus: str = Field(min_length=2, max_length=120)
    species: str = Field(min_length=2, max_length=120)
    synonyms: list[str] = Field(default_factory=list)
    is_active: bool = True


class AdminSettingUpdateRequest(BaseModel):
    key: str = Field(min_length=2, max_length=100)
    value: Any
    description: str | None = None


class WebsiteConfigUpdateRequest(BaseModel):
    public_title: str | None = Field(default=None, min_length=2, max_length=180)
    homepage_announcement: str | None = Field(default=None, max_length=500)
    about_content: str | None = Field(default=None, max_length=4000)
    contact_email: str | None = Field(default=None, max_length=160)
    public_search_enabled: bool | None = None
    maintenance_mode: bool | None = None
    maintenance_message: str | None = Field(default=None, max_length=500)
    profile_section_visibility: dict[str, bool] | None = None
    featured_collection_slugs: list[str] | None = None


class AdminGlossaryRequest(BaseModel):
    term: str = Field(min_length=2, max_length=100)
    slug: str | None = Field(default=None, max_length=100)
    definition: str = Field(min_length=10, max_length=2000)
    category: str = Field(default="General", min_length=2, max_length=60)
    related_terms: list[str] = Field(default_factory=list)
    is_active: bool = True


class AdminGlossaryUpdateRequest(BaseModel):
    term: str | None = Field(default=None, min_length=2, max_length=100)
    definition: str | None = Field(default=None, min_length=10, max_length=2000)
    category: str | None = Field(default=None, min_length=2, max_length=60)
    related_terms: list[str] | None = None
    is_active: bool | None = None


class AdminPlantUpdateRequest(BaseModel):
    common_name: str | None = Field(default=None, min_length=2, max_length=180)
    scientific_name: str | None = Field(default=None, min_length=2, max_length=220)
    category: str | None = None
    description: str | None = Field(default=None, max_length=3000)
    habitat: str | None = Field(default=None, max_length=500)
    conservation_status: ConservationStatus | None = None
    edit_reason: str | None = Field(default=None, max_length=500)


class AdminLocationRequest(BaseModel):
    zone_code: str = Field(pattern=r"^[A-Z0-9_]{2,32}$")
    zone_name: str = Field(min_length=2, max_length=160)
    building_or_block: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    is_public: bool = True
    allow_nearby_coordinates: bool = False


class AdminLocationUpdateRequest(BaseModel):
    zone_name: str | None = Field(default=None, min_length=2, max_length=160)
    building_or_block: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    is_public: bool | None = None
    clear_coordinates: bool = False
    allow_nearby_coordinates: bool = False


def _audit(
    client: Any,
    *,
    admin: AuthenticatedUser,
    action: str,
    entity_type: str,
    entity_id: str | None,
    changes: dict[str, Any] | None = None,
) -> None:
    try:
        client.table("audit_logs").insert(
            {
                "actor_id": admin.user_id,
                "actor_role": admin.role,
                "action": action,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "request_id": request_id_ctx.get(),
                "changes": changes or {},
            }
        ).execute()
    except Exception as exc:
        logger.warning("Admin audit log write failed: %s", exc)


def _count_active_super_admins(client: Any) -> int:
    rows = (
        client.table("profiles")
        .select("id")
        .eq("role_code", "SUPER_ADMIN")
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    return len(rows)


def _get_user_or_404(client: Any, user_id: str) -> dict[str, Any]:
    rows = client.table("profiles").select("*").eq("id", user_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("User not found.", code="USER_NOT_FOUND")
    return rows[0]


def _public_user_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "email": str(row.get("email") or ""),
        "full_name": str(row.get("full_name") or ""),
        "role_code": str(row.get("role_code") or "STUDENT"),
        "department_code": row.get("department_code"),
        "register_number": row.get("register_number"),
        "academic_year": row.get("academic_year"),
        "designation": row.get("designation"),
        "account_status": str(
            row.get("account_status") or ("ACTIVE" if row.get("is_active", True) else "INACTIVE")
        ),
        "status_reason": row.get("status_reason"),
        "is_active": bool(row.get("is_active", True)),
        "created_at": row.get("created_at"),
    }


@router.post(
    "/cache/invalidate-public",
    response_model=APIResponse[dict[str, Any]],
    summary="Invalidate public catalog Upstash Redis cache namespaces (SUPER_ADMIN only)",
)
async def invalidate_public_cache(
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    purged = invalidate_public_catalog_cache()
    try:
        client = get_supabase_admin()
        _audit(
            client,
            admin=admin,
            action="admin.cache.invalidated",
            entity_type="cache",
            entity_id="public",
            changes={"removed": sum(purged.values())},
        )
    except Exception as exc:
        logger.warning("Skipping cache invalidation audit log: %s", exc)
    return APIResponse(data={"total_removed": sum(purged.values()), "namespaces": purged})


@router.get(
    "/dashboard",
    response_model=APIResponse[dict[str, Any]],
    summary="Comprehensive real-time Super Admin dashboard metrics",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_admin_dashboard(
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    profiles = list(client.table("profiles").select("role_code, is_active").execute().data or [])
    plants = list(client.table("plants").select("approval_status, deleted_at").execute().data or [])
    submissions = list(client.table("plant_submissions").select("status").execute().data or [])
    scans = list(client.table("qr_scan_events").select("id").execute().data or [])
    audit_rows = (
        client.table("audit_logs")
        .select("id, action, entity_type, actor_role, created_at")
        .order("created_at", desc=True)
        .limit(8)
        .execute()
        .data
        or []
    )

    sup_health = check_supabase_readiness()
    red_health = get_cache_service().ping()
    db_status = str(sup_health.get("status", "unknown"))
    redis_status = str(red_health.get("status", "unknown"))
    overall = (
        "HEALTHY"
        if db_status == "connected" and redis_status in ("connected", "unconfigured")
        else "DEGRADED"
    )

    active_users = sum(1 for p in profiles if p.get("is_active", True))
    return APIResponse(
        data={
            "admin_name": admin.full_name,
            "user_stats": {
                "total_users": len(profiles),
                "total_students": sum(1 for p in profiles if p.get("role_code") == "STUDENT"),
                "total_teachers": sum(1 for p in profiles if p.get("role_code") == "TEACHER"),
                "active_users": active_users,
                "inactive_users": len(profiles) - active_users,
            },
            "plant_stats": {
                "total_plants": len(plants),
                "approved_plants": sum(
                    1
                    for p in plants
                    if p.get("approval_status") == "APPROVED" and not p.get("deleted_at")
                ),
                "pending_submissions": sum(
                    1 for s in submissions if s.get("status") == "PENDING_REVIEW"
                ),
                "rejected_submissions": sum(
                    1 for s in submissions if s.get("status") == "REJECTED"
                ),
                "archived_plants": sum(
                    1
                    for p in plants
                    if p.get("approval_status") == "ARCHIVED" or p.get("deleted_at")
                ),
            },
            "website_stats": {"qr_scans": len(scans)},
            "system_summary": {
                "overall_status": overall,
                "redis_status": redis_status,
                "database_status": db_status,
            },
            "recent_audit_logs": audit_rows,
        }
    )


@router.get(
    "/users",
    response_model=PaginatedResponse[dict[str, Any]],
    summary="List, search, filter, and paginate users",
    dependencies=[Depends(rate_limit("auth"))],
)
async def list_users(
    search: str | None = Query(default=None, max_length=120),
    role: AppRole | None = Query(default=None),
    account_status: Literal["ACTIVE", "INACTIVE", "SUSPENDED"] | None = Query(default=None),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=25, ge=1, le=100),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> PaginatedResponse[dict[str, Any]]:
    client = get_supabase_admin()
    query = client.table("profiles").select("*")
    if role:
        query = query.eq("role_code", role)
    rows = list(query.order("full_name").execute().data or [])

    if account_status:
        rows = [
            r
            for r in rows
            if str(r.get("account_status") or ("ACTIVE" if r.get("is_active") else "INACTIVE"))
            == account_status
        ]
    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r
            for r in rows
            if q in str(r.get("full_name") or "").lower()
            or q in str(r.get("email") or "").lower()
            or q in str(r.get("id") or "").lower()
            or q in str(r.get("register_number") or "").lower()
        ]
    total = len(rows)
    offset = (page - 1) * page_size
    items = [_public_user_fields(r) for r in rows[offset : offset + page_size]]
    return PaginatedResponse(data=items, pagination=build_pagination(page, page_size, total))


@router.get("/teachers", response_model=APIResponse[list[dict[str, Any]]])
async def list_admin_teachers(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    rows = (
        client.table("profiles")
        .select("*")
        .eq("role_code", "TEACHER")
        .order("full_name")
        .execute()
        .data
        or []
    )
    subs = client.table("plant_submissions").select("approved_by, status").execute().data or []
    items = []
    for r in rows:
        tid = str(r["id"])
        approved = sum(1 for s in subs if str(s.get("approved_by")) == tid)
        items.append({**_public_user_fields(r), "plants_approved": approved})
    return APIResponse(data=items)


@router.get("/students", response_model=APIResponse[list[dict[str, Any]]])
async def list_admin_students(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    rows = (
        client.table("profiles")
        .select("*")
        .eq("role_code", "STUDENT")
        .order("full_name")
        .execute()
        .data
        or []
    )
    return APIResponse(data=[_public_user_fields(r) for r in rows])


@router.post(
    "/users",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
    summary=(
        "Provision authorized student or teacher via Supabase Auth invite (no plaintext passwords)"
    ),
    dependencies=[Depends(rate_limit("auth", max_requests_override=20))],
)
async def create_user(
    body: CreateUserRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    existing_email = (
        client.table("profiles").select("id").eq("email", str(body.email)).limit(1).execute().data
        or []
    )
    if existing_email:
        raise AppError(
            code="DUPLICATE_EMAIL",
            message="An account with this email already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if body.register_number:
        dup_id = (
            client.table("profiles")
            .select("id")
            .eq("register_number", body.register_number)
            .limit(1)
            .execute()
            .data
            or []
        )
        if dup_id:
            raise AppError(
                code="DUPLICATE_REGISTER_ID",
                message="This student or staff ID is already assigned.",
                status_code=status.HTTP_409_CONFLICT,
            )

    role_rows = (
        client.table("roles").select("id").eq("code", body.role).limit(1).execute().data or []
    )
    if not role_rows:
        raise AppError("ROLE_NOT_FOUND", f"Role {body.role} missing in DB.", status_code=500)

    # Provision securely via Supabase Auth Admin API (password is never stored in DB or logs)
    provisioning_mode = "password" if body.initial_password else "invite"
    try:
        if body.initial_password:
            auth_res = client.auth.admin.create_user(
                {
                    "email": str(body.email),
                    "password": body.initial_password,
                    "email_confirm": True,
                    "user_metadata": {"full_name": body.full_name},
                }
            )
        else:
            auth_res = client.auth.admin.invite_user_by_email(
                str(body.email), options={"data": {"full_name": body.full_name}}
            )
    except Exception as exc:
        logger.warning(
            "Auth provisioning failed (%s) for %s: %s",
            provisioning_mode,
            body.email,
            exc,
        )
        raise AppError(
            code="AUTH_PROVISION_FAILED",
            message=f"Could not provision user account ({provisioning_mode}): {exc}"[:300],
            status_code=502,
        ) from exc

    auth_user = getattr(auth_res, "user", None)
    if not auth_user or not getattr(auth_user, "id", None):
        raise AppError("AUTH_PROVISION_FAILED", "Could not provision user.", status_code=502)

    uid = str(auth_user.id)
    profile_updates = {
        "full_name": body.full_name,
        "role_id": role_rows[0]["id"],
        "role_code": body.role,
        "department_code": body.department_code,
        "register_number": body.register_number,
        "academic_year": body.academic_year,
        "designation": body.designation,
        "account_status": "ACTIVE",
        "is_active": True,
        "created_by": admin.user_id,
    }
    updated = client.table("profiles").update(profile_updates).eq("id", uid).execute().data or []
    if not updated:
        updated = (
            client.table("profiles")
            .insert({"id": uid, "email": str(body.email), **profile_updates})
            .execute()
            .data
            or []
        )

    _audit(
        client,
        admin=admin,
        action="admin.user.created",
        entity_type="profile",
        entity_id=uid,
        changes={
            "role": body.role,
            "department": body.department_code,
            "provisioning_mode": provisioning_mode,
        },
    )
    out = _public_user_fields(updated[0])
    out["provisioning_mode"] = provisioning_mode
    return APIResponse(data=out)


@router.get("/users/{user_id}", response_model=APIResponse[dict[str, Any]])
async def get_admin_user(
    user_id: str,
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    row = _get_user_or_404(get_supabase_admin(), user_id)
    return APIResponse(data=_public_user_fields(row))


@router.patch("/users/{user_id}", response_model=APIResponse[dict[str, Any]])
async def edit_admin_user(
    user_id: str,
    body: EditUserRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    prev = _get_user_or_404(client, user_id)
    updates = body.model_dump(exclude_none=True)
    if not updates:
        return APIResponse(data=_public_user_fields(prev))
    updated = client.table("profiles").update(updates).eq("id", user_id).execute().data or []
    _audit(
        client,
        admin=admin,
        action="admin.user.updated",
        entity_type="profile",
        entity_id=user_id,
        changes={"fields": list(updates.keys())},
    )
    return APIResponse(data=_public_user_fields(updated[0]))


def _set_account_status(
    user_id: str,
    new_status: Literal["ACTIVE", "INACTIVE", "SUSPENDED"],
    reason: str | None,
    admin: AuthenticatedUser,
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    target = _get_user_or_404(client, user_id)

    if new_status != "ACTIVE":
        if user_id == admin.user_id:
            raise AppError(
                code="SELF_DEACTIVATION_BLOCKED",
                message="Super Admins cannot deactivate or suspend their own active account.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if target.get("role_code") == "SUPER_ADMIN" and _count_active_super_admins(client) <= 1:
            raise AppError(
                code="LAST_SUPER_ADMIN_PROTECTED",
                message="Cannot deactivate or suspend the last active Super Admin.",
                status_code=status.HTTP_409_CONFLICT,
            )

    is_active = new_status == "ACTIVE"
    updated = (
        client.table("profiles")
        .update(
            {
                "account_status": new_status,
                "status_reason": reason,
                "is_active": is_active,
            }
        )
        .eq("id", user_id)
        .execute()
        .data
        or []
    )
    # Revoke active sessions on suspension/deactivation when Auth Admin API supports it
    if not is_active:
        with contextlib.suppress(Exception):
            client.auth.admin.sign_out(user_id)

    _audit(
        client,
        admin=admin,
        action=f"admin.user.{new_status.lower()}",
        entity_type="profile",
        entity_id=user_id,
        changes={"status": new_status, "reason": reason},
    )
    return APIResponse(data=_public_user_fields(updated[0]))


@router.post("/users/{user_id}/activate", response_model=APIResponse[dict[str, Any]])
async def activate_user(
    user_id: str,
    body: AccountStatusReasonRequest | None = None,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return _set_account_status(user_id, "ACTIVE", body.reason if body else None, admin)


@router.post("/users/{user_id}/deactivate", response_model=APIResponse[dict[str, Any]])
async def deactivate_user(
    user_id: str,
    body: AccountStatusReasonRequest | None = None,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return _set_account_status(user_id, "INACTIVE", body.reason if body else None, admin)


@router.post("/users/{user_id}/suspend", response_model=APIResponse[dict[str, Any]])
async def suspend_user(
    user_id: str,
    body: AccountStatusReasonRequest | None = None,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return _set_account_status(user_id, "SUSPENDED", body.reason if body else None, admin)


@router.post("/users/{user_id}/change-role", response_model=APIResponse[dict[str, Any]])
async def change_user_role(
    user_id: str,
    body: ChangeRoleRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    target = _get_user_or_404(client, user_id)
    prev_role = str(target.get("role_code"))

    if body.new_role == "SUPER_ADMIN" and prev_role != "SUPER_ADMIN" and not body.confirm_promotion:
        raise AppError(
            code="PROMOTION_CONFIRMATION_REQUIRED",
            message="Promoting a user to SUPER_ADMIN requires explicit confirmation.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if prev_role == "SUPER_ADMIN" and body.new_role != "SUPER_ADMIN":
        if user_id == admin.user_id:
            raise AppError(
                code="SELF_DEMOTION_BLOCKED",
                message="Super Admins cannot demote their own account.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if _count_active_super_admins(client) <= 1:
            raise AppError(
                code="LAST_SUPER_ADMIN_PROTECTED",
                message="Cannot demote the last active Super Admin.",
                status_code=status.HTTP_409_CONFLICT,
            )

    role_rows = (
        client.table("roles").select("id").eq("code", body.new_role).limit(1).execute().data or []
    )
    if not role_rows:
        raise AppError("ROLE_NOT_FOUND", "Target role does not exist.", status_code=404)

    updated = (
        client.table("profiles")
        .update({"role_id": role_rows[0]["id"], "role_code": body.new_role})
        .eq("id", user_id)
        .execute()
        .data
        or []
    )
    _audit(
        client,
        admin=admin,
        action="admin.user.role_changed",
        entity_type="profile",
        entity_id=user_id,
        changes={"from_role": prev_role, "to_role": body.new_role, "reason": body.reason},
    )
    return APIResponse(data=_public_user_fields(updated[0]))


@router.get("/roles", response_model=APIResponse[list[dict[str, Any]]])
async def list_roles(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = get_supabase_admin().table("roles").select("*").order("code").execute().data or []
    return APIResponse(data=rows)


@router.get("/permissions", response_model=APIResponse[dict[str, list[str]]])
async def list_permissions(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, list[str]]]:
    rows = get_supabase_admin().table("roles").select("code, permissions").execute().data or []
    return APIResponse(data={str(r["code"]): list(r.get("permissions") or []) for r in rows})


@router.get("/plants", response_model=APIResponse[list[dict[str, Any]]])
async def list_admin_plants(
    search: str | None = Query(default=None, max_length=120),
    status_filter: str | None = Query(default=None, alias="status"),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    query = get_supabase_admin().table("plants").select("*").order("updated_at", desc=True)
    if status_filter and status_filter != "ALL":
        query = query.eq("approval_status", status_filter)
    rows = list(query.execute().data or [])
    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r
            for r in rows
            if q in str(r.get("common_name") or "").lower()
            or q in str(r.get("scientific_name") or "").lower()
            or q in str(r.get("accession_code") or "").lower()
        ]
    return APIResponse(data=rows)


@router.patch("/plants/{plant_id}", response_model=APIResponse[dict[str, Any]])
async def update_admin_plant(
    plant_id: str,
    body: AdminPlantUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = client.table("plants").select("*").eq("id", plant_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Plant not found.", code="PLANT_NOT_FOUND")
    previous = rows[0]
    updates = body.model_dump(exclude_none=True, exclude={"edit_reason"})
    if not updates:
        return APIResponse(data=previous)

    sig_change = any(
        k in updates and updates[k] != previous.get(k)
        for k in ("common_name", "scientific_name", "category")
    )
    if sig_change and previous.get("approval_status") == "APPROVED":
        updates["approval_status"] = "PENDING_REVIEW"
        updates["is_published"] = False

    prev_v = (
        client.table("plant_versions")
        .select("version_number")
        .eq("plant_id", plant_id)
        .order("version_number", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    next_v = int(prev_v[0]["version_number"]) + 1 if prev_v else 1
    client.table("plant_versions").insert(
        {
            "plant_id": plant_id,
            "version_number": next_v,
            "previous_data": previous,
            "updated_data": {**previous, **updates},
            "edit_reason": body.edit_reason,
            "requires_reverification": sig_change,
            "edited_by": admin.user_id,
        }
    ).execute()
    updated = client.table("plants").update(updates).eq("id", plant_id).execute().data or []
    _audit(
        client,
        admin=admin,
        action="admin.plant.updated",
        entity_type="plant",
        entity_id=plant_id,
        changes={"version": next_v, "requires_reverification": sig_change},
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=updated[0])


@router.post("/plants/{plant_id}/archive", response_model=APIResponse[dict[str, Any]])
async def archive_plant(
    plant_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    now_iso = datetime.now(UTC).isoformat()
    res = (
        client.table("plants")
        .update({"approval_status": "ARCHIVED", "is_published": False, "deleted_at": now_iso})
        .eq("id", plant_id)
        .execute()
        .data
        or []
    )
    if not res:
        raise NotFoundError("Plant not found.", code="PLANT_NOT_FOUND")
    _audit(
        client, admin=admin, action="admin.plant.archived", entity_type="plant", entity_id=plant_id
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=res[0])


@router.post("/plants/{plant_id}/restore", response_model=APIResponse[dict[str, Any]])
async def restore_plant(
    plant_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    res = (
        client.table("plants")
        .update({"approval_status": "PENDING_REVIEW", "is_published": False, "deleted_at": None})
        .eq("id", plant_id)
        .execute()
        .data
        or []
    )
    if not res:
        raise NotFoundError("Plant not found.", code="PLANT_NOT_FOUND")
    _audit(
        client, admin=admin, action="admin.plant.restored", entity_type="plant", entity_id=plant_id
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=res[0])


@router.get("/categories", response_model=APIResponse[list[dict[str, Any]]])
async def list_admin_categories(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    cats = client.table("plant_categories").select("*").order("display_order").execute().data or []
    plants = client.table("plants").select("category").execute().data or []
    counts: dict[str, int] = {}
    for p in plants:
        c = str(p.get("category") or "")
        counts[c] = counts.get(c, 0) + 1
    return APIResponse(data=[{**c, "plant_count": counts.get(str(c["code"]), 0)} for c in cats])


@router.post(
    "/categories",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
)
async def create_admin_category(
    body: AdminCategoryRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    slug = body.slug or re.sub(r"[^a-z0-9]+", "-", body.display_name.lower()).strip("-")
    created = (
        client.table("plant_categories").insert({**body.model_dump(), "slug": slug}).execute().data
        or []
    )
    _audit(
        client,
        admin=admin,
        action="admin.category.created",
        entity_type="plant_category",
        entity_id=str(created[0]["id"]),
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=created[0])


@router.patch("/categories/{category_id}", response_model=APIResponse[dict[str, Any]])
async def update_admin_category(
    category_id: str,
    body: AdminCategoryUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    updates = body.model_dump(exclude_none=True)
    res = (
        client.table("plant_categories").update(updates).eq("id", category_id).execute().data or []
    )
    if not res:
        raise NotFoundError("Category not found.", code="CATEGORY_NOT_FOUND")
    _audit(
        client,
        admin=admin,
        action="admin.category.updated",
        entity_type="plant_category",
        entity_id=category_id,
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=res[0])


@router.delete("/categories/{category_id}", response_model=APIResponse[dict[str, Any]])
async def delete_admin_category(
    category_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    cats = (
        client.table("plant_categories").select("*").eq("id", category_id).limit(1).execute().data
        or []
    )
    if not cats:
        raise NotFoundError("Category not found.", code="CATEGORY_NOT_FOUND")
    code = str(cats[0]["code"])
    in_use = client.table("plants").select("id").eq("category", code).limit(1).execute().data or []
    if in_use:
        raise AppError(
            code="CATEGORY_IN_USE",
            message="Cannot delete a category that is still assigned to plants.",
            status_code=status.HTTP_409_CONFLICT,
        )
    client.table("plant_categories").delete().eq("id", category_id).execute()
    _audit(
        client,
        admin=admin,
        action="admin.category.deleted",
        entity_type="plant_category",
        entity_id=category_id,
    )
    invalidate_public_catalog_cache()
    return APIResponse(data={"deleted": True, "id": category_id})


@router.get("/taxonomy", response_model=APIResponse[list[dict[str, Any]]])
async def list_admin_taxonomy(
    search: str | None = Query(default=None, max_length=120),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = list(
        get_supabase_admin()
        .table("plant_taxonomy")
        .select("*")
        .order("scientific_name")
        .execute()
        .data
        or []
    )
    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r
            for r in rows
            if q in str(r.get("scientific_name") or "").lower()
            or q in str(r.get("family") or "").lower()
            or q in str(r.get("genus") or "").lower()
        ]
    return APIResponse(data=rows)


@router.post(
    "/taxonomy",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
)
async def create_admin_taxonomy(
    body: AdminTaxonomyRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    sci = f"{body.genus.strip()} {body.species.strip()}"
    created = (
        get_supabase_admin()
        .table("plant_taxonomy")
        .insert({**body.model_dump(), "scientific_name": sci})
        .execute()
        .data
        or []
    )
    _audit(
        get_supabase_admin(),
        admin=admin,
        action="admin.taxonomy.created",
        entity_type="plant_taxonomy",
        entity_id=str(created[0]["id"]),
    )
    return APIResponse(data=created[0])


@router.patch("/taxonomy/{taxonomy_id}", response_model=APIResponse[dict[str, Any]])
async def update_admin_taxonomy(
    taxonomy_id: str,
    body: AdminTaxonomyRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    sci = f"{body.genus.strip()} {body.species.strip()}"
    updated = (
        get_supabase_admin()
        .table("plant_taxonomy")
        .update({**body.model_dump(), "scientific_name": sci})
        .eq("id", taxonomy_id)
        .execute()
        .data
        or []
    )
    if not updated:
        raise NotFoundError("Taxonomy record not found.", code="TAXONOMY_NOT_FOUND")
    _audit(
        get_supabase_admin(),
        admin=admin,
        action="admin.taxonomy.updated",
        entity_type="plant_taxonomy",
        entity_id=taxonomy_id,
    )
    return APIResponse(data=updated[0])


@router.get("/settings", response_model=APIResponse[list[dict[str, Any]]])
async def list_settings(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = get_supabase_admin().table("app_settings").select("*").order("key").execute().data or []
    return APIResponse(data=rows)


@router.patch("/settings", response_model=APIResponse[dict[str, Any]])
async def update_setting(
    body: AdminSettingUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    existing = (
        client.table("app_settings").select("*").eq("key", body.key).limit(1).execute().data or []
    )
    payload = {"value": body.value, "updated_by": admin.user_id}
    if body.description is not None:
        payload["description"] = body.description
    if existing:
        res = client.table("app_settings").update(payload).eq("key", body.key).execute().data or []
    else:
        res = (
            client.table("app_settings")
            .insert({"key": body.key, "is_public": False, **payload})
            .execute()
            .data
            or []
        )
    _audit(
        client,
        admin=admin,
        action="admin.setting.updated",
        entity_type="app_settings",
        entity_id=body.key,
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=res[0])


@router.get("/website-config", response_model=APIResponse[dict[str, Any]])
async def get_website_config(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    rows = (
        get_supabase_admin()
        .table("website_configuration")
        .select("*")
        .eq("id", 1)
        .limit(1)
        .execute()
        .data
        or []
    )
    return APIResponse(
        data=rows[0]
        if rows
        else {
            "public_title": "AgnesFlora — St. Agnes College (Autonomous)",
            "public_search_enabled": True,
            "maintenance_mode": False,
        }
    )


@router.patch("/website-config", response_model=APIResponse[dict[str, Any]])
async def update_website_config(
    body: WebsiteConfigUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    updates = {**body.model_dump(exclude_none=True), "updated_by": admin.user_id}
    rows = client.table("website_configuration").update(updates).eq("id", 1).execute().data or []
    if not rows:
        rows = (
            client.table("website_configuration").insert({"id": 1, **updates}).execute().data or []
        )
    _audit(
        client,
        admin=admin,
        action="admin.website_config.updated",
        entity_type="website_configuration",
        entity_id="1",
        changes={"fields": list(updates.keys())},
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=rows[0])


@router.get("/audit-logs", response_model=APIResponse[list[dict[str, Any]]])
async def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    action: str | None = Query(default=None, max_length=120),
    entity_type: str | None = Query(default=None, max_length=80),
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    query = (
        get_supabase_admin()
        .table("audit_logs")
        .select(
            "id, actor_id, actor_role, action, entity_type, entity_id, "
            "request_id, changes, created_at"
        )
        .order("created_at", desc=True)
    )
    if action:
        query = query.eq("action", action)
    if entity_type:
        query = query.eq("entity_type", entity_type)
    rows = query.limit(limit).execute().data or []
    return APIResponse(data=rows)


@router.get("/audit-logs/export.csv")
async def export_audit_logs_csv(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> StreamingResponse:
    rows = (
        get_supabase_admin()
        .table("audit_logs")
        .select("id, actor_id, actor_role, action, entity_type, entity_id, request_id, created_at")
        .order("created_at", desc=True)
        .limit(500)
        .execute()
        .data
        or []
    )
    buf = io.StringIO()
    writer = csv.DictWriter(
        buf,
        fieldnames=[
            "id",
            "actor_id",
            "actor_role",
            "action",
            "entity_type",
            "entity_id",
            "request_id",
            "created_at",
        ],
    )
    writer.writeheader()
    for r in rows:
        writer.writerow({k: r.get(k, "") for k in writer.fieldnames})
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="agnesflora-audit-logs.csv"'},
    )


def _build_analytics(client: Any) -> dict[str, Any]:
    profiles = list(
        client.table("profiles").select("id, full_name, role_code, department_code").execute().data
        or []
    )
    plants = list(client.table("plants").select("category, is_native").execute().data or [])
    subs = list(
        client.table("plant_submissions").select("status, approved_by").execute().data or []
    )

    dept_counts: dict[str, int] = {}
    teacher_names: dict[str, str] = {}
    for p in profiles:
        if p.get("role_code") == "STUDENT":
            d = str(p.get("department_code") or "Unassigned")
            dept_counts[d] = dept_counts.get(d, 0) + 1
        elif p.get("role_code") == "TEACHER":
            teacher_names[str(p["id"])] = str(p.get("full_name") or "Teacher")

    cat_counts: dict[str, int] = {}
    native = exotic = unknown = 0
    for pl in plants:
        c = str(pl.get("category") or "OTHER")
        cat_counts[c] = cat_counts.get(c, 0) + 1
        if pl.get("is_native") is True:
            native += 1
        elif pl.get("is_native") is False:
            exotic += 1
        else:
            unknown += 1

    sub_status: dict[str, int] = {}
    t_approved: dict[str, int] = {}
    for s in subs:
        st = str(s.get("status") or "DRAFT")
        sub_status[st] = sub_status.get(st, 0) + 1
        if s.get("approved_by"):
            tid = str(s["approved_by"])
            t_approved[tid] = t_approved.get(tid, 0) + 1

    return {
        "students_by_department": [
            {"label": k, "count": v} for k, v in sorted(dept_counts.items())
        ],
        "plants_by_category": [
            {"label": k, "count": v} for k, v in sorted(cat_counts.items(), key=lambda kv: -kv[1])
        ],
        "plants_by_family": [],
        "native_vs_exotic": {"native": native, "exotic": exotic, "unknown": unknown},
        "submissions_by_status": [{"label": k, "count": v} for k, v in sorted(sub_status.items())],
        "teacher_verifications": [
            {
                "teacher_id": tid,
                "name": teacher_names.get(tid, tid[:8]),
                "approved": cnt,
                "rejected": 0,
            }
            for tid, cnt in sorted(t_approved.items(), key=lambda kv: -kv[1])
        ],
    }


@router.get("/analytics", response_model=APIResponse[dict[str, Any]])
async def get_admin_analytics(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    return APIResponse(data=_build_analytics(get_supabase_admin()))


@router.get("/analytics/export.csv")
async def export_admin_analytics_csv(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> StreamingResponse:
    data = _build_analytics(get_supabase_admin())
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Metric Group", "Label", "Count"])
    for item in data["students_by_department"]:
        writer.writerow(["students_by_department", item["label"], item["count"]])
    for item in data["plants_by_category"]:
        writer.writerow(["plants_by_category", item["label"], item["count"]])
    for item in data["submissions_by_status"]:
        writer.writerow(["submissions_by_status", item["label"], item["count"]])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="agnesflora-analytics.csv"'},
    )


@router.get("/system-health", response_model=APIResponse[list[dict[str, Any]]])
async def get_admin_system_health(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    settings = get_settings()
    now = datetime.now(UTC).isoformat()

    t0 = time.perf_counter()
    db_info = check_supabase_readiness()
    db_ms = round((time.perf_counter() - t0) * 1000, 2)
    db_state = (
        "HEALTHY"
        if db_info.get("status") == "connected"
        else "UNAVAILABLE"
        if db_info.get("status") == "error"
        else "UNKNOWN"
    )

    redis_info = get_cache_service().ping()
    redis_state = (
        "HEALTHY"
        if redis_info.get("status") == "connected"
        else "DEGRADED"
        if redis_info.get("status") == "unconfigured"
        else "UNAVAILABLE"
    )

    return APIResponse(
        data=[
            {
                "service": "FastAPI Backend",
                "status": "HEALTHY",
                "latency_ms": 0.5,
                "checked_at": now,
                "detail": settings.environment,
            },
            {
                "service": "PostgreSQL (Supabase)",
                "status": db_state,
                "latency_ms": db_ms,
                "checked_at": now,
                "detail": db_info.get("status"),
            },
            {
                "service": "Upstash Redis",
                "status": redis_state,
                "latency_ms": redis_info.get("latency_ms"),
                "checked_at": now,
                "detail": redis_info.get("status"),
            },
            {
                "service": "Supabase Storage",
                "status": "HEALTHY" if settings.is_supabase_admin_configured else "UNKNOWN",
                "latency_ms": None,
                "checked_at": now,
                "detail": "Configured"
                if settings.is_supabase_admin_configured
                else "Admin key unset",
            },
            {
                "service": "Supabase Auth",
                "status": "HEALTHY" if settings.is_supabase_configured else "UNKNOWN",
                "latency_ms": None,
                "checked_at": now,
                "detail": "Configured" if settings.is_supabase_configured else "Public keys unset",
            },
        ]
    )


@router.get("/notifications", response_model=APIResponse[list[NotificationItem]])
async def get_admin_notifications(
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[NotificationItem]]:
    rows = (
        get_supabase_admin()
        .table("notifications")
        .select("id, type, title, body, data, is_read, read_at, created_at")
        .eq("recipient_id", admin.user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )
    return APIResponse(data=[NotificationItem.model_validate(r) for r in rows])


@router.patch("/notifications/{notification_id}/read", response_model=APIResponse[dict[str, Any]])
async def mark_admin_notification_read(
    notification_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    now_iso = datetime.now(UTC).isoformat()
    res = (
        get_supabase_admin()
        .table("notifications")
        .update({"is_read": True, "read_at": now_iso})
        .eq("id", notification_id)
        .eq("recipient_id", admin.user_id)
        .execute()
        .data
        or []
    )
    if not res:
        raise NotFoundError("Notification not found.", code="NOTIFICATION_NOT_FOUND")
    return APIResponse(data={"id": notification_id, "is_read": True, "read_at": now_iso})


# =============================================================================
# Phase 8 — Super Admin Botanical Glossary Management
# =============================================================================


@router.get("/locations", response_model=APIResponse[list[dict[str, Any]]])
async def list_admin_locations(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("plant_locations")
        .select("*")
        .order("zone_name")
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.post(
    "/locations",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
)
async def create_admin_location(
    body: AdminLocationRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    existing = (
        client.table("plant_locations")
        .select("id")
        .eq("zone_code", body.zone_code)
        .limit(1)
        .execute()
        .data
        or []
    )
    if existing:
        raise AppError(
            code="DUPLICATE_ZONE_CODE",
            message=f"Zone code '{body.zone_code}' already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if (
        not body.allow_nearby_coordinates
        and body.latitude is not None
        and body.longitude is not None
    ):
        all_locs = (
            client.table("plant_locations")
            .select("id, zone_code, zone_name, latitude, longitude")
            .execute()
            .data
            or []
        )
        nearby = find_nearby_location(all_locs, body.latitude, body.longitude)
        if nearby:
            match_row, dist_m = nearby
            raise AppError(
                code="DUPLICATE_LOCATION_COORDINATES",
                message=(
                    f"Zone '{match_row.get('zone_name')}' ({match_row.get('zone_code')}) "
                    f"already exists ~{dist_m:.0f} m away at those coordinates. "
                    "Edit that zone or confirm to create a separate zone anyway."
                ),
                status_code=status.HTTP_409_CONFLICT,
            )
    payload = body.model_dump(exclude={"allow_nearby_coordinates"})
    created = client.table("plant_locations").insert(payload).execute().data or []
    _audit(
        client,
        admin=admin,
        action="admin.location.created",
        entity_type="plant_location",
        entity_id=str(created[0]["id"]) if created else None,
        changes={"zone_code": body.zone_code},
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=created[0])


@router.patch("/locations/{location_id}", response_model=APIResponse[dict[str, Any]])
async def update_admin_location(
    location_id: str,
    body: AdminLocationUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    updates = body.model_dump(
        exclude_none=True, exclude={"clear_coordinates", "allow_nearby_coordinates"}
    )
    if body.clear_coordinates:
        updates["latitude"] = None
        updates["longitude"] = None
    if not updates:
        raise AppError("EMPTY_UPDATE", "No fields provided to update.", status_code=400)
    if (
        not body.clear_coordinates
        and not body.allow_nearby_coordinates
        and "latitude" in updates
        and "longitude" in updates
        and updates["latitude"] is not None
        and updates["longitude"] is not None
    ):
        all_locs = (
            client.table("plant_locations")
            .select("id, zone_code, zone_name, latitude, longitude")
            .execute()
            .data
            or []
        )
        nearby = find_nearby_location(
            all_locs,
            float(updates["latitude"]),
            float(updates["longitude"]),
            exclude_id=location_id,
        )
        if nearby:
            match_row, dist_m = nearby
            raise AppError(
                code="DUPLICATE_LOCATION_COORDINATES",
                message=(
                    f"Zone '{match_row.get('zone_name')}' ({match_row.get('zone_code')}) "
                    f"already exists ~{dist_m:.0f} m away at those coordinates."
                ),
                status_code=status.HTTP_409_CONFLICT,
            )
    updated = (
        client.table("plant_locations")
        .update(updates)
        .eq("id", location_id)
        .execute()
        .data
        or []
    )
    if not updated:
        raise NotFoundError("Garden zone not found.", code="LOCATION_NOT_FOUND")
    _audit(
        client,
        admin=admin,
        action="admin.location.updated",
        entity_type="plant_location",
        entity_id=location_id,
        changes={"keys": sorted(updates.keys())},
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=updated[0])


@router.delete("/locations/{location_id}", response_model=APIResponse[dict[str, Any]])
async def delete_admin_location(
    location_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    deleted = (
        client.table("plant_locations")
        .delete()
        .eq("id", location_id)
        .execute()
        .data
        or []
    )
    if not deleted:
        raise NotFoundError("Garden zone not found.", code="LOCATION_NOT_FOUND")
    _audit(
        client,
        admin=admin,
        action="admin.location.deleted",
        entity_type="plant_location",
        entity_id=location_id,
    )
    invalidate_public_catalog_cache()
    return APIResponse(data={"deleted": True, "id": location_id})


@router.get("/glossary", response_model=APIResponse[list[dict[str, Any]]])
async def admin_list_glossary(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    rows = (
        get_supabase_admin()
        .table("botanical_glossary")
        .select("id, slug, term, definition, category, related_terms, is_active, updated_at")
        .order("term")
        .execute()
        .data
        or []
    )
    return APIResponse(data=list(rows))


@router.post(
    "/glossary",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_glossary(
    body: AdminGlossaryRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    slug = (
        re.sub(r"[^a-z0-9]+", "-", (body.slug or body.term).lower()).strip("-") or "term"
    )
    existing = (
        client.table("botanical_glossary").select("id").eq("slug", slug).limit(1).execute().data
        or []
    )
    if existing:
        raise AppError(
            code="GLOSSARY_EXISTS",
            message=f"Glossary term '{slug}' already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )
    created = (
        client.table("botanical_glossary")
        .insert(
            {
                "slug": slug,
                "term": body.term.strip(),
                "definition": body.definition.strip(),
                "category": body.category.strip(),
                "related_terms": [t.strip().lower() for t in body.related_terms if t.strip()],
                "is_active": body.is_active,
                "updated_by": admin.user_id,
            }
        )
        .execute()
        .data
        or []
    )
    get_cache_service().invalidate_namespace("public:glossary")
    _audit(
        client,
        admin=admin,
        action="admin.glossary.created",
        entity_type="botanical_glossary",
        entity_id=str(created[0]["id"]) if created else None,
        changes={"slug": slug, "term": body.term},
    )
    return APIResponse(data=created[0] if created else {"slug": slug})


@router.patch("/glossary/{entry_id}", response_model=APIResponse[dict[str, Any]])
async def admin_update_glossary(
    entry_id: str,
    body: AdminGlossaryUpdateRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    updates: dict[str, Any] = {"updated_by": admin.user_id}
    for k, v in body.model_dump(exclude_none=True).items():
        updates[k] = v
    res = (
        client.table("botanical_glossary")
        .update(updates)
        .eq("id", entry_id)
        .execute()
        .data
        or []
    )
    if not res:
        raise NotFoundError("Glossary entry not found.", code="GLOSSARY_NOT_FOUND")
    get_cache_service().invalidate_namespace("public:glossary")
    _audit(
        client,
        admin=admin,
        action="admin.glossary.updated",
        entity_type="botanical_glossary",
        entity_id=entry_id,
        changes=updates,
    )
    return APIResponse(data=res[0])


@router.delete("/glossary/{entry_id}", response_model=APIResponse[dict[str, Any]])
async def admin_delete_glossary(
    entry_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    existing = (
        client.table("botanical_glossary").select("id, slug").eq("id", entry_id).limit(1).execute()
    )
    if not existing.data:
        raise NotFoundError("Glossary entry not found.", code="GLOSSARY_NOT_FOUND")
    client.table("botanical_glossary").delete().eq("id", entry_id).execute()
    get_cache_service().invalidate_namespace("public:glossary")
    _audit(
        client,
        admin=admin,
        action="admin.glossary.deleted",
        entity_type="botanical_glossary",
        entity_id=entry_id,
        changes={"slug": existing.data[0].get("slug")},
    )
    return APIResponse(data={"id": entry_id, "deleted": True})
