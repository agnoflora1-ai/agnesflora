from __future__ import annotations

import logging
import re
import secrets
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field

from app.api.v1.routes.student import (
    PlantSubmissionPayload,
    SubmissionHistoryItem,
    SubmissionImageRecord,
    _fetch_images_for_submission,
    _signed_url_safe,
)
from app.core.errors import AppError, NotFoundError
from app.core.geo import find_nearby_location
from app.core.logging import request_id_ctx
from app.core.redis import invalidate_public_catalog_cache, rate_limit
from app.core.responses import APIResponse, PaginatedResponse, build_pagination
from app.core.security import AuthenticatedUser, require_roles
from app.core.storage import BUCKET_PLANT_IMAGES, get_storage_service
from app.core.supabase import get_supabase_admin
from app.models.schemas import ConservationStatus, NotificationItem, PlantCategory

logger = logging.getLogger("agnesflora.teacher")

router = APIRouter(prefix="/teacher", tags=["Teacher Verification"])

ChecklistStatus = Literal["VERIFIED", "NEEDS_CORRECTION", "NOT_APPLICABLE"]
RejectionCategory = Literal[
    "INCORRECT_IDENTIFICATION",
    "INCORRECT_TAXONOMY",
    "DUPLICATE_RECORD",
    "INSUFFICIENT_PHOTOS",
    "INCOMPLETE_INFORMATION",
    "INCORRECT_LOCATION",
    "UNSUPPORTED_CLAIMS",
    "OTHER",
]


class ChecklistItemInput(BaseModel):
    item_key: str = Field(min_length=2, max_length=64)
    status: ChecklistStatus
    comment: str | None = Field(default=None, max_length=500)


class SaveChecklistRequest(BaseModel):
    items: list[ChecklistItemInput] = Field(min_length=1, max_length=20)


class ApproveSubmissionRequest(BaseModel):
    expected_lock_version: int | None = Field(default=None, ge=1)
    verification_notes: str | None = Field(default=None, max_length=2000)


class RejectSubmissionRequest(BaseModel):
    expected_lock_version: int | None = Field(default=None, ge=1)
    rejection_category: RejectionCategory
    written_explanation: str = Field(min_length=5, max_length=2000)


class RequestCorrectionsRequest(BaseModel):
    expected_lock_version: int | None = Field(default=None, ge=1)
    fields_requiring_correction: list[str] = Field(min_length=1, max_length=30)
    field_feedback: dict[str, str] = Field(default_factory=dict)
    overall_explanation: str = Field(min_length=5, max_length=2000)


class CreateTeacherPlantRequest(BaseModel):
    common_name: str = Field(min_length=2, max_length=180)
    scientific_name: str = Field(min_length=2, max_length=220)
    local_name: str | None = Field(default=None, max_length=180)
    category: PlantCategory = "OTHER"
    summary: str | None = Field(default=None, max_length=600)
    description: str | None = Field(default=None, max_length=3000)
    habitat: str | None = Field(default=None, max_length=500)
    native_region: str | None = Field(default=None, max_length=300)
    medicinal_uses: str | None = Field(default=None, max_length=2000)


class UpdateTeacherPlantRequest(BaseModel):
    common_name: str | None = Field(default=None, min_length=2, max_length=180)
    scientific_name: str | None = Field(default=None, min_length=2, max_length=220)
    local_name: str | None = Field(default=None, max_length=180)
    category: PlantCategory | None = None
    summary: str | None = Field(default=None, max_length=600)
    description: str | None = Field(default=None, max_length=3000)
    morphological_notes: str | None = Field(default=None, max_length=3000)
    ecological_notes: str | None = Field(default=None, max_length=2000)
    habitat: str | None = Field(default=None, max_length=500)
    native_region: str | None = Field(default=None, max_length=300)
    medicinal_uses: str | None = Field(default=None, max_length=2000)
    conservation_status: ConservationStatus | None = None
    edit_reason: str | None = Field(default=None, max_length=500)


class DuplicateCandidate(BaseModel):
    id: str
    accession_code: string_type
    common_name: str
    scientific_name: str
    family: str | None = None
    location_name: str | None = None
    status: str
    match_reason: str


string_type = str


