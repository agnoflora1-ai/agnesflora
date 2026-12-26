from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.errors import NotImplementedPhaseError
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, require_roles

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get(
    "/status",
    response_model=APIResponse[dict],
    summary="Analytics module foundation status (role-restricted)",
)
async def analytics_status(
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict]:
    return APIResponse(
        data={
            "scope": "ALL" if user.role == "SUPER_ADMIN" else "DEPARTMENT",
            "department_code": user.department_code,
            "dashboards_enabled": False,
            "phase_note": "Analytics dashboards are scheduled for a later phase.",
        }
    )


@router.get(
    "/overview",
    summary="Analytics overview dashboard (deferred to later phase)",
)
async def analytics_overview(
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> None:
    raise NotImplementedPhaseError("Analytics dashboards", phase="Phase 4")
