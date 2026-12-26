from __future__ import annotations

import csv
import io
import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from app.api.v1.routes.plants import get_public_plant_detail
from app.core.config import get_settings
from app.core.errors import AppError, ForbiddenError, NotFoundError
from app.core.logging import request_id_ctx
from app.core.redis import get_cache_service, rate_limit
from app.core.responses import APIResponse, PaginatedResponse, ResponseMeta, build_pagination
from app.core.security import AuthenticatedUser, get_current_user, require_roles
from app.core.storage import BUCKET_QR_ASSETS, BUCKET_QR_EXPORTS, get_storage_service
from app.core.supabase import get_supabase_admin, get_supabase_public
from app.models.schemas import QRResolutionResponse
from app.services.qr_service import (
    A4LayoutConfig,
    ExportFormat,
    LabelOptions,
    LabelPlantData,
    LabelTemplate,
    QRErrorCorrection,
    allocate_next_permanent_code,
    build_bulk_zip,
    build_permanent_url,
    compute_dedupe_key,
    compute_visitor_hash,
    generate_a4_label_sheet_pdf,
    generate_qr_png,
    generate_qr_svg,
    generate_single_label_pdf,
    is_bot_user_agent,
    normalize_brand_title,
)

logger = logging.getLogger("agnesflora.qr")

router = APIRouter(prefix="/qr", tags=["QR Codes"])

_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{3,64}$")


class GenerateQRRequest(BaseModel):
    error_correction: QRErrorCorrection = "H"
    regenerate_asset: bool = False


class DisableQRRequest(BaseModel):
    reason: str = Field(min_length=4, max_length=500)


class BulkGenerateRequest(BaseModel):
    plant_ids: list[str] = Field(default_factory=list, max_length=500)
    category: str | None = None
    location_id: str | None = None
    all_approved: bool = False
    error_correction: QRErrorCorrection = "H"


class BulkExportLayout(BaseModel):
    labels_per_page: Literal[2, 4, 6, 8, 10] | None = 6
    columns: int | None = Field(default=None, ge=1, le=6)
    rows: int | None = Field(default=None, ge=1, le=10)
    label_width_mm: float | None = Field(default=None, ge=30, le=200)
    label_height_mm: float | None = Field(default=None, ge=25, le=280)
    h_spacing_mm: float = Field(default=6.0, ge=0, le=25)
    v_spacing_mm: float = Field(default=6.0, ge=0, le=25)
    margin_mm: float = Field(default=10.0, ge=4, le=25)


class BulkExportRequest(BaseModel):
    plant_ids: list[str] = Field(default_factory=list, max_length=500)
    category: str | None = None
    location_id: str | None = None
    all_approved: bool = False
    export_format: ExportFormat = "PDF_A4"
    template: LabelTemplate = "STANDARD"
    include_photo: bool = False
    include_location: bool = True
    include_description: bool = True
    include_college_branding: bool = True
    error_correction: QRErrorCorrection = "H"
    layout: BulkExportLayout = Field(default_factory=BulkExportLayout)


class RecordScanRequest(BaseModel):
    source: Literal["WEB", "ANDROID_APP", "UNKNOWN"] = "WEB"
    event_type: Literal["QR_SCAN", "PAGE_VIEW"] = "QR_SCAN"
    is_internal: bool = False