def _slugify(text: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    if not base:
        base = "plant"
    return f"{base[:60]}-{secrets.token_hex(3)}"


def _accession_code() -> str:
    return f"SAC-{datetime.now(UTC).year}-{secrets.token_hex(3).upper()}"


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
        logger.warning("Teacher history insert failed: %s", exc)


def _log_audit(
    client: Any,
    *,
    user: AuthenticatedUser,
    action: str,
    entity_type: str,
    entity_id: str,
    changes: dict[str, Any] | None = None,
) -> None:
    try:
        client.table("audit_logs").insert(
            {
                "actor_id": user.user_id,
                "actor_role": user.role,
                "action": action,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "request_id": request_id_ctx.get(),
                "changes": changes or {},
            }
        ).execute()
    except Exception as exc:
        logger.warning("Teacher audit insert failed: %s", exc)


def _notify_user(
    client: Any, recipient_id: str, title: str, body: str, data: dict[str, Any]
) -> None:
    try:
        client.table("notifications").insert(
            {
                "recipient_id": recipient_id,
                "type": "SUBMISSION_STATUS",
                "title": title,
                "body": body,
                "data": data,
            }
        ).execute()
    except Exception as exc:
        logger.warning("Teacher notify failed: %s", exc)


def _load_profiles_map(client: Any, user_ids: set[str]) -> dict[str, dict[str, Any]]:
    if not user_ids:
        return {}
    rows = (
        client.table("profiles")
        .select("id, full_name, department_code, register_number, academic_year")
        .in_("id", list(user_ids))
        .execute()
        .data
        or []
    )
    return {str(r["id"]): r for r in rows}


def _find_duplicate_candidates(client: Any, submission: dict[str, Any]) -> list[dict[str, Any]]:
    raw_payload = submission.get("payload")
    payload: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    sci = (
        str(submission.get("scientific_name") or payload.get("scientific_name") or "")
        .strip()
        .lower()
    )
    com = str(submission.get("common_name") or payload.get("common_name") or "").strip().lower()
    if not sci and not com:
        return []
    existing_plants = (
        client.table("plants")
        .select("id, accession_code, common_name, scientific_name, approval_status")
        .limit(300)
        .execute()
        .data
        or []
    )
    matches: list[dict[str, Any]] = []
    for plant in existing_plants:
        p_sci = str(plant.get("scientific_name") or "").lower()
        p_com = str(plant.get("common_name") or "").lower()
        reasons: list[str] = []
        if sci and sci == p_sci:
            reasons.append("Exact scientific name match")
        elif sci and len(sci) >= 4 and (sci in p_sci or p_sci in sci):
            reasons.append("Similar scientific name")
        if com and com == p_com:
            reasons.append("Exact common name match")
        if reasons:
            matches.append(
                {
                    "id": str(plant["id"]),
                    "accession_code": str(plant.get("accession_code") or ""),
                    "common_name": str(plant.get("common_name") or ""),
                    "scientific_name": str(plant.get("scientific_name") or ""),
                    "family": None,
                    "location_name": None,
                    "status": str(plant.get("approval_status") or "UNKNOWN"),
                    "match_reason": "; ".join(reasons),
                }
            )
    return matches[:8]


def _summary_dict(
    row: dict[str, Any],
    profiles_map: dict[str, dict[str, Any]],
    images_by_sub: dict[str, list[dict[str, Any]]],
) -> dict[str, Any]:
    raw_payload = row.get("payload")
    payload: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    student_id = str(row.get("submitted_by") or "")
    prof = profiles_map.get(student_id, {})
    imgs = images_by_sub.get(str(row["id"]), [])
    thumb = _signed_url_safe(imgs[0]["storage_bucket"], imgs[0]["storage_path"]) if imgs else None
    return {
        "id": str(row["id"]),
        "submission_code": str(row.get("submission_code") or str(row["id"])[:8].upper()),
        "common_name": str(row.get("common_name") or payload.get("common_name") or "Untitled"),
        "scientific_name": str(row.get("scientific_name") or payload.get("scientific_name") or ""),
        "category": row.get("category") or payload.get("category") or "OTHER",
        "status": str(row["status"]),
        "student_id": student_id,
        "student_name": str(prof.get("full_name") or "Student Contributor"),
        "student_department": prof.get("department_code"),
        "thumbnail_url": thumb,
        "lock_version": int(row.get("lock_version") or 1),
        "submitted_at": row.get("submitted_at"),
        "updated_at": row["updated_at"],
    }


def _check_optimistic_lock(row: dict[str, Any], expected: int | None) -> None:
    if expected is not None and int(row.get("lock_version") or 1) != expected:
        raise AppError(
            code="CONCURRENT_MODIFICATION",
            message=(
                "This submission was already updated by another reviewer. "
                "Refresh to view the latest state."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )


def _get_submission_or_404(client: Any, submission_id: str) -> dict[str, Any]:
    rows = (
        client.table("plant_submissions")
        .select("*")
        .eq("id", submission_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError("Submission not found.", code="SUBMISSION_NOT_FOUND")
    return rows[0]


@router.get(
    "/dashboard",
    response_model=APIResponse[dict[str, Any]],
    summary="Real-time Teacher Dashboard metrics and previews",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_teacher_dashboard(
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = list(
        client.table("plant_submissions")
        .select("*")
        .order("updated_at", desc=True)
        .execute()
        .data
        or []
    )
    pending = [r for r in rows if r.get("status") == "PENDING_REVIEW"]
    approved = [r for r in rows if r.get("status") == "APPROVED"]
    rejected = [r for r in rows if r.get("status") == "REJECTED"]
    corrections = [r for r in rows if r.get("status") == "REVISION_REQUESTED"]
    contributors = {str(r.get("submitted_by")) for r in rows if r.get("submitted_by")}

    profiles_map = _load_profiles_map(client, contributors)
    pending_preview_rows = pending[:5]
    p_ids = [str(r["id"]) for r in pending_preview_rows]
    images_by_sub: dict[str, list[dict[str, Any]]] = {}
    if p_ids:
        for img in (
            client.table("submission_images")
            .select("submission_id, storage_bucket, storage_path, sort_order")
            .in_("submission_id", p_ids)
            .order("sort_order")
            .execute()
            .data
            or []
        ):
            images_by_sub.setdefault(str(img["submission_id"]), []).append(img)

    # Top student contributors
    by_student: dict[str, dict[str, Any]] = {}
    cat_counts: dict[str, int] = {}
    for r in rows:
        sid = str(r.get("submitted_by") or "")
        cat = str(r.get("category") or "OTHER")
        cat_counts[cat] = cat_counts.get(cat, 0) + 1
        if sid:
            entry = by_student.setdefault(
                sid,
                {
                    "student_id": sid,
                    "full_name": str(profiles_map.get(sid, {}).get("full_name") or "Student"),
                    "register_number": profiles_map.get(sid, {}).get("register_number"),
                    "department_code": profiles_map.get(sid, {}).get("department_code"),
                    "academic_year": profiles_map.get(sid, {}).get("academic_year"),
                    "total_submissions": 0,
                    "approved_count": 0,
                    "pending_count": 0,
                    "rejected_count": 0,
                    "latest_submission_at": r.get("submitted_at") or r.get("updated_at"),
                },
            )
            entry["total_submissions"] += 1
            if r.get("status") == "APPROVED":
                entry["approved_count"] += 1
            elif r.get("status") == "PENDING_REVIEW":
                entry["pending_count"] += 1
            elif r.get("status") == "REJECTED":
                entry["rejected_count"] += 1

    top_contributors = sorted(
        by_student.values(),
        key=lambda e: (-e["approved_count"], -e["total_submissions"]),
    )[:5]

    activity = (
        client.table("plant_submission_history")
        .select("id, submission_id, actor_role, from_status, to_status, action, notes, created_at")
        .order("created_at", desc=True)
        .limit(8)
        .execute()
        .data
        or []
    )

    return APIResponse(
        data={
            "teacher_name": user.full_name,
            "department_code": user.department_code,
            "total_submissions": len(rows),
            "pending_verification": len(pending),
            "approved_plants": len(approved),
            "rejected_submissions": len(rejected),
            "correction_requests": len(corrections),
            "active_student_contributors": len(contributors),
            "pending_preview": [
                _summary_dict(r, profiles_map, images_by_sub) for r in pending_preview_rows
            ],
            "recent_activity": activity,
            "top_contributors": top_contributors,
            "category_counts": [
                {"category": k, "count": v}
                for k, v in sorted(cat_counts.items(), key=lambda kv: -kv[1])
            ],
        }
    )


@router.get(
    "/submissions",
    response_model=PaginatedResponse[dict[str, Any]],
    summary="List all student submissions with search, filter, sort, and pagination",
    dependencies=[Depends(rate_limit("auth"))],
)
async def list_all_submissions(
    search: str | None = Query(default=None, max_length=120),
    status_filter: str | None = Query(default=None, alias="status"),
    sort: Literal["newest", "oldest", "updated", "alpha"] = Query(default="newest"),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=20, ge=1, le=50),
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> PaginatedResponse[dict[str, Any]]:
    client = get_supabase_admin()
    query = client.table("plant_submissions").select("*")
    if status_filter and status_filter != "ALL":
        query = query.eq("status", status_filter)
    rows = list(query.execute().data or [])
    profiles_map = _load_profiles_map(
        client, {str(r.get("submitted_by")) for r in rows if r.get("submitted_by")}
    )

    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r
            for r in rows
            if q in str(r.get("common_name") or "").lower()
            or q in str(r.get("scientific_name") or "").lower()
            or q in str(r.get("submission_code") or "").lower()
            or q
            in str(
                profiles_map.get(str(r.get("submitted_by")), {}).get("full_name") or ""
            ).lower()
        ]

    if sort == "oldest":
        rows.sort(key=lambda r: str(r.get("submitted_at") or r.get("created_at") or ""))
    elif sort == "updated":
        rows.sort(key=lambda r: str(r.get("updated_at") or ""), reverse=True)
    elif sort == "alpha":
        rows.sort(key=lambda r: str(r.get("common_name") or "").lower())
    else:
        rows.sort(
            key=lambda r: str(r.get("submitted_at") or r.get("created_at") or ""), reverse=True
        )

    total = len(rows)
    offset = (page - 1) * page_size
    page_rows = rows[offset : offset + page_size]
    sub_ids = [str(r["id"]) for r in page_rows]
    images_by_sub: dict[str, list[dict[str, Any]]] = {}
    if sub_ids:
        for img in (
            client.table("submission_images")
            .select("submission_id, storage_bucket, storage_path, sort_order")
            .in_("submission_id", sub_ids)
            .order("sort_order")
            .execute()
            .data
            or []
        ):
            images_by_sub.setdefault(str(img["submission_id"]), []).append(img)

    items = [_summary_dict(r, profiles_map, images_by_sub) for r in page_rows]
    return PaginatedResponse(data=items, pagination=build_pagination(page, page_size, total))


@router.get(
    "/submissions/{plant_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Detailed submission review view with checklist, history, and duplicate detection",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_submission_review_detail(
    plant_id: str,
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = _get_submission_or_404(client, plant_id)
    student_id = str(row.get("submitted_by") or "")
    prof_map = _load_profiles_map(client, {student_id} if student_id else set())
    prof = prof_map.get(student_id, {})

    images: list[SubmissionImageRecord] = _fetch_images_for_submission(client, plant_id)
    checklist_rows = (
        client.table("plant_verification_checklist")
        .select("item_key, status, comment")
        .eq("submission_id", plant_id)
        .execute()
        .data
        or []
    )
    corr_rows = (
        client.table("plant_correction_requests")
        .select("id, fields_requiring_correction, field_feedback, overall_explanation, created_at")
        .eq("submission_id", plant_id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    hist_rows = (
        client.table("plant_submission_history")
        .select("id, submission_id, actor_role, from_status, to_status, action, notes, created_at")
        .eq("submission_id", plant_id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    raw_payload = row.get("payload")
    payload_dict: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}

    return APIResponse(
        data={
            "id": str(row["id"]),
            "submission_code": str(row.get("submission_code") or str(row["id"])[:8].upper()),
            "common_name": str(row.get("common_name") or payload_dict.get("common_name") or ""),
            "scientific_name": str(
                row.get("scientific_name") or payload_dict.get("scientific_name") or ""
            ),
            "category": row.get("category") or payload_dict.get("category") or "OTHER",
            "status": str(row["status"]),
            "student_id": student_id,
            "student_name": str(prof.get("full_name") or "Student"),
            "student_department": prof.get("department_code"),
            "student_register_number": prof.get("register_number"),
            "student_academic_year": prof.get("academic_year"),
            "thumbnail_url": images[0].signed_url if images else None,
            "lock_version": int(row.get("lock_version") or 1),
            "reviewer_notes": row.get("reviewer_notes"),
            "rejection_reason": row.get("rejection_reason"),
            "rejection_category": row.get("rejection_category"),
            "submitted_at": row.get("submitted_at"),
            "updated_at": row["updated_at"],
            "payload": PlantSubmissionPayload.model_validate(payload_dict).model_dump(mode="json"),
            "images": [img.model_dump(mode="json") for img in images],
            "checklist": checklist_rows,
            "correction_requests": corr_rows,
            "history": [
                SubmissionHistoryItem.model_validate(h).model_dump(mode="json") for h in hist_rows
            ],
            "duplicate_candidates": _find_duplicate_candidates(client, row),
        }
    )


@router.post(
    "/submissions/{plant_id}/verify-checklist",
    response_model=APIResponse[dict[str, Any]],
    summary="Save botanical verification checklist items (does NOT auto-approve)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def save_verification_checklist(
    plant_id: str,
    body: SaveChecklistRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    _get_submission_or_404(client, plant_id)

    saved: list[dict[str, Any]] = []
    for item in body.items:
        existing = (
            client.table("plant_verification_checklist")
            .select("id")
            .eq("submission_id", plant_id)
            .eq("item_key", item.item_key)
            .limit(1)
            .execute()
            .data
            or []
        )
        data = {
            "submission_id": plant_id,
            "item_key": item.item_key,
            "status": item.status,
            "comment": item.comment,
            "reviewed_by": user.user_id,
        }
        if existing:
            client.table("plant_verification_checklist").update(data).eq(
                "id", existing[0]["id"]
            ).execute()
        else:
            client.table("plant_verification_checklist").insert(data).execute()
        saved.append({"item_key": item.item_key, "status": item.status, "comment": item.comment})

    _log_audit(
        client,
        user=user,
        action="teacher.checklist.saved",
        entity_type="plant_submission",
        entity_id=plant_id,
        changes={"items_count": len(saved)},
    )
    return APIResponse(data={"submission_id": plant_id, "items": saved})


def _resolve_or_create_taxonomy(
    client: Any,
    payload: dict[str, Any],
    scientific_name: str,
) -> str | None:
    """Find (case-insensitively) or create a normalized plant_taxonomy row."""
    family = re.sub(r"\s+", " ", str(payload.get("family") or "").strip())
    genus = re.sub(r"\s+", " ", str(payload.get("genus") or "").strip())
    species = re.sub(r"\s+", " ", str(payload.get("species") or "").strip())
    clean_sci = re.sub(r"\s+", " ", scientific_name.strip())
    if not (family or genus or species):
        return None
    sci_parts = clean_sci.split()
    eff_genus = (genus if len(genus) >= 2 else (sci_parts[0] if sci_parts else "")).title()
    raw_species = species if len(species) >= 2 else (sci_parts[1] if len(sci_parts) >= 2 else "sp.")
    eff_species = raw_species.lower()
    eff_family = family.title() if len(family) >= 2 else "Unclassified"
    if len(eff_genus) < 2 or len(eff_species) < 2:
        return None
    canonical_sci = (clean_sci[:220] or f"{eff_genus} {eff_species}").strip()
    try:
        # Case-insensitive lookup prevents "Mangifera indica" vs "mangifera indica" duplicates
        existing = (
            client.table("plant_taxonomy")
            .select("id")
            .ilike("scientific_name", canonical_sci)
            .limit(1)
            .execute()
            .data
            or []
        )
        if existing:
            return str(existing[0]["id"])
        # Reuse canonical casing of an existing family if present
        if eff_family != "Unclassified":
            fam_match = (
                client.table("plant_taxonomy")
                .select("family")
                .ilike("family", eff_family)
                .limit(1)
                .execute()
                .data
                or []
            )
            if fam_match and fam_match[0].get("family"):
                eff_family = str(fam_match[0]["family"])
        # Format new scientific name cleanly: Genus species (+ optional trailing author/epithet)
        normalized_sci = (
            f"{sci_parts[0].title()} {sci_parts[1].lower()}"
            + (f" {' '.join(sci_parts[2:])}" if len(sci_parts) > 2 else "")
            if len(sci_parts) >= 2
            else f"{eff_genus} {eff_species}"
        )[:220]
        created = (
            client.table("plant_taxonomy")
            .insert(
                {
                    "family": eff_family[:120],
                    "genus": eff_genus[:120],
                    "species": eff_species[:120],
                    "scientific_name": normalized_sci,
                }
            )
            .execute()
            .data
            or []
        )
        if created:
            return str(created[0]["id"])
    except Exception as exc:
        logger.warning("Could not resolve/create taxonomy for %s: %s", canonical_sci, exc)
    return None


def _resolve_or_create_location(
    client: Any,
    payload: dict[str, Any],
) -> str | None:
    """Find an existing plant_locations row (code, name, or <=15 m GPS) or create a new one."""
    garden_area = re.sub(r"\s+", " ", str(payload.get("garden_area") or "").strip())
    college_block = re.sub(r"\s+", " ", str(payload.get("college_block") or "").strip())
    raw_lat = payload.get("latitude")
    raw_lng = payload.get("longitude")
    lat_val = float(raw_lat) if isinstance(raw_lat, int | float) else None
    lng_val = float(raw_lng) if isinstance(raw_lng, int | float) else None

    if not (garden_area or college_block):
        return None
    zone_name = (garden_area or college_block)[:160]
    if len(zone_name) < 2:
        return None
    code_src = f"{college_block}-{garden_area}" if (college_block and garden_area) else zone_name
    zone_code = re.sub(r"[^A-Z0-9]+", "_", code_src.upper()).strip("_")[:32]
    if len(zone_code) < 2:
        zone_code = "CAMPUS_ZONE"
    try:
        # 1. Exact zone_code match
        existing = (
            client.table("plant_locations")
            .select("id")
            .eq("zone_code", zone_code)
            .limit(1)
            .execute()
            .data
            or []
        )
        if existing:
            return str(existing[0]["id"])

        # 2. Case-insensitive zone_name match
        by_name = (
            client.table("plant_locations")
            .select("id")
            .ilike("zone_name", zone_name)
            .limit(1)
            .execute()
            .data
            or []
        )
        if by_name:
            return str(by_name[0]["id"])

        # 3. Coordinate proximity match (<= 15 m) so slight spelling changes reuse same zone
        if lat_val is not None and lng_val is not None:
            all_locs = (
                client.table("plant_locations")
                .select("id, zone_name, latitude, longitude")
                .execute()
                .data
                or []
            )
            nearby = find_nearby_location(all_locs, lat_val, lng_val)
            if nearby:
                return str(nearby[0]["id"])

        # 4. Otherwise genuinely new zone — create it cleanly
        loc_desc = str(payload.get("location_description") or "").strip() or None
        created = (
            client.table("plant_locations")
            .insert(
                {
                    "zone_code": zone_code,
                    "zone_name": zone_name,
                    "building_or_block": college_block[:160] if college_block else None,
                    "description": loc_desc,
                    "latitude": lat_val,
                    "longitude": lng_val,
                    "is_public": True,
                }
            )
            .execute()
            .data
            or []
        )
        if created:
            return str(created[0]["id"])
    except Exception as exc:
        logger.warning("Could not resolve/create location %s: %s", zone_code, exc)
    return None


def _promote_submission_images_to_public(
    client: Any,
    *,
    submission_id: str,
    public_plant_id: str,
    common_name: str,
) -> tuple[int, int, list[dict[str, str]]]:
    """Copy approved submission photos from private plant-drafts to public plant-images.

    Returns (promoted_count, skipped_count, failed_items).
    """
    try:
        sub_imgs = (
            client.table("submission_images")
            .select("*")
            .eq("submission_id", submission_id)
            .order("sort_order")
            .order("created_at")
            .execute()
            .data
            or []
        )
    except Exception as exc:
        logger.warning("Could not query submission_images for %s: %s", submission_id, exc)
        return 0, 0, [{"submission_id": submission_id, "error": str(exc)}]
    if not sub_imgs:
        return 0, 0, []

    try:
        storage = get_storage_service()
    except Exception as exc:
        logger.warning("Storage unavailable during image promotion: %s", exc)
        return 0, 0, [{"submission_id": submission_id, "error": str(exc)}]

    existing_rows = (
        client.table("plant_images")
        .select("id, is_primary, storage_path")
        .eq("plant_id", public_plant_id)
        .execute()
        .data
        or []
    )
    has_primary = any(bool(r.get("is_primary")) for r in existing_rows)
    existing_paths = {str(r.get("storage_path") or "") for r in existing_rows}
    promoted = 0
    skipped = 0
    failed: list[dict[str, str]] = []

    for idx, img in enumerate(sub_imgs):
        src_bucket = str(img.get("storage_bucket") or "")
        src_path = str(img.get("storage_path") or "")
        if not src_bucket or not src_path:
            continue
        filename = src_path.rsplit("/", 1)[-1]
        dest_path = f"approved/{public_plant_id}/{filename}"
        if dest_path in existing_paths:
            skipped += 1
            continue
        mime = str(img.get("mime_type") or "image/jpeg")
        try:
            content = storage.download_bytes(src_bucket, src_path)
            storage.upload_bytes(BUCKET_PLANT_IMAGES, dest_path, content, mime, upsert=True)
            is_primary = (not has_primary) and (idx == 0 or promoted == 0)
            client.table("plant_images").insert(
                {
                    "plant_id": public_plant_id,
                    "storage_bucket": BUCKET_PLANT_IMAGES,
                    "storage_path": dest_path,
                    "mime_type": mime,
                    "file_size_bytes": int(img.get("file_size_bytes") or len(content)),
                    "alt_text": f"{common_name} photograph"[:280],
                    "caption": img.get("caption"),
                    "is_primary": is_primary,
                    "sort_order": int(img.get("sort_order", idx)),
                    "uploaded_by": img.get("uploaded_by"),
                }
            ).execute()
            if is_primary:
                has_primary = True
            existing_paths.add(dest_path)
            promoted += 1
        except Exception as exc:
            logger.warning("Failed to promote image %s/%s: %s", src_bucket, src_path, exc)
            failed.append(
                {
                    "submission_id": submission_id,
                    "src_path": f"{src_bucket}/{src_path}",
                    "error": str(exc)[:300],
                }
            )
    return promoted, skipped, failed


@router.post(
    "/plants/sync-approved-images",
    response_model=APIResponse[dict[str, Any]],
    summary="Backfill approved submission photos from plant-drafts into public plant-images",
    dependencies=[Depends(rate_limit("auth"))],
)
async def sync_approved_submission_images(
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    approved_rows = (
        client.table("plant_submissions")
        .select("id, plant_id, payload")
        .eq("status", "APPROVED")
        .execute()
        .data
        or []
    )
    total_promoted = 0
    total_skipped = 0
    all_failed: list[dict[str, str]] = []
    checked = 0

    for sub in approved_rows:
        pub_id = sub.get("plant_id")
        if not pub_id:
            continue
        checked += 1
        raw_p = sub.get("payload")
        payload_d: dict[str, Any] = raw_p if isinstance(raw_p, dict) else {}
        common_name = str(payload_d.get("common_name") or "Campus Plant")
        sci_name = str(payload_d.get("scientific_name") or "Unknown species")

        # Also backfill taxonomy_id, location_id, and botanical fields on older approved rows
        try:
            existing_plants = (
                client.table("plants")
                .select(
                    "id, taxonomy_id, location_id, local_name, description, habitat, "
                    "medicinal_uses, conservation_status, is_native"
                )
                .eq("id", str(pub_id))
                .limit(1)
                .execute()
                .data
                or []
            )
            if existing_plants:
                ep = existing_plants[0]
                patch: dict[str, Any] = {}
                if not ep.get("taxonomy_id"):
                    tid = _resolve_or_create_taxonomy(client, payload_d, sci_name)
                    if tid:
                        patch["taxonomy_id"] = tid
                if not ep.get("location_id"):
                    lid = _resolve_or_create_location(client, payload_d)
                    if lid:
                        patch["location_id"] = lid
                for p_col, s_key in (
                    ("local_name", "kannada_name"),
                    ("description", "general_description"),
                    ("habitat", "habitat"),
                    ("medicinal_uses", "medicinal_uses"),
                ):
                    if not ep.get(p_col) and payload_d.get(s_key):
                        patch[p_col] = payload_d.get(s_key)
                if (
                    ep.get("conservation_status") in (None, "UNKNOWN")
                    and payload_d.get("conservation_status")
                    and payload_d.get("conservation_status") != "UNKNOWN"
                ):
                    patch["conservation_status"] = payload_d.get("conservation_status")
                if ep.get("is_native") is None and payload_d.get("origin_type") in (
                    "NATIVE",
                    "EXOTIC",
                ):
                    patch["is_native"] = payload_d.get("origin_type") == "NATIVE"
                if patch:
                    client.table("plants").update(patch).eq("id", str(pub_id)).execute()
        except Exception as exc:
            logger.warning("Metadata backfill warning for plant %s: %s", pub_id, exc)

        promoted, skipped, failed = _promote_submission_images_to_public(
            client,
            submission_id=str(sub["id"]),
            public_plant_id=str(pub_id),
            common_name=common_name,
        )
        total_promoted += promoted
        total_skipped += skipped
        all_failed.extend(failed)

    if total_promoted > 0:
        invalidate_public_catalog_cache()
        _log_audit(
            client,
            user=user,
            action="teacher.images.synced_public",
            entity_type="plant_images",
            entity_id="bulk",
            changes={"promoted": total_promoted, "failed": len(all_failed)},
        )

    return APIResponse(
        data={
            "submissions_checked": checked,
            "promoted": total_promoted,
            "skipped_already_public": total_skipped,
            "failed": all_failed,
        }
    )


@router.post(
    "/submissions/{plant_id}/approve",
    response_model=APIResponse[dict[str, Any]],
    summary="Explicitly approve a PENDING_REVIEW submission with optimistic locking",
    dependencies=[Depends(rate_limit("auth", max_requests_override=40))],
)
async def approve_submission(
    plant_id: str,
    body: ApproveSubmissionRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = _get_submission_or_404(client, plant_id)
    _check_optimistic_lock(row, body.expected_lock_version)

    current_status = str(row["status"])
    if current_status != "PENDING_REVIEW":
        raise AppError(
            code="APPROVAL_NOT_ALLOWED",
            message=f"Only PENDING_REVIEW submissions can be approved (current: {current_status}).",
            status_code=status.HTTP_409_CONFLICT,
        )

    raw_payload = row.get("payload")
    payload: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    now_iso = datetime.now(UTC).isoformat()
    next_lock = int(row.get("lock_version") or 1) + 1
    common_name = str(row.get("common_name") or payload.get("common_name") or "Campus Plant")
    scientific_name = str(
        row.get("scientific_name") or payload.get("scientific_name") or "Unknown species"
    )
    category = row.get("category") or payload.get("category") or "OTHER"

    # Promote to authoritative public plants table (eligible for Phase 2 website!)
    public_plant_id = row.get("plant_id")
    origin_type = payload.get("origin_type")
    is_native = True if origin_type == "NATIVE" else False if origin_type == "EXOTIC" else None
    taxonomy_id = _resolve_or_create_taxonomy(client, payload, scientific_name)
    location_id = _resolve_or_create_location(client, payload)
    plant_fields: dict[str, Any] = {
        "common_name": common_name,
        "scientific_name": scientific_name,
        "local_name": payload.get("kannada_name") or payload.get("other_names"),
        "category": category,
        "conservation_status": payload.get("conservation_status") or "UNKNOWN",
        "description": payload.get("general_description"),
        "morphological_notes": payload.get("leaf_characteristics"),
        "ecological_notes": payload.get("ecological_importance"),
        "medicinal_uses": payload.get("medicinal_uses"),
        "native_region": payload.get("native_region"),
        "habitat": payload.get("habitat"),
        "blooming_season": payload.get("flowering_season"),
        "latitude": payload.get("latitude"),
        "longitude": payload.get("longitude"),
        "is_native": is_native,
        "approval_status": "APPROVED",
        "is_published": True,
        "approved_by": user.user_id,
        "approved_at": now_iso,
    }
    if taxonomy_id:
        plant_fields["taxonomy_id"] = taxonomy_id
    if location_id:
        plant_fields["location_id"] = location_id
    if public_plant_id:
        client.table("plants").update(plant_fields).eq("id", public_plant_id).execute()
    else:
        try:
            from app.services.qr_service import allocate_next_permanent_code

            perm_code = allocate_next_permanent_code(client)
        except Exception as exc:
            logger.warning("Fallback accession code used (RPC unavailable): %s", exc)
            perm_code = None

        plant_fields.update(
            {
                "accession_code": perm_code or _accession_code(),
                "permanent_code": perm_code,
                "slug": _slugify(common_name),
                "created_by": row.get("submitted_by"),
                "department_code": row.get("department_code"),
            }
        )
        created_plants = client.table("plants").insert(plant_fields).execute().data or []
        if created_plants:
            public_plant_id = created_plants[0]["id"]

    promoted_images = 0
    promotion_errors: list[dict[str, str]] = []
    if public_plant_id:
        promoted_images, _skipped, promotion_errors = _promote_submission_images_to_public(
            client,
            submission_id=plant_id,
            public_plant_id=str(public_plant_id),
            common_name=common_name,
        )

    # Update submission status with incremented lock_version
    updated_res = (
        client.table("plant_submissions")
        .update(
            {
                "status": "APPROVED",
                "plant_id": public_plant_id,
                "approved_by": user.user_id,
                "approved_at": now_iso,
                "reviewed_at": now_iso,
                "reviewer_notes": body.verification_notes,
                "lock_version": next_lock,
            }
        )
        .eq("id", plant_id)
        .execute()
        .data
        or []
    )
    updated_row = updated_res[0]

    _log_history(
        client,
        submission_id=plant_id,
        user=user,
        from_status=current_status,
        to_status="APPROVED",
        action="SUBMISSION_APPROVED",
        notes=body.verification_notes,
    )
    _log_audit(
        client,
        user=user,
        action="teacher.submission.approved",
        entity_type="plant_submission",
        entity_id=plant_id,
        changes={"public_plant_id": public_plant_id},
    )
    if row.get("submitted_by"):
        _notify_user(
            client,
            str(row["submitted_by"]),
            "Plant Approved",
            f'"{common_name}" has been verified and approved by {user.full_name}.',
            {"submission_id": plant_id, "status": "APPROVED"},
        )

    invalidate_public_catalog_cache()
    return APIResponse(
        data={
            "id": plant_id,
            "submission_code": str(updated_row.get("submission_code") or ""),
            "common_name": common_name,
            "status": "APPROVED",
            "approved_by_name": user.full_name,
            "approved_at": now_iso,
            "public_plant_id": public_plant_id,
            "promoted_images_count": promoted_images,
            "image_promotion_errors": promotion_errors,
            "lock_version": next_lock,
        }
    )


@router.post(
    "/submissions/{plant_id}/request-corrections",
    response_model=APIResponse[dict[str, Any]],
    summary="Return submission to student with field-specific correction feedback",
    dependencies=[Depends(rate_limit("auth"))],
)
async def request_corrections(
    plant_id: str,
    body: RequestCorrectionsRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = _get_submission_or_404(client, plant_id)
    _check_optimistic_lock(row, body.expected_lock_version)

    current_status = str(row["status"])
    if current_status != "PENDING_REVIEW":
        raise AppError(
            code="CORRECTION_REQUEST_NOT_ALLOWED",
            message="Corrections can only be requested for PENDING_REVIEW submissions.",
            status_code=status.HTTP_409_CONFLICT,
        )

    now_iso = datetime.now(UTC).isoformat()
    next_lock = int(row.get("lock_version") or 1) + 1
    client.table("plant_correction_requests").insert(
        {
            "submission_id": plant_id,
            "requested_by": user.user_id,
            "fields_requiring_correction": body.fields_requiring_correction,
            "field_feedback": body.field_feedback,
            "overall_explanation": body.overall_explanation,
        }
    ).execute()

    client.table("plant_submissions").update(
        {
            "status": "REVISION_REQUESTED",
            "reviewed_at": now_iso,
            "reviewer_notes": body.overall_explanation,
            "lock_version": next_lock,
        }
    ).eq("id", plant_id).execute()

    _log_history(
        client,
        submission_id=plant_id,
        user=user,
        from_status=current_status,
        to_status="REVISION_REQUESTED",
        action="CORRECTIONS_REQUESTED",
        notes=body.overall_explanation,
    )
    _log_audit(
        client,
        user=user,
        action="teacher.submission.corrections_requested",
        entity_type="plant_submission",
        entity_id=plant_id,
        changes={"fields": body.fields_requiring_correction},
    )
    if row.get("submitted_by"):
        _notify_user(
            client,
            str(row["submitted_by"]),
            "Corrections Requested",
            f"Faculty requested updates for {row.get('common_name') or 'your submission'}.",
            {"submission_id": plant_id, "status": "REVISION_REQUESTED"},
        )
    return APIResponse(
        data={
            "id": plant_id,
            "status": "REVISION_REQUESTED",
            "fields_requiring_correction": body.fields_requiring_correction,
            "lock_version": next_lock,
        }
    )


@router.post(
    "/submissions/{plant_id}/reject",
    response_model=APIResponse[dict[str, Any]],
    summary="Reject a submission with categorized reason (never deletes record)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def reject_submission(
    plant_id: str,
    body: RejectSubmissionRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = _get_submission_or_404(client, plant_id)
    _check_optimistic_lock(row, body.expected_lock_version)

    current_status = str(row["status"])
    if current_status != "PENDING_REVIEW":
        raise AppError(
            code="REJECTION_NOT_ALLOWED",
            message="Only PENDING_REVIEW submissions can be rejected.",
            status_code=status.HTTP_409_CONFLICT,
        )

    now_iso = datetime.now(UTC).isoformat()
    next_lock = int(row.get("lock_version") or 1) + 1
    client.table("plant_submissions").update(
        {
            "status": "REJECTED",
            "rejection_category": body.rejection_category,
            "rejection_reason": body.written_explanation,
            "reviewed_at": now_iso,
            "lock_version": next_lock,
        }
    ).eq("id", plant_id).execute()

    _log_history(
        client,
        submission_id=plant_id,
        user=user,
        from_status=current_status,
        to_status="REJECTED",
        action="SUBMISSION_REJECTED",
        notes=f"[{body.rejection_category}] {body.written_explanation}",
    )
    _log_audit(
        client,
        user=user,
        action="teacher.submission.rejected",
        entity_type="plant_submission",
        entity_id=plant_id,
        changes={"category": body.rejection_category},
    )
    if row.get("submitted_by"):
        _notify_user(
            client,
            str(row["submitted_by"]),
            "Submission Rejected",
            f"{row.get('common_name') or 'Your plant'} was rejected: {body.written_explanation}",
            {"submission_id": plant_id, "status": "REJECTED"},
        )
    return APIResponse(
        data={
            "id": plant_id,
            "status": "REJECTED",
            "rejection_category": body.rejection_category,
            "rejection_reason": body.written_explanation,
            "lock_version": next_lock,
        }
    )


@router.get(
    "/plants",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="List approved and managed campus plants",
    dependencies=[Depends(rate_limit("auth"))],
)
async def list_teacher_plants(
    search: str | None = Query(default=None, max_length=120),
    category: PlantCategory | None = Query(default=None),
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    query = client.table("plants").select("*").order("updated_at", desc=True)
    if category:
        query = query.eq("category", category)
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


@router.get(
    "/plants/{plant_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Get plant record and version history",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_teacher_plant_detail(
    plant_id: str,
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = client.table("plants").select("*").eq("id", plant_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Plant not found.", code="PLANT_NOT_FOUND")
    versions = (
        client.table("plant_versions")
        .select("id, version_number, edit_reason, requires_reverification, edited_by, created_at")
        .eq("plant_id", plant_id)
        .order("version_number", desc=True)
        .execute()
        .data
        or []
    )
    return APIResponse(data={**rows[0], "versions": versions})


@router.post(
    "/plants",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
    summary="Directly create a plant record (starts unverified until approved)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def create_teacher_plant(
    body: CreateTeacherPlantRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    row = {
        "accession_code": _accession_code(),
        "slug": _slugify(body.common_name),
        "common_name": body.common_name,
        "scientific_name": body.scientific_name,
        "local_name": body.local_name,
        "category": body.category,
        "summary": body.summary,
        "description": body.description,
        "habitat": body.habitat,
        "native_region": body.native_region,
        "medicinal_uses": body.medicinal_uses,
        "department_code": user.department_code,
        "created_by": user.user_id,
        "approval_status": "PENDING_REVIEW",
        "is_published": False,
    }
    created = client.table("plants").insert(row).execute().data or []
    plant = created[0]
    _log_audit(
        client,
        user=user,
        action="teacher.plant.created",
        entity_type="plant",
        entity_id=str(plant["id"]),
    )
    return APIResponse(data=plant)


@router.patch(
    "/plants/{plant_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Edit plant record with immutable version snapshot & re-verification gate",
    dependencies=[Depends(rate_limit("auth"))],
)
async def update_teacher_plant(
    plant_id: str,
    body: UpdateTeacherPlantRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    existing_rows = (
        client.table("plants").select("*").eq("id", plant_id).limit(1).execute().data or []
    )
    if not existing_rows:
        raise NotFoundError("Plant not found.", code="PLANT_NOT_FOUND")
    previous = existing_rows[0]

    updates = body.model_dump(exclude_none=True, exclude={"edit_reason"})
    if not updates:
        return APIResponse(data=previous)

    significant_change = any(
        field in updates and updates[field] != previous.get(field)
        for field in ("common_name", "scientific_name", "category")
    )
    if significant_change and previous.get("approval_status") == "APPROVED":
        updates["approval_status"] = "PENDING_REVIEW"
        updates["is_published"] = False

    prev_versions = (
        client.table("plant_versions")
        .select("version_number")
        .eq("plant_id", plant_id)
        .order("version_number", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    next_version = int(prev_versions[0]["version_number"]) + 1 if prev_versions else 1
    client.table("plant_versions").insert(
        {
            "plant_id": plant_id,
            "version_number": next_version,
            "previous_data": previous,
            "updated_data": {**previous, **updates},
            "edit_reason": body.edit_reason,
            "requires_reverification": significant_change,
            "edited_by": user.user_id,
        }
    ).execute()

    updated = client.table("plants").update(updates).eq("id", plant_id).execute().data or []
    _log_audit(
        client,
        user=user,
        action="teacher.plant.edited",
        entity_type="plant",
        entity_id=plant_id,
        changes={"version": next_version, "requires_reverification": significant_change},
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=updated[0])


@router.post(
    "/plants/{plant_id}/reverify",
    response_model=APIResponse[dict[str, Any]],
    summary="Flag an approved plant for re-verification (unpublishes until re-approved)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def request_plant_reverification(
    plant_id: str,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = client.table("plants").select("id").eq("id", plant_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Plant not found.", code="PLANT_NOT_FOUND")
    updated = (
        client.table("plants")
        .update({"approval_status": "PENDING_REVIEW", "is_published": False})
        .eq("id", plant_id)
        .execute()
        .data
        or []
    )
    _log_audit(
        client,
        user=user,
        action="teacher.plant.reverify_requested",
        entity_type="plant",
        entity_id=plant_id,
    )
    invalidate_public_catalog_cache()
    return APIResponse(data=updated[0])


@router.get(
    "/students",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="List authorized student contributor summaries (no credentials exposed)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def list_student_contributors(
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    profiles = (
        client.table("profiles")
        .select("id, full_name, register_number, department_code, academic_year")
        .eq("role_code", "STUDENT")
        .order("full_name")
        .execute()
        .data
        or []
    )
    submissions = (
        client.table("plant_submissions")
        .select("submitted_by, status, submitted_at, updated_at")
        .execute()
        .data
        or []
    )
    by_student: dict[str, dict[str, Any]] = {}
    for p in profiles:
        sid = str(p["id"])
        by_student[sid] = {
            "student_id": sid,
            "full_name": str(p["full_name"]),
            "register_number": p.get("register_number"),
            "department_code": p.get("department_code"),
            "academic_year": p.get("academic_year"),
            "total_submissions": 0,
            "approved_count": 0,
            "pending_count": 0,
            "rejected_count": 0,
            "latest_submission_at": None,
        }
    for s in submissions:
        sid = str(s.get("submitted_by") or "")
        entry = by_student.get(sid)
        if not entry:
            continue
        entry["total_submissions"] += 1
        st = s.get("status")
        if st == "APPROVED":
            entry["approved_count"] += 1
        elif st == "PENDING_REVIEW":
            entry["pending_count"] += 1
        elif st == "REJECTED":
            entry["rejected_count"] += 1
        ts = s.get("submitted_at") or s.get("updated_at")
        if ts and (
            not entry["latest_submission_at"]
            or str(ts) > str(entry["latest_submission_at"])
        ):
            entry["latest_submission_at"] = ts
    return APIResponse(data=list(by_student.values()))


@router.get(
    "/students/{student_id}/contributions",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="List submissions for one student contributor",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_student_contributions(
    student_id: str,
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    rows = (
        client.table("plant_submissions")
        .select(
            "id, submission_code, common_name, scientific_name, category, "
            "status, submitted_at, updated_at"
        )
        .eq("submitted_by", student_id)
        .order("updated_at", desc=True)
        .execute()
        .data
        or []
    )
    return APIResponse(data=rows)


@router.get(
    "/activity",
    response_model=APIResponse[list[SubmissionHistoryItem]],
    summary="Chronological verification and edit activity feed",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_teacher_activity(
    limit: int = Query(default=30, ge=1, le=100),
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[list[SubmissionHistoryItem]]:
    rows = (
        get_supabase_admin()
        .table("plant_submission_history")
        .select("id, submission_id, actor_role, from_status, to_status, action, notes, created_at")
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
        .data
        or []
    )
    return APIResponse(data=[SubmissionHistoryItem.model_validate(r) for r in rows])


@router.get(
    "/notifications",
    response_model=APIResponse[list[NotificationItem]],
    summary="Teacher notification inbox",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_teacher_notifications(
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[list[NotificationItem]]:
    rows = (
        get_supabase_admin()
        .table("notifications")
        .select("id, type, title, body, data, is_read, read_at, created_at")
        .eq("recipient_id", user.user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )
    return APIResponse(data=[NotificationItem.model_validate(r) for r in rows])


@router.patch(
    "/notifications/{notification_id}/read",
    response_model=APIResponse[dict[str, Any]],
    summary="Mark a teacher notification as read",
    dependencies=[Depends(rate_limit("auth"))],
)
async def mark_teacher_notification_read(
    notification_id: str,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    now_iso = datetime.now(UTC).isoformat()
    res = (
        get_supabase_admin()
        .table("notifications")
        .update({"is_read": True, "read_at": now_iso})
        .eq("id", notification_id)
        .eq("recipient_id", user.user_id)
        .execute()
        .data
        or []
    )
    if not res:
        raise NotFoundError("Notification not found.", code="NOTIFICATION_NOT_FOUND")
    return APIResponse(data={"id": notification_id, "is_read": True, "read_at": now_iso})
