from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.errors import NotImplementedPhaseError
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, require_roles

router = APIRouter(prefix="/teachers", tags=["Teachers"])


@router.get(
    "/context",
    response_model=APIResponse[dict],
    summary="Return department scope for authenticated faculty reviewer",
)
async def get_teacher_context(
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict]:
    return APIResponse(
        data={
            "user_id": user.user_id,
            "role": user.role,
            "department_code": user.department_code,
            "review_workflow_enabled": False,
        }
    )


@router.get(
    "/submissions",
    summary="Department submission review queue (deferred to later phase)",
)
async def list_department_submissions(
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> None:
    raise NotImplementedPhaseError("Plant submission review workflow", phase="Phase 2")
