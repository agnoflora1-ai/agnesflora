"""Chunked, memory-bounded background worker for large multi-hundred-plant QR exports.

Can run either:
1. Inline via FastAPI BackgroundTasks (`process_qr_export_job`) for low-traffic deployments.
2. As a separate Render Background Worker process:
   `python -m app.services.qr_export_worker`
"""

from __future__ import annotations

import argparse
import contextlib
import gc
import logging
import time
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from app.core.config import get_settings
from app.core.storage import BUCKET_QR_EXPORTS, get_storage_service
from app.services.qr_service import (
    A4LayoutConfig,
    LabelOptions,
    LabelPlantData,
    LabelTemplate,
    QRErrorCorrection,
    build_bulk_zip,
    build_permanent_url,
    generate_a4_label_sheet_pdf,
    normalize_brand_title,
)

logger = logging.getLogger("agnesflora.qr_export_worker")

# Safety chunk size: bounds peak memory during image/PDF rendering
DEFAULT_CHUNK_SIZE = 25
MAX_ASYNC_EXPORT_ITEMS = 500


def _load_plant_label_minimal(
    client: Any,
    plant: dict[str, Any],
    *,
    include_photo: bool,
) -> LabelPlantData:
    code = str(plant.get("permanent_code") or plant.get("accession_code") or "")
    url = build_permanent_url(code)

    family: str | None = None
    if plant.get("taxonomy_id"):
        with contextlib.suppress(Exception):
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

    location_name: str | None = None
    if plant.get("location_id"):
        with contextlib.suppress(Exception):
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

    photo_bytes: bytes | None = None
    if include_photo:
        with contextlib.suppress(Exception):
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


