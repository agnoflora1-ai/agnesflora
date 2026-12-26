from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.config import get_settings
from app.core.redis import rate_limit
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, get_current_user
from app.models.schemas import NotificationPreferences, ProfileResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])


def build_profile_response(user: AuthenticatedUser) -> ProfileResponse:
    settings = get_settings()
    avatar_url: str | None = None
    if user.avatar_storage_path and settings.supabase_url and not settings.supabase_url.startswith(
        "https://YOUR_"
    ):
        avatar_url = (
            f"{settings.supabase_url.rstrip('/')}/storage/v1/object/public/"
            f"plant-images/{user.avatar_storage_path.lstrip('/')}"
        )
    return ProfileResponse(
        user_id=user.user_id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        department_code=user.department_code,
        register_number=user.register_number,
        phone=user.phone,
        avatar_storage_path=user.avatar_storage_path,
        avatar_url=avatar_url,
        academic_year=user.academic_year,
        designation=user.designation,
        theme_preference=user.theme_preference,  # type: ignore[arg-type]
        notification_preferences=NotificationPreferences.model_validate(
            user.notification_preferences
        ),
        is_active=user.is_active,
    )


@router.get(
    "/me",
    response_model=APIResponse[ProfileResponse],
    summary="Return verified identity and authoritative DB role",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_authenticated_me(
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[ProfileResponse]:
    """Verifies the Supabase JWT and returns the profile and role from PostgreSQL.

    Frontend-supplied role fields are ignored everywhere in this backend.
    """
    return APIResponse(data=build_profile_response(user))


@router.post(
    "/session/verify",
    response_model=APIResponse[dict],
    summary="Verify active Supabase access token",
    dependencies=[Depends(rate_limit("auth"))],
)
async def verify_session(
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict]:
    return APIResponse(
        data={
            "valid": True,
            "user_id": user.user_id,
            "role": user.role,
            "token_exp": user.token_exp,
        }
    )