def _audit(
    client: Any,
    user: AuthenticatedUser,
    action: str,
    entity_type: str,
    entity_id: str | None,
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
        logger.warning("QR audit write failed: %s", exc)


def _load_plant_or_404(client: Any, plant_id: str) -> dict[str, Any]:
    rows = client.table("plants").select("*").eq("id", plant_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Plant record not found.", code="PLANT_NOT_FOUND")
    return rows[0]


def _assert_plant_qr_access(
    user: AuthenticatedUser,
    plant: dict[str, Any],
    *,
    allow_archived: bool = False,
) -> None:
    status_val = str(plant.get("approval_status") or "")
    if status_val == "ARCHIVED":
        if not (allow_archived and user.role in ("TEACHER", "SUPER_ADMIN")):
            raise AppError(
                code="PLANT_ARCHIVED",
                message="QR generation is disabled for archived plant records.",
                status_code=status.HTTP_409_CONFLICT,
            )
    elif status_val != "APPROVED":
        raise AppError(
            code="PLANT_NOT_APPROVED",
            message="QR codes can only be generated for APPROVED plants.",
            status_code=status.HTTP_409_CONFLICT,
        )

    if user.role == "STUDENT" and str(plant.get("created_by") or "") != user.user_id:
        raise ForbiddenError(
            "Students can only access QR codes for their own approved plants.",
            code="QR_ACCESS_DENIED",
        )


def _ensure_permanent_code(client: Any, plant: dict[str, Any]) -> str:
    existing = plant.get("permanent_code")
    if isinstance(existing, str) and existing.startswith("AGF-"):
        return existing
    new_code = allocate_next_permanent_code(client)
    client.table("plants").update({"permanent_code": new_code}).eq("id", plant["id"]).execute()
    plant["permanent_code"] = new_code
    return new_code


def _load_branding(client: Any) -> tuple[str, str]:
    brand_title = "AgnesFlora"
    institution = "St. Agnes College (Autonomous), Mangaluru"
    try:
        rows = (
            client.table("website_configuration")
            .select("public_title")
            .eq("id", 1)
            .limit(1)
            .execute()
            .data
            or []
        )
        if rows and rows[0].get("public_title"):
            brand_title = normalize_brand_title(str(rows[0]["public_title"]))
    except Exception:
        pass
    return brand_title, institution


def _load_label_plant_data(
    client: Any,
    plant: dict[str, Any],
    *,
    include_photo: bool = False,
) -> LabelPlantData:
    code = str(plant.get("permanent_code") or plant.get("accession_code") or "")
    url = build_permanent_url(code)

    family: str | None = None
    if plant.get("taxonomy_id"):
        try:
            t_rows = (
                client.table("plant_taxonomy")
                .select("family")
                .eq("id", plant["taxonomy_id"])
                .limit(1)
                .execute()
                .data
                or []
            )
            if t_rows:
                family = t_rows[0].get("family")
        except Exception:
            pass

    location_name: str | None = None
    if plant.get("location_id"):
        try:
            l_rows = (
                client.table("plant_locations")
                .select("zone_name, building_or_block")
                .eq("id", plant["location_id"])
                .limit(1)
                .execute()
                .data
                or []
            )
            if l_rows:
                parts = [l_rows[0].get("zone_name"), l_rows[0].get("building_or_block")]
                location_name = " · ".join(str(p) for p in parts if p)
        except Exception:
            pass

    photo_bytes: bytes | None = None
    if include_photo:
        try:
            imgs = (
                client.table("plant_images")
                .select("storage_bucket, storage_path")
                .eq("plant_id", plant["id"])
                .order("is_primary", desc=True)
                .limit(1)
                .execute()
                .data
                or []
            )
            if imgs:
                photo_bytes = get_storage_service().download_bytes(
                    str(imgs[0]["storage_bucket"]),
                    str(imgs[0]["storage_path"]),
                )
        except Exception:
            photo_bytes = None

    return LabelPlantData(
        permanent_code=code,
        permanent_url=url,
        common_name=str(plant.get("common_name") or "Campus Plant"),
        scientific_name=str(plant.get("scientific_name") or ""),
        family=family,
        location_name=location_name,
        description=(plant.get("summary") or plant.get("description") or None),
        photo_bytes=photo_bytes,
    )


def _format_qr_record(qr: dict[str, Any], plant: dict[str, Any]) -> dict[str, Any]:
    code = str(qr.get("code") or plant.get("permanent_code") or plant.get("accession_code") or "")
    return {
        "id": str(qr["id"]),
        "plant_id": str(plant["id"]),
        "code": code,
        "permanent_url": str(qr.get("permanent_url") or build_permanent_url(code)),
        "target_path": str(qr.get("target_path") or f"/plants/{plant.get('slug')}"),
        "label_title": qr.get("label_title") or plant.get("common_name"),
        "status": str(qr.get("status") or ("ACTIVE" if qr.get("is_active", True) else "DISABLED")),
        "is_active": bool(qr.get("is_active", True)),
        "error_correction": str(qr.get("error_correction") or "H"),
        "asset_format": str(qr.get("asset_format") or "PNG"),
        "storage_path": qr.get("storage_path"),
        "disabled_reason": qr.get("disabled_reason"),
        "created_at": qr.get("created_at"),
        "updated_at": qr.get("updated_at"),
        "plant": {
            "id": str(plant["id"]),
            "accession_code": str(plant.get("accession_code") or code),
            "permanent_code": plant.get("permanent_code"),
            "slug": str(plant.get("slug") or ""),
            "common_name": str(plant.get("common_name") or ""),
            "scientific_name": str(plant.get("scientific_name") or ""),
            "category": str(plant.get("category") or "OTHER"),
            "approval_status": str(plant.get("approval_status") or ""),
        },
    }


def _find_or_create_qr_for_plant(
    client: Any,
    plant: dict[str, Any],
    user: AuthenticatedUser,
    *,
    error_correction: QRErrorCorrection = "H",
    regenerate_asset: bool = False,
) -> tuple[dict[str, Any], bool]:
    existing_rows = (
        client.table("qr_codes")
        .select("*")
        .eq("plant_id", plant["id"])
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )

    if existing_rows and not regenerate_asset:
        return existing_rows[0], False

    perm_code = _ensure_permanent_code(client, plant)
    permanent_url = build_permanent_url(perm_code)
    storage_path = f"qr/{perm_code}.png"

    # Best-effort reusable asset upload to private qr-assets bucket
    settings = get_settings()
    uploaded_path: str | None = None
    if settings.is_supabase_admin_configured:
        try:
            png_bytes = generate_qr_png(
                permanent_url, error_correction=error_correction, box_size=12, border=4
            )
            get_storage_service().upload_bytes(
                BUCKET_QR_ASSETS, storage_path, png_bytes, "image/png", upsert=True
            )
            uploaded_path = storage_path
        except Exception as exc:
            logger.warning("QR asset upload skipped for %s: %s", perm_code, exc)

    if existing_rows:
        row = existing_rows[0]
        upd = (
            client.table("qr_codes")
            .update(
                {
                    "permanent_url": permanent_url,
                    "error_correction": error_correction,
                    "storage_bucket": BUCKET_QR_ASSETS if uploaded_path else None,
                    "storage_path": uploaded_path or row.get("storage_path"),
                    "updated_by": user.user_id,
                }
            )
            .eq("id", row["id"])
            .execute()
            .data
            or [row]
        )
        return upd[0], False

    insert_payload = {
        "code": perm_code,
        "plant_id": plant["id"],
        "target_path": f"/plants/{plant.get('slug') or perm_code.lower()}",
        "permanent_url": permanent_url,
        "label_title": plant.get("common_name"),
        "is_active": True,
        "status": "ACTIVE",
        "asset_format": "PNG",
        "storage_bucket": BUCKET_QR_ASSETS if uploaded_path else None,
        "storage_path": uploaded_path,
        "error_correction": error_correction,
        "created_by": user.user_id,
        "updated_by": user.user_id,
    }
    created = client.table("qr_codes").insert(insert_payload).execute().data or []
    if not created:
        raise AppError(
            code="QR_CREATE_FAILED",
            message="Failed to persist QR record.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return created[0], True


def _resolve_selected_plants(
    client: Any,
    *,
    plant_ids: list[str],
    category: str | None,
    location_id: str | None,
    all_approved: bool,
) -> list[dict[str, Any]]:
    max_items = get_settings().qr_bulk_max_items
    query = client.table("plants").select("*").eq("approval_status", "APPROVED").is_(
        "deleted_at", "null"
    )
    if plant_ids and not all_approved:
        query = query.in_("id", plant_ids[:max_items])
    elif category:
        query = query.eq("category", category)
    elif location_id:
        query = query.eq("location_id", location_id)
    rows = list(query.execute().data or [])
    return rows[:max_items]


# =============================================================================
# 1. Per-Plant QR Management Endpoints
# =============================================================================


@router.get(
    "/plants/{plant_id}",
    response_model=APIResponse[dict[str, Any]],
    summary="Fetch permanent QR mapping & metadata for an approved plant",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_plant_qr(
    plant_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    plant = _load_plant_or_404(client, plant_id)
    _assert_plant_qr_access(user, plant, allow_archived=True)

    rows = (
        client.table("qr_codes")
        .select("*")
        .eq("plant_id", plant_id)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        return APIResponse(
            data={
                "exists": False,
                "plant_id": plant_id,
                "permanent_code": plant.get("permanent_code"),
                "plant": {
                    "id": str(plant["id"]),
                    "accession_code": str(plant.get("accession_code") or ""),
                    "permanent_code": plant.get("permanent_code"),
                    "common_name": str(plant.get("common_name") or ""),
                    "scientific_name": str(plant.get("scientific_name") or ""),
                    "category": str(plant.get("category") or "OTHER"),
                    "approval_status": str(plant.get("approval_status") or ""),
                },
            }
        )
    data = _format_qr_record(rows[0], plant)
    data["exists"] = True
    return APIResponse(data=data)


@router.post(
    "/plants/{plant_id}/generate",
    response_model=APIResponse[dict[str, Any]],
    summary="Generate or retrieve the permanent QR record for an approved plant",
    dependencies=[Depends(rate_limit("auth"))],
)
async def generate_plant_qr(
    plant_id: str,
    body: GenerateQRRequest | None = None,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    req = body or GenerateQRRequest()
    client = get_supabase_admin()
    plant = _load_plant_or_404(client, plant_id)
    _assert_plant_qr_access(user, plant)

    qr_row, created = _find_or_create_qr_for_plant(
        client,
        plant,
        user,
        error_correction=req.error_correction,
        regenerate_asset=req.regenerate_asset,
    )
    if created:
        _audit(
            client,
            user,
            "qr.generated",
            "qr_code",
            str(qr_row["id"]),
            {"plant_id": plant_id, "code": qr_row.get("code")},
        )
    data = _format_qr_record(qr_row, plant)
    data["exists"] = True
    data["newly_created"] = created
    return APIResponse(data=data)


@router.get(
    "/plants/{plant_id}/download",
    summary="Download crisp PNG or SVG QR code encoding the permanent public URL",
    dependencies=[Depends(rate_limit("auth"))],
)
async def download_plant_qr(
    plant_id: str,
    asset_format: Literal["png", "svg"] = Query(default="png", alias="format"),
    error_correction: QRErrorCorrection = Query(default="H"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    client = get_supabase_admin()
    plant = _load_plant_or_404(client, plant_id)
    _assert_plant_qr_access(user, plant, allow_archived=True)

    qr_row, _ = _find_or_create_qr_for_plant(
        client, plant, user, error_correction=error_correction
    )
    code = str(qr_row["code"])
    url = str(qr_row.get("permanent_url") or build_permanent_url(code))

    if asset_format == "svg":
        content = generate_qr_svg(url, error_correction=error_correction, border=4)
        media_type = "image/svg+xml"
        filename = f"{code}.svg"
    else:
        content = generate_qr_png(url, error_correction=error_correction, box_size=14, border=4)
        media_type = "image/png"
        filename = f"{code}.png"

    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get(
    "/plants/{plant_id}/label",
    summary="Generate an individual print-ready botanical QR label PDF",
    dependencies=[Depends(rate_limit("auth"))],
)
async def download_plant_label_pdf(
    plant_id: str,
    template: LabelTemplate = Query(default="STANDARD"),
    include_photo: bool = Query(default=True),
    include_location: bool = Query(default=True),
    include_description: bool = Query(default=True),
    include_college_branding: bool = Query(default=True),
    width_mm: float = Query(default=100.0, ge=50.0, le=210.0),
    height_mm: float = Query(default=65.0, ge=35.0, le=297.0),
    error_correction: QRErrorCorrection = Query(default="H"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    client = get_supabase_admin()
    plant = _load_plant_or_404(client, plant_id)
    _assert_plant_qr_access(user, plant, allow_archived=True)

    qr_row, _ = _find_or_create_qr_for_plant(
        client, plant, user, error_correction=error_correction
    )
    plant["permanent_code"] = qr_row["code"]
    brand_title, institution = _load_branding(client)
    label_data = _load_label_plant_data(client, plant, include_photo=include_photo)
    opts = LabelOptions(
        template=template,
        include_photo=include_photo,
        include_location=include_location,
        include_description=include_description,
        include_college_branding=include_college_branding,
        brand_title=brand_title,
        institution_name=institution,
        error_correction=error_correction,
    )
    pdf_bytes = generate_single_label_pdf(label_data, opts, width_mm=width_mm, height_mm=height_mm)
    filename = f"{label_data.permanent_code}_{template.lower()}_label.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post(
    "/plants/{plant_id}/disable",
    response_model=APIResponse[dict[str, Any]],
    summary="Disable an incorrect or compromised QR mapping (SUPER_ADMIN only)",
)
async def disable_plant_qr(
    plant_id: str,
    body: DisableQRRequest,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    plant = _load_plant_or_404(client, plant_id)
    rows = (
        client.table("qr_codes")
        .select("*")
        .eq("plant_id", plant_id)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError("QR mapping not found for this plant.", code="QR_NOT_FOUND")
    qr = rows[0]
    updated = (
        client.table("qr_codes")
        .update(
            {
                "is_active": False,
                "status": "DISABLED",
                "disabled_reason": body.reason.strip(),
                "updated_by": admin.user_id,
            }
        )
        .eq("id", qr["id"])
        .execute()
        .data
        or [qr]
    )
    get_cache_service().delete("qr:resolve", str(qr["code"]))
    _audit(
        client,
        admin,
        "qr.disabled",
        "qr_code",
        str(qr["id"]),
        {"code": qr.get("code"), "reason": body.reason.strip()},
    )
    return APIResponse(data=_format_qr_record(updated[0], plant))


@router.post(
    "/plants/{plant_id}/restore",
    response_model=APIResponse[dict[str, Any]],
    summary="Restore a disabled QR mapping preserving its permanent ID (SUPER_ADMIN only)",
)
async def restore_plant_qr(
    plant_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    plant = _load_plant_or_404(client, plant_id)
    rows = (
        client.table("qr_codes")
        .select("*")
        .eq("plant_id", plant_id)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError("QR mapping not found for this plant.", code="QR_NOT_FOUND")
    qr = rows[0]
    updated = (
        client.table("qr_codes")
        .update(
            {
                "is_active": True,
                "status": "ACTIVE",
                "disabled_reason": None,
                "updated_by": admin.user_id,
            }
        )
        .eq("id", qr["id"])
        .execute()
        .data
        or [qr]
    )
    get_cache_service().delete("qr:resolve", str(qr["code"]))
    _audit(client, admin, "qr.restored", "qr_code", str(qr["id"]), {"code": qr.get("code")})
    return APIResponse(data=_format_qr_record(updated[0], plant))


# =============================================================================
# 2. Bulk QR Generation & A4 / ZIP Exports (TEACHER & SUPER_ADMIN)
# =============================================================================


@router.post(
    "/bulk/generate",
    response_model=APIResponse[dict[str, Any]],
    summary="Generate or retrieve permanent QR codes in bulk for approved plants",
    dependencies=[Depends(rate_limit("auth"))],
)
async def bulk_generate_qr(
    body: BulkGenerateRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    plants = _resolve_selected_plants(
        client,
        plant_ids=body.plant_ids,
        category=body.category,
        location_id=body.location_id,
        all_approved=body.all_approved,
    )
    succeeded: list[dict[str, Any]] = []
    failed: list[dict[str, str]] = []
    for plant in plants:
        try:
            qr_row, created = _find_or_create_qr_for_plant(
                client, plant, user, error_correction=body.error_correction
            )
            item = _format_qr_record(qr_row, plant)
            item["newly_created"] = created
            succeeded.append(item)
        except Exception as exc:
            failed.append({"plant_id": str(plant.get("id")), "error": str(exc)})

    _audit(
        client,
        user,
        "qr.bulk_generated",
        "qr_code",
        None,
        {"total": len(plants), "succeeded": len(succeeded), "failed": len(failed)},
    )
    return APIResponse(
        data={
            "total_selected": len(plants),
            "succeeded_count": len(succeeded),
            "failed_count": len(failed),
            "items": succeeded,
            "failed_items": failed,
        }
    )


@router.post(
    "/bulk/export",
    summary="Generate bulk QR export (A4 multi-label PDF or ZIP of PNG/SVG/PDF)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def bulk_export_qr(
    body: BulkExportRequest,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> Response:
    client = get_supabase_admin()
    plants = _resolve_selected_plants(
        client,
        plant_ids=body.plant_ids,
        category=body.category,
        location_id=body.location_id,
        all_approved=body.all_approved,
    )
    if not plants:
        raise AppError(
            code="NO_PLANTS_SELECTED",
            message="Select at least one approved plant to export.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    brand_title, institution = _load_branding(client)
    opts = LabelOptions(
        template=body.template,
        include_photo=body.include_photo,
        include_location=body.include_location,
        include_description=body.include_description,
        include_college_branding=body.include_college_branding,
        brand_title=brand_title,
        institution_name=institution,
        error_correction=body.error_correction,
    )

    label_items: list[LabelPlantData] = []
    failed_items: list[dict[str, str]] = []
    for plant in plants:
        try:
            qr_row, _ = _find_or_create_qr_for_plant(
                client, plant, user, error_correction=body.error_correction
            )
            plant["permanent_code"] = qr_row["code"]
            label_items.append(
                _load_label_plant_data(client, plant, include_photo=body.include_photo)
            )
        except Exception as exc:
            failed_items.append({"plant_id": str(plant.get("id")), "error": str(exc)})

    if body.export_format == "PDF_A4":
        layout = A4LayoutConfig(
            labels_per_page=body.layout.labels_per_page,
            columns=body.layout.columns,
            rows=body.layout.rows,
            label_width_mm=body.layout.label_width_mm,
            label_height_mm=body.layout.label_height_mm,
            h_spacing_mm=body.layout.h_spacing_mm,
            v_spacing_mm=body.layout.v_spacing_mm,
            margin_mm=body.layout.margin_mm,
        )
        content = generate_a4_label_sheet_pdf(label_items, opts, layout)
        media_type = "application/pdf"
        filename = "agnesflora_labels_a4.pdf"
    else:
        zip_fmt: Literal["PNG", "SVG", "PDF_INDIVIDUAL"] = (
            "SVG"
            if body.export_format == "SVG"
            else "PDF_INDIVIDUAL"
            if body.export_format == "PDF_INDIVIDUAL"
            else "PNG"
        )
        content, zip_failed = build_bulk_zip(label_items, opts, asset_format=zip_fmt)
        failed_items.extend(zip_failed)
        media_type = "application/zip"
        filename = f"agnesflora_qr_export_{zip_fmt.lower()}.zip"

    # Best-effort record in qr_exports + private storage upload
    export_id = ""
    try:
        ttl_hours = get_settings().qr_export_ttl_hours
        expires_at = (datetime.now(UTC) + timedelta(hours=ttl_hours)).isoformat()
        exp_status = "PARTIAL" if failed_items else "COMPLETED"
        storage_path = f"{user.user_id}/{int(datetime.now(UTC).timestamp())}_{filename}"
        uploaded_path: str | None = None
        if get_settings().is_supabase_admin_configured:
            try:
                get_storage_service().upload_bytes(
                    BUCKET_QR_EXPORTS, storage_path, content, media_type, upsert=True
                )
                uploaded_path = storage_path
            except Exception:
                uploaded_path = None
        ins = (
            client.table("qr_exports")
            .insert(
                {
                    "requested_by": user.user_id,
                    "plant_ids": [str(p["id"]) for p in plants],
                    "plant_count": len(plants),
                    "export_format": body.export_format,
                    "template": body.template,
                    "layout_config": body.layout.model_dump(),
                    "status": exp_status,
                    "succeeded_count": len(label_items),
                    "failed_items": failed_items,
                    "storage_bucket": BUCKET_QR_EXPORTS if uploaded_path else None,
                    "storage_path": uploaded_path,
                    "file_size_bytes": len(content),
                    "expires_at": expires_at,
                }
            )
            .execute()
            .data
            or []
        )
        if ins:
            export_id = str(ins[0]["id"])
    except Exception as exc:
        logger.warning("Could not record qr_exports row: %s", exc)

    _audit(
        client,
        user,
        "qr.bulk_exported",
        "qr_export",
        export_id or None,
        {
            "format": body.export_format,
            "count": len(label_items),
            "failed": len(failed_items),
        },
    )
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    if export_id:
        headers["X-AgnesFlora-Export-Id"] = export_id
    return Response(content=content, media_type=media_type, headers=headers)


@router.post(
    "/bulk/export-async",
    response_model=APIResponse[dict[str, Any]],
    status_code=status.HTTP_202_ACCEPTED,
    summary="Queue a chunked background bulk QR export (supports up to 500 plants)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def queue_bulk_export_qr(
    body: BulkExportRequest,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    from app.services.qr_export_worker import MAX_ASYNC_EXPORT_ITEMS, process_qr_export_job

    client = get_supabase_admin()
    query = client.table("plants").select("id").eq("approval_status", "APPROVED").is_(
        "deleted_at", "null"
    )
    if body.plant_ids and not body.all_approved:
        query = query.in_("id", body.plant_ids[:MAX_ASYNC_EXPORT_ITEMS])
    elif body.category:
        query = query.eq("category", body.category)
    elif body.location_id:
        query = query.eq("location_id", body.location_id)
    rows = list(query.execute().data or [])[:MAX_ASYNC_EXPORT_ITEMS]
    plant_ids = [str(r["id"]) for r in rows]

    if not plant_ids:
        raise AppError(
            code="NO_PLANTS_SELECTED",
            message="No approved plants match the selected bulk export filter.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    ttl_hours = get_settings().qr_export_ttl_hours
    expires_at = (datetime.now(UTC) + timedelta(hours=ttl_hours)).isoformat()
    layout_cfg = {
        **body.layout.model_dump(),
        "include_photo": body.include_photo,
        "include_location": body.include_location,
        "include_description": body.include_description,
        "include_college_branding": body.include_college_branding,
        "error_correction": body.error_correction,
    }
    created = (
        client.table("qr_exports")
        .insert(
            {
                "requested_by": user.user_id,
                "plant_ids": plant_ids,
                "plant_count": len(plant_ids),
                "export_format": body.export_format,
                "template": body.template,
                "layout_config": layout_cfg,
                "status": "PENDING",
                "succeeded_count": 0,
                "failed_items": [],
                "expires_at": expires_at,
            }
        )
        .execute()
        .data
        or []
    )
    if not created:
        raise AppError(
            code="EXPORT_QUEUE_FAILED",
            message="Could not persist bulk export job.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    export_id = str(created[0]["id"])
    background_tasks.add_task(process_qr_export_job, export_id, client=client)
    _audit(
        client,
        user,
        "qr.bulk_export_queued",
        "qr_export",
        export_id,
        {"count": len(plant_ids), "format": body.export_format, "template": body.template},
    )
    return APIResponse(
        data={
            "id": export_id,
            "status": "PENDING",
            "plant_count": len(plant_ids),
            "export_format": body.export_format,
            "template": body.template,
            "status_url": f"/api/v1/qr/bulk/{export_id}/status",
            "expires_at": expires_at,
        }
    )


@router.get(
    "/bulk/{export_id}/status",
    response_model=APIResponse[dict[str, Any]],
    summary="Check status, expiration, and download URL of a bulk QR export",
)
async def get_bulk_export_status(
    export_id: str,
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    rows = client.table("qr_exports").select("*").eq("id", export_id).limit(1).execute().data or []
    if not rows:
        raise NotFoundError("Export record not found.", code="EXPORT_NOT_FOUND")
    exp = rows[0]
    if user.role != "SUPER_ADMIN" and str(exp.get("requested_by") or "") != user.user_id:
        raise ForbiddenError("You do not have access to this export.", code="EXPORT_ACCESS_DENIED")

    exp_status = str(exp.get("status") or "PENDING")
    expires_raw = exp.get("expires_at")
    is_expired = False
    if isinstance(expires_raw, str):
        try:
            exp_dt = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
            if exp_dt < datetime.now(UTC):
                is_expired = True
                exp_status = "EXPIRED"
        except ValueError:
            pass

    download_url: str | None = None
    if not is_expired and exp.get("storage_path") and get_settings().is_supabase_admin_configured:
        try:
            download_url = get_storage_service().create_signed_download_url(
                str(exp.get("storage_bucket") or BUCKET_QR_EXPORTS),
                str(exp["storage_path"]),
                expires_in_seconds=900,
            )
        except Exception:
            download_url = None

    return APIResponse(
        data={
            "id": str(exp["id"]),
            "status": exp_status,
            "export_format": str(exp.get("export_format") or ""),
            "template": str(exp.get("template") or "STANDARD"),
            "plant_count": int(exp.get("plant_count") or 0),
            "succeeded_count": int(exp.get("succeeded_count") or 0),
            "failed_items": exp.get("failed_items") or [],
            "file_size_bytes": exp.get("file_size_bytes"),
            "expires_at": expires_raw,
            "is_expired": is_expired,
            "download_url": download_url,
            "created_at": exp.get("created_at"),
        }
    )


# =============================================================================
# 3. Privacy-Safe QR Scan Analytics
# =============================================================================


def _parse_iso_dt(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    if isinstance(value, str) and value:
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
        except ValueError:
            return None
    return None


@router.get(
    "/analytics/overview",
    response_model=APIResponse[dict[str, Any]],
    summary="Real QR scan analytics overview (privacy-safe, bot/internal filtered)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_qr_analytics_overview(
    days: int = Query(default=30, ge=1, le=365),
    category: str | None = Query(default=None),
    plant_id: str | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    plants_query = client.table("plants").select(
        "id, permanent_code, accession_code, common_name, scientific_name, category, "
        "location_id, created_by, approval_status"
    )
    if user.role == "STUDENT":
        plants_query = plants_query.eq("created_by", user.user_id).eq("approval_status", "APPROVED")
    elif category:
        plants_query = plants_query.eq("category", category)
    plants = list(plants_query.execute().data or [])
    if plant_id:
        plants = [p for p in plants if str(p["id"]) == plant_id]

    plant_map = {str(p["id"]): p for p in plants}
    allowed_ids = set(plant_map.keys())

    raw_events = list(client.table("qr_scan_events").select("*").execute().data or [])
    now = datetime.now(UTC)
    cutoff = now - timedelta(days=days)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = now - timedelta(days=7)
    month_start = now - timedelta(days=30)

    filtered_scans: list[dict[str, Any]] = []
    page_views = 0
    unique_keys: set[str] = set()
    by_plant: dict[str, int] = {pid: 0 for pid in allowed_ids}
    by_category: dict[str, int] = {}
    daily_counts: dict[str, int] = {}

    scans_today = 0
    scans_week = 0
    scans_month = 0

    for ev in raw_events:
        pid = str(ev.get("plant_id") or "")
        if pid not in allowed_ids:
            continue
        if ev.get("is_bot") or ev.get("is_internal"):
            continue
        ev_type = str(ev.get("event_type") or "QR_SCAN")
        dt = _parse_iso_dt(ev.get("scanned_at"))
        if dt is None or dt < cutoff:
            continue
        if ev_type == "PAGE_VIEW":
            page_views += 1
            continue

        filtered_scans.append(ev)
        if ev.get("dedupe_key"):
            unique_keys.add(str(ev["dedupe_key"]))
        elif ev.get("visitor_hash"):
            unique_keys.add(f"{ev['visitor_hash']}:{dt.date().isoformat()}")

        by_plant[pid] = by_plant.get(pid, 0) + 1
        cat = str(plant_map[pid].get("category") or "OTHER")
        by_category[cat] = by_category.get(cat, 0) + 1
        day_key = dt.date().isoformat()
        daily_counts[day_key] = daily_counts.get(day_key, 0) + 1

        if dt >= today_start:
            scans_today += 1
        if dt >= week_start:
            scans_week += 1
        if dt >= month_start:
            scans_month += 1

    ranked = sorted(by_plant.items(), key=lambda kv: -kv[1])
    most_scanned = [
        {
            "plant_id": pid,
            "code": str(
                plant_map[pid].get("permanent_code") or plant_map[pid].get("accession_code") or ""
            ),
            "common_name": str(plant_map[pid].get("common_name") or ""),
            "scans": count,
        }
        for pid, count in ranked[:8]
    ]
    least_scanned = [
        {
            "plant_id": pid,
            "code": str(
                plant_map[pid].get("permanent_code") or plant_map[pid].get("accession_code") or ""
            ),
            "common_name": str(plant_map[pid].get("common_name") or ""),
            "scans": count,
        }
        for pid, count in sorted(by_plant.items(), key=lambda kv: kv[1])[:5]
    ]

    return APIResponse(
        data={
            "window_days": days,
            "total_scans": len(filtered_scans),
            "scans_today": scans_today,
            "scans_this_week": scans_week,
            "scans_this_month": scans_month,
            "page_views": page_views,
            "approximate_unique_visits": len(unique_keys),
            "most_scanned_plants": most_scanned,
            "least_scanned_plants": least_scanned,
            "scans_by_category": [
                {"label": k, "count": v}
                for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])
            ],
            "daily_series": [
                {"date": k, "count": v} for k, v in sorted(daily_counts.items())
            ],
            "privacy_note": (
                "No visitor names, emails, phone numbers, raw IP addresses, or GPS coordinates "
                "are stored. Bots and internal preview requests are excluded."
            ),
        }
    )


@router.get(
    "/analytics/plants",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Per-plant QR scan totals",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_qr_analytics_plants(
    days: int = Query(default=30, ge=1, le=365),
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[list[dict[str, Any]]]:
    overview = await get_qr_analytics_overview(days=days, category=None, plant_id=None, user=user)
    return APIResponse(data=overview.data["most_scanned_plants"])


@router.get(
    "/analytics/history",
    response_model=PaginatedResponse[dict[str, Any]],
    summary="Paginated privacy-safe QR scan event history",
    dependencies=[Depends(rate_limit("auth"))],
)
async def get_qr_analytics_history(
    plant_id: str | None = Query(default=None),
    event_type: Literal["QR_SCAN", "PAGE_VIEW", "ALL"] = Query(default="ALL"),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=25, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> PaginatedResponse[dict[str, Any]]:
    client = get_supabase_admin()
    plants_query = client.table("plants").select("id, permanent_code, accession_code, common_name")
    if user.role == "STUDENT":
        plants_query = plants_query.eq("created_by", user.user_id)
    plant_map = {str(p["id"]): p for p in (plants_query.execute().data or [])}

    rows = list(
        client.table("qr_scan_events")
        .select("id, plant_id, scanned_at, source, event_type, is_bot, is_internal")
        .order("scanned_at", desc=True)
        .execute()
        .data
        or []
    )
    items: list[dict[str, Any]] = []
    for r in rows:
        pid = str(r.get("plant_id") or "")
        if pid not in plant_map:
            continue
        if plant_id and pid != plant_id:
            continue
        if r.get("is_bot") or r.get("is_internal"):
            continue
        ev_type = str(r.get("event_type") or "QR_SCAN")
        if event_type != "ALL" and ev_type != event_type:
            continue
        p = plant_map[pid]
        items.append(
            {
                "id": str(r["id"]),
                "plant_id": pid,
                "plant_code": str(p.get("permanent_code") or p.get("accession_code") or ""),
                "common_name": str(p.get("common_name") or ""),
                "event_type": ev_type,
                "source": str(r.get("source") or "WEB"),
                "scanned_at": r.get("scanned_at"),
            }
        )

    total = len(items)
    start = (page - 1) * page_size
    return PaginatedResponse(
        data=items[start : start + page_size],
        pagination=build_pagination(page, page_size, total),
    )


@router.get(
    "/analytics/history/export.csv",
    summary="Export privacy-safe QR scan history as CSV (TEACHER/SUPER_ADMIN)",
)
async def export_qr_analytics_csv(
    user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> StreamingResponse:
    res = await get_qr_analytics_history(
        plant_id=None, event_type="ALL", page=1, page_size=100, user=user
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Event ID", "Plant Code", "Common Name", "Event Type", "Source", "Timestamp"])
    for item in res.data:
        writer.writerow(
            [
                item["id"],
                item["plant_code"],
                item["common_name"],
                item["event_type"],
                item["source"],
                item["scanned_at"],
            ]
        )
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="agnesflora_qr_scans.csv"'},
    )


# =============================================================================
# 4. Public Permanent QR Resolution & Deduplicated Scan Tracking (No Login)
# =============================================================================


def _lookup_public_qr_mapping(code: str) -> dict[str, Any]:
    public_client = get_supabase_public()
    qr_rows = (
        public_client.table("qr_codes")
        .select("id, code, plant_id, target_path, label_title, is_active, status")
        .eq("code", code)
        .limit(1)
        .execute()
        .data
        or []
    )
    if qr_rows:
        qr = qr_rows[0]
        if not qr.get("is_active", True) or str(qr.get("status") or "ACTIVE") == "DISABLED":
            return {"mapping_status": "DISABLED", "qr": qr, "plant": None}
        plant_rows = (
            public_client.table("plants")
            .select("id, permanent_code, accession_code, slug, common_name, scientific_name, "
                    "approval_status, is_published, deleted_at")
            .eq("id", qr["plant_id"])
            .limit(1)
            .execute()
            .data
            or []
        )
        if not plant_rows:
            return {"mapping_status": "NOT_FOUND", "qr": qr, "plant": None}
        p = plant_rows[0]
        if p.get("approval_status") == "ARCHIVED" or p.get("deleted_at"):
            return {"mapping_status": "ARCHIVED", "qr": qr, "plant": p}
        if p.get("approval_status") != "APPROVED" or not p.get("is_published", False):
            return {"mapping_status": "UNPUBLISHED", "qr": qr, "plant": None}
        return {"mapping_status": "ACTIVE", "qr": qr, "plant": p}

    # Direct permanent_code or accession_code lookup fallback
    plant_rows = (
        public_client.table("plants")
        .select("id, permanent_code, accession_code, slug, common_name, scientific_name, "
                "approval_status, is_published, deleted_at")
        .or_(f"permanent_code.eq.{code},accession_code.eq.{code}")
        .limit(1)
        .execute()
        .data
        or []
    )
    if not plant_rows:
        return {"mapping_status": "NOT_FOUND", "qr": None, "plant": None}
    p = plant_rows[0]
    if p.get("approval_status") == "ARCHIVED" or p.get("deleted_at"):
        return {"mapping_status": "ARCHIVED", "qr": None, "plant": p}
    if p.get("approval_status") != "APPROVED" or not p.get("is_published", False):
        return {"mapping_status": "UNPUBLISHED", "qr": None, "plant": None}
    return {"mapping_status": "ACTIVE", "qr": None, "plant": p}


@router.get(
    "/public/{plant_code}",
    response_model=APIResponse[dict[str, Any]],
    summary="Public permanent QR resolver supporting ACTIVE, ARCHIVED, DISABLED states",
    dependencies=[Depends(rate_limit("qr"))],
)
async def resolve_public_qr(plant_code: str) -> APIResponse[dict[str, Any]]:
    clean = plant_code.strip()
    if not _CODE_RE.match(clean):
        raise NotFoundError("Invalid plant QR code format.", code="QR_INVALID_CODE")

    resolved = _lookup_public_qr_mapping(clean)
    m_status = resolved["mapping_status"]
    p = resolved["plant"]
    qr = resolved["qr"]

    if m_status == "NOT_FOUND":
        raise NotFoundError(
            f"Plant plaque '{clean}' was not found.", code="QR_NOT_FOUND"
        )
    if m_status == "UNPUBLISHED":
        raise NotFoundError(
            "This plant record is not currently published.", code="QR_UNPUBLISHED"
        )
    if m_status == "DISABLED":
        return APIResponse(
            data={
                "status": "DISABLED",
                "code": clean,
                "message": (
                    "This QR plaque mapping has been temporarily disabled by administrators."
                ),
                "plant": None,
            }
        )
    if m_status == "ARCHIVED" and p:
        return APIResponse(
            data={
                "status": "ARCHIVED",
                "code": str(p.get("permanent_code") or clean),
                "message": (
                    "This plant specimen has been archived. Its permanent identifier is preserved "
                    "for historical botanical records."
                ),
                "plant": {
                    "common_name": str(p.get("common_name") or ""),
                    "scientific_name": str(p.get("scientific_name") or ""),
                    "permanent_code": str(p.get("permanent_code") or clean),
                },
            }
        )

    detail_res = await get_public_plant_detail(str(p["slug"]))
    return APIResponse(
        data={
            "status": "ACTIVE",
            "code": str((qr or {}).get("code") or p.get("permanent_code") or clean),
            "permanent_url": build_permanent_url(
                str((qr or {}).get("code") or p.get("permanent_code") or clean)
            ),
            "target_path": f"/plants/{p['slug']}",
            "label_title": (qr or {}).get("label_title") or p.get("common_name"),
            "plant": detail_res.data.model_dump(mode="json"),
        }
    )


@router.post(
    "/public/{plant_code}/scan",
    response_model=APIResponse[dict[str, Any]],
    summary="Record privacy-safe deduplicated QR scan or page view event",
    dependencies=[Depends(rate_limit("qr"))],
)
async def record_public_qr_scan(
    plant_code: str,
    request: Request,
    body: RecordScanRequest | None = None,
) -> APIResponse[dict[str, Any]]:
    req = body or RecordScanRequest()
    settings = get_settings()
    clean = plant_code.strip()
    if not _CODE_RE.match(clean):
        raise NotFoundError("Invalid plant QR code format.", code="QR_INVALID_CODE")

    user_agent = (request.headers.get("user-agent") or "")[:120]
    bot_flag = is_bot_user_agent(user_agent)
    internal_flag = req.is_internal or request.headers.get("x-agnesflora-internal-preview") == "1"

    resolved = _lookup_public_qr_mapping(clean)
    if resolved["mapping_status"] != "ACTIVE":
        return APIResponse(
            data={"recorded": False, "reason": f"mapping_{resolved['mapping_status'].lower()}"}
        )

    qr = resolved["qr"]
    plant = resolved["plant"]
    if bot_flag or internal_flag:
        return APIResponse(
            data={
                "recorded": False,
                "reason": "bot_filtered" if bot_flag else "internal_preview_excluded",
            }
        )

    client_ip = request.client.host if request.client else "unknown"
    dedupe_key = compute_dedupe_key(
        settings.qr_visitor_hash_salt,
        clean,
        client_ip,
        user_agent,
        window_seconds=settings.qr_scan_dedupe_window_seconds,
    )
    visitor_hash = compute_visitor_hash(settings.qr_visitor_hash_salt, client_ip, user_agent)

    if not settings.is_supabase_admin_configured:
        return APIResponse(data={"recorded": False, "reason": "analytics_storage_unconfigured"})

    admin_client = get_supabase_admin()
    # Deduplicate rapid refreshes within the configured window
    if req.event_type == "QR_SCAN":
        cutoff_iso = (
            datetime.now(UTC) - timedelta(seconds=settings.qr_scan_dedupe_window_seconds)
        ).isoformat()
        recent = (
            admin_client.table("qr_scan_events")
            .select("id")
            .eq("plant_id", plant["id"])
            .eq("dedupe_key", dedupe_key)
            .gte("scanned_at", cutoff_iso)
            .limit(1)
            .execute()
            .data
            or []
        )
        if recent:
            return APIResponse(data={"recorded": False, "reason": "deduplicated"})

    if qr and qr.get("id"):
        admin_client.table("qr_scan_events").insert(
            {
                "qr_code_id": qr["id"],
                "plant_id": plant["id"],
                "source": req.source,
                "event_type": req.event_type,
                "dedupe_key": dedupe_key,
                "visitor_hash": visitor_hash,
                "user_agent_family": user_agent or None,
                "is_bot": False,
                "is_internal": False,
            }
        ).execute()
        return APIResponse(
            data={"recorded": True, "event_type": req.event_type, "code": clean}
        )
    return APIResponse(data={"recorded": False, "reason": "qr_record_missing"})


# =============================================================================
# 5. Legacy-Compatible Resolver (MUST stay last so static prefixes match first)
# =============================================================================


@router.get(
    "/{code}",
    response_model=APIResponse[QRResolutionResponse],
    summary="Resolve an active campus QR code or accession code to its approved plant",
    dependencies=[Depends(rate_limit("qr"))],
)
async def resolve_qr_code(
    code: str,
    request: Request,
    source: str = Query(default="WEB", pattern="^(WEB|ANDROID_APP|UNKNOWN)$"),
) -> APIResponse[QRResolutionResponse]:
    settings = get_settings()
    cache = get_cache_service()
    public_client = get_supabase_public()

    cached = cache.get_json("qr:resolve", code)
    qr_row: dict[str, Any] | None = None
    if isinstance(cached, dict) and cached.get("qr_id") and cached.get("slug"):
        qr_row = cached
    else:
        qr_response = (
            public_client.table("qr_codes")
            .select("id, code, plant_id, target_path, label_title, plant:plants(slug)")
            .eq("code", code)
            .eq("is_active", True)
            .limit(1)
            .execute()
        )
        rows = qr_response.data or []
        if rows:
            raw = rows[0]
            plant_ref = raw.get("plant")
            slug = plant_ref.get("slug") if isinstance(plant_ref, dict) else None
            if not slug:
                raise NotFoundError(
                    "This QR code does not link to a published campus plant.",
                    code="QR_PLANT_UNAVAILABLE",
                )
            qr_row = {
                "qr_id": raw["id"],
                "plant_id": raw["plant_id"],
                "code": str(raw["code"]),
                "target_path": str(raw["target_path"]),
                "label_title": raw.get("label_title"),
                "slug": str(slug),
            }
        else:
            plant_lookup = (
                public_client.table("plants")
                .select("id, accession_code, permanent_code, slug, common_name")
                .or_(f"permanent_code.eq.{code},accession_code.eq.{code}")
                .eq("approval_status", "APPROVED")
                .eq("is_published", True)
                .is_("deleted_at", "null")
                .limit(1)
                .execute()
            )
            p_rows = plant_lookup.data or []
            if not p_rows:
                raise NotFoundError(
                    f"Plant or QR code '{code}' was not found or is not published.",
                    code="QR_NOT_FOUND",
                )
            p_raw = p_rows[0]
            display_code = str(p_raw.get("permanent_code") or p_raw["accession_code"])
            qr_row = {
                "qr_id": None,
                "plant_id": p_raw["id"],
                "code": display_code,
                "target_path": f"/plants/{p_raw['slug']}",
                "label_title": p_raw.get("common_name"),
                "slug": str(p_raw["slug"]),
            }

        cache.set_json(
            "qr:resolve",
            code,
            qr_row,
            ttl_seconds=settings.cache_qr_ttl_seconds,
        )

    plant_response = await get_public_plant_detail(str(qr_row["slug"]))

    if qr_row.get("qr_id") and settings.is_supabase_admin_configured:
        user_agent = (request.headers.get("user-agent") or "")[:120]
        if not is_bot_user_agent(user_agent):
            try:
                client_ip = request.client.host if request.client else "unknown"
                visitor_hash = compute_visitor_hash(
                    settings.qr_visitor_hash_salt, client_ip, user_agent
                )
                dedupe_key = compute_dedupe_key(
                    settings.qr_visitor_hash_salt,
                    code,
                    client_ip,
                    user_agent,
                    window_seconds=settings.qr_scan_dedupe_window_seconds,
                )
                get_supabase_admin().table("qr_scan_events").insert(
                    {
                        "qr_code_id": qr_row["qr_id"],
                        "plant_id": qr_row["plant_id"],
                        "source": source,
                        "event_type": "QR_SCAN",
                        "dedupe_key": dedupe_key,
                        "visitor_hash": visitor_hash,
                        "user_agent_family": user_agent or None,
                        "is_bot": False,
                        "is_internal": False,
                    }
                ).execute()
            except Exception as exc:
                logger.warning("Failed to record QR scan event for %s: %s", code, exc)

    return APIResponse(
        data=QRResolutionResponse(
            code=str(qr_row["code"]),
            target_path=str(qr_row["target_path"]),
            label_title=qr_row.get("label_title"),
            plant=plant_response.data,
        ),
        meta=ResponseMeta(cached=isinstance(cached, dict)),
    )