def _ensure_qr_code_for_worker(
    client: Any,
    plant: dict[str, Any],
    requested_by: str | None,
    error_correction: QRErrorCorrection,
) -> str:
    rows = (
        client.table("qr_codes")
        .select("code")
        .eq("plant_id", plant["id"])
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if rows and rows[0].get("code"):
        return str(rows[0]["code"])

    existing_perm = plant.get("permanent_code")
    if isinstance(existing_perm, str) and existing_perm.startswith("AGF-"):
        perm_code = existing_perm
    else:
        from app.services.qr_service import allocate_next_permanent_code

        perm_code = allocate_next_permanent_code(client)
        client.table("plants").update({"permanent_code": perm_code}).eq("id", plant["id"]).execute()
        plant["permanent_code"] = perm_code

    client.table("qr_codes").insert(
        {
            "code": perm_code,
            "plant_id": plant["id"],
            "target_path": f"/plants/{plant.get('slug') or perm_code.lower()}",
            "permanent_url": build_permanent_url(perm_code),
            "label_title": plant.get("common_name"),
            "is_active": True,
            "status": "ACTIVE",
            "asset_format": "PNG",
            "error_correction": error_correction,
            "created_by": requested_by,
            "updated_by": requested_by,
        }
    ).execute()
    return perm_code


def process_qr_export_job(
    export_id: str,
    *,
    client: Any,
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    upload_to_storage: bool | None = None,
) -> dict[str, Any]:
    """Execute one persisted `qr_exports` job safely in bounded chunks."""
    settings = get_settings()
    rows = client.table("qr_exports").select("*").eq("id", export_id).limit(1).execute().data or []
    if not rows:
        logger.warning("QR export job %s not found.", export_id)
        return {"id": export_id, "status": "FAILED", "error": "EXPORT_NOT_FOUND"}

    job = rows[0]
    requested_by = str(job.get("requested_by") or "") or None
    raw_ids = job.get("plant_ids") or []
    plant_ids: list[str] = [str(pid) for pid in raw_ids][:MAX_ASYNC_EXPORT_ITEMS]
    export_format = str(job.get("export_format") or "PDF_A4")
    template: LabelTemplate = str(job.get("template") or "STANDARD")  # type: ignore[assignment]
    raw_layout = job.get("layout_config")
    layout_dict: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}

    include_photo = bool(layout_dict.get("include_photo", False))
    include_location = bool(layout_dict.get("include_location", True))
    include_description = bool(layout_dict.get("include_description", True))
    include_branding = bool(layout_dict.get("include_college_branding", True))
    error_correction: QRErrorCorrection = (
        str(layout_dict.get("error_correction") or "H")  # type: ignore[assignment]
    )

    client.table("qr_exports").update({"status": "PROCESSING"}).eq("id", export_id).execute()

    brand_title = "AgnesFlora"
    institution = "St. Agnes College (Autonomous), Mangaluru"
    with contextlib.suppress(Exception):
        cfg_rows = (
            client.table("website_configuration")
            .select("public_title")
            .eq("id", 1)
            .limit(1)
            .execute()
            .data
            or []
        )
        if cfg_rows and cfg_rows[0].get("public_title"):
            brand_title = normalize_brand_title(str(cfg_rows[0]["public_title"]))

    opts = LabelOptions(
        template=template,
        include_photo=include_photo,
        include_location=include_location,
        include_description=include_description,
        include_college_branding=include_branding,
        brand_title=brand_title,
        institution_name=institution,
        error_correction=error_correction,
    )

    failed_items: list[dict[str, str]] = []
    label_items: list[LabelPlantData] = []
    succeeded = 0

    try:
        # Process plant IDs in bounded chunks so large batches stay memory-safe
        for offset in range(0, len(plant_ids), max(1, chunk_size)):
            chunk_ids = plant_ids[offset : offset + max(1, chunk_size)]
            plants = list(
                client.table("plants")
                .select("*")
                .in_("id", chunk_ids)
                .eq("approval_status", "APPROVED")
                .is_("deleted_at", "null")
                .execute()
                .data
                or []
            )
            found_ids = {str(p.get("id")) for p in plants}
            for missing_id in chunk_ids:
                if missing_id not in found_ids:
                    failed_items.append({"plant_id": missing_id, "error": "PLANT_NOT_APPROVED"})

            for plant in plants:
                try:
                    code = _ensure_qr_code_for_worker(client, plant, requested_by, error_correction)
                    plant["permanent_code"] = code
                    item = _load_plant_label_minimal(
                        client, plant, include_photo=include_photo
                    )
                    label_items.append(item)
                    succeeded += 1
                except Exception as exc:
                    failed_items.append({"plant_id": str(plant.get("id")), "error": str(exc)})

            # Update progressive status after each chunk
            with contextlib.suppress(Exception):
                client.table("qr_exports").update(
                    {"succeeded_count": succeeded, "failed_items": failed_items}
                ).eq("id", export_id).execute()
            gc.collect()

        if export_format == "PDF_A4":
            layout = A4LayoutConfig(
                labels_per_page=layout_dict.get("labels_per_page"),
                columns=layout_dict.get("columns"),
                rows=layout_dict.get("rows"),
                label_width_mm=layout_dict.get("label_width_mm"),
                label_height_mm=layout_dict.get("label_height_mm"),
                h_spacing_mm=float(layout_dict.get("h_spacing_mm", 6.0)),
                v_spacing_mm=float(layout_dict.get("v_spacing_mm", 6.0)),
                margin_mm=float(layout_dict.get("margin_mm", 10.0)),
            )
            content = generate_a4_label_sheet_pdf(label_items, opts, layout)
            media_type = "application/pdf"
            filename = f"agnesflora_labels_a4_{export_id[:8]}.pdf"
        else:
            zip_fmt: Literal["PNG", "SVG", "PDF_INDIVIDUAL"] = (
                "SVG"
                if export_format == "SVG"
                else "PDF_INDIVIDUAL"
                if export_format == "PDF_INDIVIDUAL"
                else "PNG"
            )
            content, zip_failed = build_bulk_zip(label_items, opts, asset_format=zip_fmt)
            failed_items.extend(zip_failed)
            media_type = "application/zip"
            filename = f"agnesflora_qr_{zip_fmt.lower()}_{export_id[:8]}.zip"

        # Free rendered photo buffers promptly
        for it in label_items:
            it.photo_bytes = None
        label_items.clear()
        gc.collect()

        should_upload = (
            settings.is_supabase_admin_configured
            if upload_to_storage is None
            else upload_to_storage
        )
        uploaded_path: str | None = None
        if should_upload:
            target_path = f"{requested_by or 'system'}/{filename}"
            get_storage_service().upload_bytes(
                BUCKET_QR_EXPORTS, target_path, content, media_type, upsert=True
            )
            uploaded_path = target_path

        final_status = "PARTIAL" if failed_items else "COMPLETED"
        if succeeded == 0 and failed_items:
            final_status = "FAILED"

        ttl_hours = settings.qr_export_ttl_hours
        expires_at = (datetime.now(UTC) + timedelta(hours=ttl_hours)).isoformat()
        updates = {
            "status": final_status,
            "succeeded_count": succeeded,
            "failed_items": failed_items,
            "storage_bucket": BUCKET_QR_EXPORTS if uploaded_path else None,
            "storage_path": uploaded_path,
            "file_size_bytes": len(content),
            "expires_at": expires_at,
        }
        client.table("qr_exports").update(updates).eq("id", export_id).execute()
        return {"id": export_id, **updates}
    except Exception as exc:
        logger.exception("QR export job %s failed: %s", export_id, exc)
        client.table("qr_exports").update(
            {"status": "FAILED", "error_message": str(exc)[:500], "failed_items": failed_items}
        ).eq("id", export_id).execute()
        return {"id": export_id, "status": "FAILED", "error": str(exc)}


def poll_pending_exports_once() -> int:
    """Claim and process all PENDING rows in `qr_exports` (used by dedicated worker)."""
    from app.core.supabase import get_supabase_admin

    client = get_supabase_admin()
    pending = list(
        client.table("qr_exports")
        .select("id")
        .eq("status", "PENDING")
        .order("created_at")
        .limit(10)
        .execute()
        .data
        or []
    )
    processed = 0
    for row in pending:
        process_qr_export_job(str(row["id"]), client=client)
        processed += 1
    return processed


def main() -> None:
    parser = argparse.ArgumentParser(description="AgnesFlora QR Bulk Export Background Worker")
    parser.add_argument("--once", action="store_true", help="Process pending jobs once and exit")
    parser.add_argument("--interval", type=float, default=5.0, help="Polling interval in seconds")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO)
    if args.once:
        count = poll_pending_exports_once()
        logger.info("Processed %d pending QR export job(s).", count)
        return

    logger.info("Starting AgnesFlora QR export worker loop (interval=%.1fs).", args.interval)
    while True:
        try:
            count = poll_pending_exports_once()
            if count:
                logger.info("Processed %d QR export job(s).", count)
        except Exception as exc:
            logger.error("Worker poll failed: %s", exc)
        time.sleep(max(1.0, args.interval))


if __name__ == "__main__":
    main()
