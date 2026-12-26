from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.core.errors import NotFoundError
from app.core.redis import rate_limit
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin
from app.models.schemas import NotificationItem

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class NotificationPreferencesPatch(BaseModel):
    push_enabled: bool | None = None
    submission_updates: bool | None = None
    app_updates: bool | None = None
    announcements: bool | None = None


@router.get(
    "",
    response_model=APIResponse[list[NotificationItem]],
    summary="List current user's notifications",
    dependencies=[Depends(rate_limit("auth"))],
)
async def list_my_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[list[NotificationItem]]:
    query = (
        get_supabase_admin()
        .table("notifications")
        .select("id, type, title, body, data, is_read, read_at, created_at")
        .eq("recipient_id", user.user_id)
    )
    if unread_only:
        query = query.eq("is_read", False)
    rows = query.order("created_at", desc=True).limit(limit).execute().data or []
    return APIResponse(data=[NotificationItem.model_validate(row) for row in rows])


@router.get(
    "/unread-count",
    response_model=APIResponse[dict[str, int]],
    summary="Get unread notification count for authenticated user",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_unread_count(
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, int]]:
    rows = (
        get_supabase_admin()
        .table("notifications")
        .select("id")
        .eq("recipient_id", user.user_id)
        .eq("is_read", False)
        .execute()
        .data
        or []
    )
    return APIResponse(data={"unread_count": len(rows)})


@router.post(
    "/{notification_id}/read",
    response_model=APIResponse[dict[str, Any]],
    summary="Mark one owned notification as read",
    dependencies=[Depends(rate_limit("auth"))],
)
@router.patch(
    "/{notification_id}/read",
    response_model=APIResponse[dict[str, Any]],
    summary="Mark one owned notification as read (PATCH alias)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def mark_notification_read(
    notification_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    now_iso = datetime.now(UTC).isoformat()
    result = (
        get_supabase_admin()
        .table("notifications")
        .update({"is_read": True, "read_at": now_iso})
        .eq("id", notification_id)
        .eq("recipient_id", user.user_id)
        .execute()
    )
    if not (result.data or []):
        raise NotFoundError("Notification not found.", code="NOTIFICATION_NOT_FOUND")
    return APIResponse(data={"id": notification_id, "is_read": True, "read_at": now_iso})


@router.post(
    "/read-all",
    response_model=APIResponse[dict[str, Any]],
    summary="Mark all unread notifications as read for current user",
    dependencies=[Depends(rate_limit("auth"))],
)
async def mark_all_notifications_read(
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    now_iso = datetime.now(UTC).isoformat()
    res = (
        get_supabase_admin()
        .table("notifications")
        .update({"is_read": True, "read_at": now_iso})
        .eq("recipient_id", user.user_id)
        .eq("is_read", False)
        .execute()
    )
    return APIResponse(data={"marked_read": len(res.data or []), "read_at": now_iso})


@router.get(
    "/preferences",
    response_model=APIResponse[dict[str, Any]],
    summary="Get authenticated user notification preferences",
)
async def get_notification_preferences(
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    rows = (
        get_supabase_admin()
        .table("profiles")
        .select("notification_preferences")
        .eq("id", user.user_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    defaults = {
        "push_enabled": True,
        "submission_updates": True,
        "app_updates": True,
        "announcements": True,
    }
    if rows and isinstance(rows[0].get("notification_preferences"), dict):
        defaults.update(rows[0]["notification_preferences"])
    return APIResponse(data=defaults)


@router.patch(
    "/preferences",
    response_model=APIResponse[dict[str, Any]],
    summary="Update authenticated user notification preferences",
)
async def update_notification_preferences(
    body: NotificationPreferencesPatch,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    current_res = await get_notification_preferences(user=user)
    merged = dict(current_res.data)
    for k, v in body.model_dump(exclude_none=True).items():
        merged[k] = v
    client.table("profiles").update({"notification_preferences": merged}).eq(
        "id", user.user_id
    ).execute()
    return APIResponse(data=merged)


@router.delete(
    "/{notification_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Delete an owned notification",
)
async def delete_notification(
    notification_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    res = (
        get_supabase_admin()
        .table("notifications")
        .delete()
        .eq("id", notification_id)
        .eq("recipient_id", user.user_id)
        .execute()
    )
    if not (res.data or []):
        raise NotFoundError("Notification not found.", code="NOTIFICATION_NOT_FOUND")
    return APIResponse(data={"id": notification_id, "deleted": True})
