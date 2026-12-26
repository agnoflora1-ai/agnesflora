from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.v1.routes.auth import build_profile_response
from app.core.errors import NotFoundError
from app.core.redis import rate_limit
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin
from app.models.schemas import NotificationPreferences, ProfileResponse, ProfileUpdateRequest

router = APIRouter(prefix="/users", tags=["Users"])


@router.get(
    "/me",
    response_model=APIResponse[ProfileResponse],
    summary="Get current user profile",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_my_profile(
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[ProfileResponse]:
    return APIResponse(data=build_profile_response(user))


@router.patch(
    "/me",
    response_model=APIResponse[ProfileResponse],
    summary="Update safe personal profile fields and app preferences only",
    dependencies=[Depends(rate_limit("auth"))],
)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[ProfileResponse]:
    updates = payload.model_dump(exclude_none=True, mode="json")
    if not updates:
        return APIResponse(data=build_profile_response(user))

    client = get_supabase_admin()
    result = (
        client.table("profiles")
        .update(updates)
        .eq("id", user.user_id)
        .select(
            "id, email, full_name, role_code, department_code, register_number, "
            "phone, avatar_storage_path, academic_year, designation, "
            "theme_preference, notification_preferences, is_active"
        )
        .execute()
    )
    rows = result.data or []
    if not rows:
        raise NotFoundError("Profile not found.")
    row = rows[0]
    prefs = row.get("notification_preferences")
    return APIResponse(
        data=ProfileResponse(
            user_id=str(row["id"]),
            email=str(row["email"]),
            full_name=str(row["full_name"]),
            role=row["role_code"],
            department_code=row.get("department_code"),
            register_number=row.get("register_number"),
            phone=row.get("phone"),
            avatar_storage_path=row.get("avatar_storage_path"),
            academic_year=row.get("academic_year"),
            designation=row.get("designation"),
            theme_preference=row.get("theme_preference") or "system",
            notification_preferences=NotificationPreferences.model_validate(
                prefs if isinstance(prefs, dict) else {}
            ),
            is_active=bool(row.get("is_active", True)),
        )
    )
