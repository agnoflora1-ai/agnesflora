from __future__ import annotations

import logging
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from pydantic import BaseModel, Field

from app.core.errors import (
    AppError,
    ForbiddenError,
    NotFoundError,
)
from app.core.logging import request_id_ctx
from app.core.redis import rate_limit
from app.core.responses import APIResponse, PaginatedResponse, build_pagination
from app.core.security import AuthenticatedUser, require_roles
from app.core.storage import BUCKET_PLANT_DRAFTS, get_storage_service
from app.core.supabase import get_supabase_admin
from app.models.schemas import ConservationStatus, PlantCategory

logger = logging.getLogger("agnesflora.student")

router = APIRouter(prefix="/student", tags=["Student Submissions"])

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_IMAGE_TYPES: dict[str, str] = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}

SubmissionImageType = Literal[
    "WHOLE_PLANT",
    "LEAVES",
    "FLOWERS",
    "FRUITS",
    "STEM_OR_BARK",
    "OTHER",
]

StudentFilterStatus = Literal["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED"]


class PlantSubmissionPayload(BaseModel):
    """Explicit allow-list of botanical fields; ignores status/owner/reviewer fields."""

    common_name: str = Field(default="", max_length=180)
    scientific_name: str = Field(default="", max_length=220)
    kannada_name: str | None = Field(default=None, max_length=180)
    malayalam_name: str | None = Field(default=None, max_length=180)
    hindi_name: str | None = Field(default=None, max_length=180)
    other_names: str | None = Field(default=None, max_length=300)
    category: PlantCategory = "OTHER"
    growth_type: str | None = Field(default=None, max_length=80)

    kingdom: str | None = Field(default=None, max_length=120)
    division: str | None = Field(default=None, max_length=120)
    class_name: str | None = Field(default=None, max_length=120)
    order_name: str | None = Field(default=None, max_length=120)
    family: str | None = Field(default=None, max_length=120)
    genus: str | None = Field(default=None, max_length=120)
    species: str | None = Field(default=None, max_length=120)

    general_description: str | None = Field(default=None, max_length=3000)
    leaf_characteristics: str | None = Field(default=None, max_length=1500)
    flower_characteristics: str | None = Field(default=None, max_length=1500)
    fruit_characteristics: str | None = Field(default=None, max_length=1500)
    stem_characteristics: str | None = Field(default=None, max_length=1500)
    root_characteristics: str | None = Field(default=None, max_length=1500)
    flowering_season: str | None = Field(default=None, max_length=160)
    special_characteristics: str | None = Field(default=None, max_length=1500)

    habitat: str | None = Field(default=None, max_length=500)
    native_region: str | None = Field(default=None, max_length=300)
    origin_type: Literal["NATIVE", "EXOTIC", "UNKNOWN"] | None = "UNKNOWN"
    sunlight_requirements: str | None = Field(default=None, max_length=200)
    watering_requirements: str | None = Field(default=None, max_length=200)
    soil_type: str | None = Field(default=None, max_length=200)
    growing_conditions: str | None = Field(default=None, max_length=1000)
    conservation_status: ConservationStatus | None = "UNKNOWN"

    medicinal_uses: str | None = Field(default=None, max_length=2000)
    ornamental_uses: str | None = Field(default=None, max_length=1500)
    culinary_uses: str | None = Field(default=None, max_length=1500)
    ecological_importance: str | None = Field(default=None, max_length=2000)
    other_uses: str | None = Field(default=None, max_length=1500)
    interesting_facts: str | None = Field(default=None, max_length=1500)
    toxicity_info: str | None = Field(default=None, max_length=1000)

    college_block: str | None = Field(default=None, max_length=160)
    garden_area: str | None = Field(default=None, max_length=160)
    location_description: str | None = Field(default=None, max_length=500)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class CreateStudentPlantRequest(BaseModel):
    client_draft_id: str | None = Field(default=None, max_length=64)
    payload: PlantSubmissionPayload


class UpdateStudentPlantRequest(BaseModel):
    payload: PlantSubmissionPayload


class SubmissionImageRecord(BaseModel):
    id: str
    submission_id: str
    storage_bucket: str
    storage_path: str
    signed_url: str | None = None
    original_filename: str | None = None
    mime_type: str
    file_size_bytes: int
    image_type: SubmissionImageType
    caption: str | None = None
    sort_order: int = 0
    created_at: datetime


class StudentPlantSummary(BaseModel):
    id: str
    plant_id: str | None = None
    submission_code: str
    client_draft_id: str | None = None
    common_name: str
    scientific_name: str
    category: PlantCategory = "OTHER"
    status: str
    thumbnail_url: str | None = None
    reviewer_notes: str | None = None
    rejection_reason: str | None = None
    resubmission_count: int = 0
    image_count: int = 0
    submitted_at: datetime | None = None
    updated_at: datetime
    created_at: datetime


class StudentPlantDetail(StudentPlantSummary):
    payload: PlantSubmissionPayload
    images: list[SubmissionImageRecord] = Field(default_factory=list)
    can_edit: bool
    can_delete: bool
    can_submit: bool
    can_resubmit: bool


class SubmissionHistoryItem(BaseModel):
    id: str
    submission_id: str
    actor_role: str | None = None
    from_status: str | None = None
    to_status: str
    action: str
    notes: str | None = None
    created_at: datetime


class StudentDashboardData(BaseModel):
    student_name: str
    department_code: str | None = None
    avatar_url: str | None = None
    total_contributed: int = 0
    draft_count: int = 0
    pending_review_count: int = 0
    approved_count: int = 0
    rejected_count: int = 0
    recent_activity: list[StudentPlantSummary] = Field(default_factory=list)


def _generate_submission_code() -> str:
    return f"AF-{datetime.now(UTC).year}-{secrets.token_hex(3).upper()}"


def detect_real_image_mime(content: bytes) -> str | None:
    """Inspects magic bytes so renamed non-image files cannot bypass MIME checks."""
    if len(content) >= 3 and content[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(content) >= 8 and content[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def _signed_url_safe(bucket: str, path: str) -> str | None:
    try:
        return get_storage_service().create_signed_download_url(
            bucket=bucket, storage_path=path, expires_in_seconds=900
        )
    except Exception:
        return None


def _log_history(
    client: Any,
    *,
    submission_id: str,
    user: AuthenticatedUser,
    from_status: str | None,
    to_status: str,
    action: str,
    notes: str | None = None,
) -> None:
    try:
        client.table("plant_submission_history").insert(
            {
                "submission_id": submission_id,
                "actor_id": user.user_id,
                "actor_role": user.role,
                "from_status": from_status,
                "to_status": to_status,
                "action": action,
                "notes": notes,
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to record submission history: %s", exc)


def _log_audit(
    client: Any,
    *,
    user: AuthenticatedUser,
    action: str,
    entity_id: str,
    changes: dict[str, Any] | None = None,
) -> None:
    try:
        client.table("audit_logs").insert(
            {
                "actor_id": user.user_id,
                "actor_role": user.role,
                "action": action,
                "entity_type": "plant_submission",
                "entity_id": entity_id,
                "request_id": request_id_ctx.get(),
                "changes": changes or {},
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to record audit log: %s", exc)


def _notify_student(client: Any, user_id: str, title: str, body: str, data: dict[str, Any]) -> None:
    try:
        client.table("notifications").insert(
            {
                "recipient_id": user_id,
                "type": "SUBMISSION_STATUS",
                "title": title,
                "body": body,
                "data": data,
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to create notification: %s", exc)


def _load_owned_submission(client: Any, plant_id: str, user: AuthenticatedUser) -> dict[str, Any]:
    res = (
        client.table("plant_submissions")
        .select("*")
        .eq("id", plant_id)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    if not rows:
        raise NotFoundError("Plant submission not found.", code="SUBMISSION_NOT_FOUND")
    row = rows[0]
    if str(row.get("submitted_by")) != user.user_id:
        raise ForbiddenError(
            "You do not have permission to access another student's record.",
            code="FORBIDDEN_OWNERSHIP",
        )
    return row


def _fetch_images_for_submission(client: Any, submission_id: str) -> list[SubmissionImageRecord]:
    res = (
        client.table("submission_images")
        .select("*")
        .eq("submission_id", submission_id)
        .order("sort_order")
        .order("created_at")
        .execute()
    )
    rows = res.data or []
    return [
        SubmissionImageRecord(
            id=str(img["id"]),
            submission_id=str(img["submission_id"]),
            storage_bucket=str(img["storage_bucket"]),
            storage_path=str(img["storage_path"]),
            signed_url=_signed_url_safe(img["storage_bucket"], img["storage_path"]),
            original_filename=img.get("original_filename"),
            mime_type=str(img["mime_type"]),
            file_size_bytes=int(img["file_size_bytes"]),
            image_type=img["image_type"],
            caption=img.get("caption"),
            sort_order=int(img.get("sort_order", 0)),
            created_at=img["created_at"],
        )
        for img in rows
    ]


def _to_summary(
    row: dict[str, Any], images: list[dict[str, Any]] | None = None
) -> StudentPlantSummary:
    raw_payload = row.get("payload")
    payload: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    img_rows = images if images is not None else []
    thumb = None
    if img_rows:
        thumb = _signed_url_safe(img_rows[0]["storage_bucket"], img_rows[0]["storage_path"])
    return StudentPlantSummary(
        id=str(row["id"]),
        plant_id=str(row["plant_id"]) if row.get("plant_id") else None,
        submission_code=str(row.get("submission_code") or str(row["id"])[:8].upper()),
        client_draft_id=str(row["client_draft_id"]) if row.get("client_draft_id") else None,
        common_name=str(row.get("common_name") or payload.get("common_name") or "Untitled Draft"),
        scientific_name=str(row.get("scientific_name") or payload.get("scientific_name") or ""),
        category=row.get("category") or payload.get("category") or "OTHER",
        status=str(row["status"]),
        thumbnail_url=thumb,
        reviewer_notes=row.get("reviewer_notes"),
        rejection_reason=row.get("rejection_reason"),
        resubmission_count=int(row.get("resubmission_count") or 0),
        image_count=len(img_rows),
        submitted_at=row.get("submitted_at"),
        updated_at=row["updated_at"],
        created_at=row["created_at"],
    )


def _to_detail(client: Any, row: dict[str, Any]) -> StudentPlantDetail:
    images = _fetch_images_for_submission(client, str(row["id"]))
    raw_payload = row.get("payload")
    payload_dict: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    status_val = str(row["status"])
    editable = status_val in ("DRAFT", "REJECTED", "REVISION_REQUESTED")
    return StudentPlantDetail(
        id=str(row["id"]),
        plant_id=str(row["plant_id"]) if row.get("plant_id") else None,
        submission_code=str(row.get("submission_code") or str(row["id"])[:8].upper()),
        client_draft_id=str(row["client_draft_id"]) if row.get("client_draft_id") else None,
        common_name=str(
            row.get("common_name") or payload_dict.get("common_name") or "Untitled Draft"
        ),
        scientific_name=str(
            row.get("scientific_name") or payload_dict.get("scientific_name") or ""
        ),
        category=row.get("category") or payload_dict.get("category") or "OTHER",
        status=status_val,
        thumbnail_url=images[0].signed_url if images else None,
        reviewer_notes=row.get("reviewer_notes"),
        rejection_reason=row.get("rejection_reason"),
        resubmission_count=int(row.get("resubmission_count") or 0),
        image_count=len(images),
        submitted_at=row.get("submitted_at"),
        updated_at=row["updated_at"],
        created_at=row["created_at"],
        payload=PlantSubmissionPayload.model_validate(payload_dict),
        images=images,
        can_edit=editable,
        can_delete=status_val == "DRAFT",
        can_submit=status_val == "DRAFT",
        can_resubmit=status_val in ("REJECTED", "REVISION_REQUESTED"),
    )


def _validate_required_for_submission(payload_dict: dict[str, Any]) -> None:
    common = str(payload_dict.get("common_name") or "").strip()
    scientific = str(payload_dict.get("scientific_name") or "").strip()
    if len(common) < 2:
        raise AppError(
            code="MISSING_COMMON_NAME",
            message="Common name (minimum 2 characters) is required before submitting.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if len(scientific) < 2:
        raise AppError(
            code="MISSING_SCIENTIFIC_NAME",
            message="Scientific name (minimum 2 characters) is required before submitting.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )


@router.get(
    "/dashboard",
    response_model=APIResponse[StudentDashboardData],
    summary="Real-time dashboard metrics for authenticated student",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_student_dashboard(
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[StudentDashboardData]:
    client = get_supabase_admin()
    rows = (
        client.table("plant_submissions")
        .select("*")
        .eq("submitted_by", user.user_id)
        .order("updated_at", desc=True)
        .execute()
        .data
        or []
    )
    draft_count = sum(1 for r in rows if r.get("status") == "DRAFT")
    pending_count = sum(1 for r in rows if r.get("status") == "PENDING_REVIEW")
    approved_count = sum(1 for r in rows if r.get("status") == "APPROVED")
    rejected_count = sum(1 for r in rows if r.get("status") == "REJECTED")

    recent_rows = rows[:6]
    recent_ids = [str(r["id"]) for r in recent_rows]
    images_by_sub: dict[str, list[dict[str, Any]]] = {}
    if recent_ids:
        img_res = (
            client.table("submission_images")
            .select("submission_id, storage_bucket, storage_path, sort_order")
            .in_("submission_id", recent_ids)
            .order("sort_order")
            .execute()
            .data
            or []
        )
        for img in img_res:
            images_by_sub.setdefault(str(img["submission_id"]), []).append(img)

    return APIResponse(
        data=StudentDashboardData(
            student_name=user.full_name,
            department_code=user.department_code,
            total_contributed=len(rows),
            draft_count=draft_count,
            pending_review_count=pending_count,
            approved_count=approved_count,
            rejected_count=rejected_count,
            recent_activity=[
                _to_summary(r, images_by_sub.get(str(r["id"]), [])) for r in recent_rows
            ],
        )
    )


@router.get(
    "/plants",
    response_model=PaginatedResponse[StudentPlantSummary],
    summary="List authenticated student's own plant drafts and submissions",
    dependencies=[Depends(rate_limit("auth"))],
)
async def list_student_plants(
    search: str | None = Query(default=None, max_length=120),
    status_filter: StudentFilterStatus | None = Query(default=None, alias="status"),
    sort: Literal["updated_desc", "submitted_desc"] = Query(default="updated_desc"),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=20, ge=1, le=50),
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> PaginatedResponse[StudentPlantSummary]:
    client = get_supabase_admin()
    query = (
        client.table("plant_submissions")
        .select("*")
        .eq("submitted_by", user.user_id)
    )
    if status_filter:
        query = query.eq("status", status_filter)
    sort_col = "submitted_at" if sort == "submitted_desc" else "updated_at"
    rows = list(query.order(sort_col, desc=True).execute().data or [])

    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r
            for r in rows
            if q in str(r.get("common_name") or "").lower()
            or q in str(r.get("scientific_name") or "").lower()
            or q in str(r.get("submission_code") or "").lower()
        ]

    total = len(rows)
    offset = (page - 1) * page_size
    page_rows = rows[offset : offset + page_size]
    sub_ids = [str(r["id"]) for r in page_rows]
    images_by_sub: dict[str, list[dict[str, Any]]] = {}
    if sub_ids:
        img_res = (
            client.table("submission_images")
            .select("submission_id, storage_bucket, storage_path, sort_order")
            .in_("submission_id", sub_ids)
            .order("sort_order")
            .execute()
            .data
            or []
        )
        for img in img_res:
            images_by_sub.setdefault(str(img["submission_id"]), []).append(img)

    items = [_to_summary(r, images_by_sub.get(str(r["id"]), [])) for r in page_rows]
    return PaginatedResponse(
        data=items, pagination=build_pagination(page=page, page_size=page_size, total_items=total)
    )


@router.post(
    "/plants",
    response_model=APIResponse[StudentPlantDetail],
    status_code=status.HTTP_201_CREATED,
    summary="Create a new student plant draft (idempotent via client_draft_id)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def create_student_plant_draft(
    body: CreateStudentPlantRequest,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[StudentPlantDetail]:
    client = get_supabase_admin()

    # Duplicate protection for offline retries using client_draft_id
    if body.client_draft_id:
        existing = (
            client.table("plant_submissions")
            .select("*")
            .eq("client_draft_id", body.client_draft_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if existing:
            if str(existing[0].get("submitted_by")) != user.user_id:
                raise ForbiddenError(
                    "Draft ID belongs to another user.", code="FORBIDDEN_OWNERSHIP"
                )
            return APIResponse(data=_to_detail(client, existing[0]))

    payload_dict = body.payload.model_dump(mode="json")
    insert_row = {
        "client_draft_id": body.client_draft_id,
        "submission_code": _generate_submission_code(),
        "submitted_by": user.user_id,
        "department_code": user.department_code,
        "status": "DRAFT",
        "common_name": payload_dict.get("common_name") or "",
        "scientific_name": payload_dict.get("scientific_name") or "",
        "category": payload_dict.get("category") or "OTHER",
        "payload": payload_dict,
    }
    created = client.table("plant_submissions").insert(insert_row).execute().data
    if not created:
        raise AppError("DB_INSERT_FAILED", "Failed to create draft.", status_code=500)
    row = created[0]
    _log_history(
        client,
        submission_id=str(row["id"]),
        user=user,
        from_status=None,
        to_status="DRAFT",
        action="DRAFT_CREATED",
    )
    _log_audit(client, user=user, action="student.draft.created", entity_id=str(row["id"]))
    return APIResponse(data=_to_detail(client, row))


@router.get(
    "/plants/{plant_id}",
    response_model=APIResponse[StudentPlantDetail],
    summary="Get details for an owned student plant record",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_student_plant_detail(
    plant_id: str,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[StudentPlantDetail]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    return APIResponse(data=_to_detail(client, row))


@router.patch(
    "/plants/{plant_id}",
    response_model=APIResponse[StudentPlantDetail],
    summary="Edit an owned DRAFT or REJECTED plant submission",
    dependencies=[Depends(rate_limit("auth"))],
)
async def update_student_plant_draft(
    plant_id: str,
    body: UpdateStudentPlantRequest,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[StudentPlantDetail]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    current_status = str(row["status"])
    if current_status not in ("DRAFT", "REJECTED", "REVISION_REQUESTED"):
        raise AppError(
            code="EDIT_NOT_ALLOWED",
            message=f"Records with status '{current_status}' cannot be edited by students.",
            status_code=status.HTTP_409_CONFLICT,
        )

    payload_dict = body.payload.model_dump(mode="json")
    updated_res = (
        client.table("plant_submissions")
        .update(
            {
                "common_name": payload_dict.get("common_name") or "",
                "scientific_name": payload_dict.get("scientific_name") or "",
                "category": payload_dict.get("category") or "OTHER",
                "payload": payload_dict,
            }
        )
        .eq("id", plant_id)
        .eq("submitted_by", user.user_id)
        .execute()
    )
    updated_rows = updated_res.data or []
    if not updated_rows:
        raise NotFoundError("Plant submission not found.")
    _log_history(
        client,
        submission_id=plant_id,
        user=user,
        from_status=current_status,
        to_status=current_status,
        action="RECORD_UPDATED",
    )
    return APIResponse(data=_to_detail(client, updated_rows[0]))


@router.delete(
    "/plants/{plant_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Delete an owned DRAFT submission and its stored images",
    dependencies=[Depends(rate_limit("auth"))],
)
async def delete_student_plant_draft(
    plant_id: str,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    if str(row["status"]) != "DRAFT":
        raise AppError(
            code="DELETE_NOT_ALLOWED",
            message=(
                "Only DRAFT records can be deleted. "
                "Pending, rejected, and approved records are retained."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )

    # Best-effort Storage cleanup before deleting DB row
    img_rows = (
        client.table("submission_images")
        .select("storage_bucket, storage_path")
        .eq("submission_id", plant_id)
        .execute()
        .data
        or []
    )
    for img in img_rows:
        try:
            get_storage_service().delete_object(img["storage_bucket"], img["storage_path"])
        except Exception as exc:
            logger.warning("Orphan storage delete warning: %s", exc)

    client.table("plant_submissions").delete().eq("id", plant_id).eq(
        "submitted_by", user.user_id
    ).execute()
    _log_audit(client, user=user, action="student.draft.deleted", entity_id=plant_id)
    return APIResponse(data={"deleted": True, "id": plant_id})


@router.post(
    "/plants/{plant_id}/submit",
    response_model=APIResponse[StudentPlantDetail],
    summary="Submit an owned DRAFT for faculty verification",
    dependencies=[Depends(rate_limit("auth"))],
)
async def submit_student_plant(
    plant_id: str,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[StudentPlantDetail]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    if str(row["status"]) != "DRAFT":
        raise AppError(
            code="ALREADY_SUBMITTED",
            message=f"Cannot submit a record with status '{row['status']}'.",
            status_code=status.HTTP_409_CONFLICT,
        )

    raw_payload = row.get("payload")
    payload_dict: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    _validate_required_for_submission(payload_dict)

    now_iso = datetime.now(UTC).isoformat()
    updated = (
        client.table("plant_submissions")
        .update({"status": "PENDING_REVIEW", "submitted_at": now_iso})
        .eq("id", plant_id)
        .eq("submitted_by", user.user_id)
        .execute()
        .data
        or []
    )
    updated_row = updated[0]
    code = str(updated_row.get("submission_code") or plant_id[:8])
    _log_history(
        client,
        submission_id=plant_id,
        user=user,
        from_status="DRAFT",
        to_status="PENDING_REVIEW",
        action="SUBMITTED_FOR_REVIEW",
    )
    _log_audit(client, user=user, action="student.plant.submitted", entity_id=plant_id)
    _notify_student(
        client,
        user.user_id,
        "Submission Received",
        f"Your plant submission {code} has been submitted for faculty review.",
        {"submission_id": plant_id, "submission_code": code, "status": "PENDING_REVIEW"},
    )
    return APIResponse(data=_to_detail(client, updated_row))


@router.post(
    "/plants/{plant_id}/resubmit",
    response_model=APIResponse[StudentPlantDetail],
    summary="Resubmit an edited REJECTED plant record for faculty review",
    dependencies=[Depends(rate_limit("auth"))],
)
async def resubmit_student_plant(
    plant_id: str,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[StudentPlantDetail]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    if str(row["status"]) not in ("REJECTED", "REVISION_REQUESTED"):
        raise AppError(
            code="RESUBMIT_NOT_ALLOWED",
            message="Only REJECTED or REVISION_REQUESTED submissions can be resubmitted.",
            status_code=status.HTTP_409_CONFLICT,
        )

    raw_payload = row.get("payload")
    payload_dict: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    _validate_required_for_submission(payload_dict)

    now_iso = datetime.now(UTC).isoformat()
    next_count = int(row.get("resubmission_count") or 0) + 1
    updated = (
        client.table("plant_submissions")
        .update(
            {
                "status": "PENDING_REVIEW",
                "submitted_at": now_iso,
                "resubmission_count": next_count,
            }
        )
        .eq("id", plant_id)
        .eq("submitted_by", user.user_id)
        .execute()
        .data
        or []
    )
    updated_row = updated[0]
    code = str(updated_row.get("submission_code") or plant_id[:8])
    _log_history(
        client,
        submission_id=plant_id,
        user=user,
        from_status="REJECTED",
        to_status="PENDING_REVIEW",
        action="RESUBMITTED_FOR_REVIEW",
        notes=f"Resubmission #{next_count}",
    )
    _log_audit(client, user=user, action="student.plant.resubmitted", entity_id=plant_id)
    _notify_student(
        client,
        user.user_id,
        "Resubmission Received",
        f"Your revised plant submission {code} has been resubmitted for faculty review.",
        {"submission_id": plant_id, "submission_code": code, "status": "PENDING_REVIEW"},
    )
    return APIResponse(data=_to_detail(client, updated_row))


@router.post(
    "/plants/{plant_id}/images",
    response_model=APIResponse[SubmissionImageRecord],
    status_code=status.HTTP_201_CREATED,
    summary="Upload a validated photograph to private Supabase Storage",
    dependencies=[Depends(rate_limit("auth", max_requests_override=30))],
)
async def upload_student_plant_image(
    plant_id: str,
    file: UploadFile = File(...),
    image_type: SubmissionImageType = Form(default="WHOLE_PLANT"),
    caption: str | None = Form(default=None, max_length=300),
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[SubmissionImageRecord]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    if str(row["status"]) not in ("DRAFT", "REJECTED", "REVISION_REQUESTED"):
        raise AppError(
            code="UPLOAD_NOT_ALLOWED",
            message="Photographs can only be added to editable submissions.",
            status_code=status.HTTP_409_CONFLICT,
        )

    declared_mime = (file.content_type or "").lower().strip()
    if declared_mime == "image/jpg":
        declared_mime = "image/jpeg"
    if declared_mime not in ALLOWED_IMAGE_TYPES:
        raise AppError(
            code="INVALID_IMAGE_TYPE",
            message="Only JPEG, PNG, and WebP photographs are supported.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    content = await file.read(MAX_IMAGE_BYTES + 1)
    if not content:
        raise AppError(
            code="EMPTY_IMAGE_FILE",
            message="Uploaded image file is empty.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if len(content) > MAX_IMAGE_BYTES:
        raise AppError(
            code="IMAGE_TOO_LARGE",
            message="Maximum photograph size is 10 MB.",
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )

    actual_mime = detect_real_image_mime(content)
    if actual_mime is None or actual_mime not in ALLOWED_IMAGE_TYPES:
        raise AppError(
            code="INVALID_IMAGE_CONTENT",
            message="File contents do not match a valid JPEG, PNG, or WebP image.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    ext = ALLOWED_IMAGE_TYPES[actual_mime]
    storage_path = f"plants/{user.user_id}/{plant_id}/{uuid.uuid4().hex}.{ext}"
    storage = get_storage_service()
    try:
        storage.upload_bytes(BUCKET_PLANT_DRAFTS, storage_path, content, actual_mime)
    except Exception as exc:
        logger.exception(
            "Supabase Storage upload failed for %s/%s",
            BUCKET_PLANT_DRAFTS,
            storage_path,
        )
        raise AppError(
            code="STORAGE_UPLOAD_FAILED",
            message=(
                f"Supabase Storage upload to '{BUCKET_PLANT_DRAFTS}' failed: {exc}"
            )[:320],
            status_code=status.HTTP_502_BAD_GATEWAY,
        ) from exc

    try:
        inserted = (
            client.table("submission_images")
            .insert(
                {
                    "submission_id": plant_id,
                    "uploaded_by": user.user_id,
                    "storage_bucket": BUCKET_PLANT_DRAFTS,
                    "storage_path": storage_path,
                    "original_filename": (file.filename or f"photo.{ext}")[:255],
                    "mime_type": actual_mime,
                    "file_size_bytes": len(content),
                    "image_type": image_type,
                    "caption": caption.strip() if caption else None,
                }
            )
            .execute()
            .data
            or []
        )
        if not inserted:
            raise RuntimeError("Database did not return inserted image record.")
    except Exception as exc:
        # Clean up orphaned file after DB failure.
        try:
            storage.delete_object(BUCKET_PLANT_DRAFTS, storage_path)
        except Exception:
            logger.error("Failed to remove orphan image %s", storage_path)
        raise AppError(
            code="IMAGE_METADATA_SAVE_FAILED",
            message="Failed to save photograph metadata. Upload was rolled back.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        ) from exc

    img = inserted[0]
    _log_audit(
        client,
        user=user,
        action="student.image.uploaded",
        entity_id=plant_id,
        changes={"image_id": str(img["id"]), "mime_type": actual_mime, "size": len(content)},
    )
    return APIResponse(
        data=SubmissionImageRecord(
            id=str(img["id"]),
            submission_id=str(img["submission_id"]),
            storage_bucket=str(img["storage_bucket"]),
            storage_path=str(img["storage_path"]),
            signed_url=_signed_url_safe(img["storage_bucket"], img["storage_path"]),
            original_filename=img.get("original_filename"),
            mime_type=str(img["mime_type"]),
            file_size_bytes=int(img["file_size_bytes"]),
            image_type=img["image_type"],
            caption=img.get("caption"),
            sort_order=int(img.get("sort_order", 0)),
            created_at=img["created_at"],
        )
    )


@router.delete(
    "/plants/{plant_id}/images/{image_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Delete a photograph from an owned DRAFT or REJECTED record",
    dependencies=[Depends(rate_limit("auth"))],
)
async def delete_student_plant_image(
    plant_id: str,
    image_id: str,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = _load_owned_submission(client, plant_id, user)
    if str(row["status"]) not in ("DRAFT", "REJECTED"):
        raise AppError(
            code="DELETE_NOT_ALLOWED",
            message="Photographs cannot be deleted from pending or approved submissions.",
            status_code=status.HTTP_409_CONFLICT,
        )

    img_rows = (
        client.table("submission_images")
        .select("*")
        .eq("id", image_id)
        .eq("submission_id", plant_id)
        .eq("uploaded_by", user.user_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not img_rows:
        raise NotFoundError("Photograph not found.", code="IMAGE_NOT_FOUND")
    img = img_rows[0]

    try:
        get_storage_service().delete_object(img["storage_bucket"], img["storage_path"])
    except Exception as exc:
        logger.warning("Storage delete warning for %s: %s", img["storage_path"], exc)

    client.table("submission_images").delete().eq("id", image_id).eq(
        "uploaded_by", user.user_id
    ).execute()
    return APIResponse(data={"deleted": True, "id": image_id})


@router.get(
    "/plants/{plant_id}/history",
    response_model=APIResponse[list[SubmissionHistoryItem]],
    summary="Fetch chronological submission status history for owned record",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_student_plant_history(
    plant_id: str,
    user: AuthenticatedUser = Depends(require_roles("STUDENT")),
) -> APIResponse[list[SubmissionHistoryItem]]:
    client = get_supabase_admin()
    _load_owned_submission(client, plant_id, user)
    rows = (
        client.table("plant_submission_history")
        .select("id, submission_id, actor_role, from_status, to_status, action, notes, created_at")
        .eq("submission_id", plant_id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return APIResponse(data=[SubmissionHistoryItem.model_validate(r) for r in rows])
