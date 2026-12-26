from __future__ import annotations

import logging
import time
from typing import Any

from app.core.config import get_settings
from app.services.botanical_ai.image_quality import inspect_image_quality, resize_for_inference
from app.services.botanical_ai.model_registry import RawCandidate, get_identification_provider

logger = logging.getLogger("agnesflora.botanical_ai.identify")

AI_DISCLAIMER = (
    "AI-assisted suggestions are NOT verified St. Agnes College botanical records and scores "
    "are uncalibrated model similarity outputs. Never consume or use an unidentified plant "
    "medicinally based on automated results."
)


def _match_campus_plants(
    client: Any | None, candidates: list[RawCandidate]
) -> list[dict[str, Any]]:
    approved: list[dict[str, Any]] = []
    if client is not None:
        try:
            approved = list(
                client.table("plants")
                .select("id, permanent_code, accession_code, slug, common_name, scientific_name")
                .eq("approval_status", "APPROVED")
                .eq("is_published", True)
                .is_("deleted_at", "null")
                .execute()
                .data
                or []
            )
        except Exception:
            approved = []

    by_sci = {str(p.get("scientific_name") or "").strip().lower(): p for p in approved}
    ranked: list[dict[str, Any]] = []
    for idx, c in enumerate(candidates, start=1):
        hit = by_sci.get(c.scientific_name.strip().lower())
        matched_plant = (
            {
                "id": str(hit["id"]),
                "code": str(hit.get("permanent_code") or hit.get("accession_code") or ""),
                "slug": str(hit.get("slug") or ""),
                "common_name": str(hit.get("common_name") or ""),
                "scientific_name": str(hit.get("scientific_name") or ""),
                "is_verified_campus_record": True,
            }
            if hit
            else None
        )
        ranked.append(
            {
                "rank": idx,
                "scientific_name": c.scientific_name,
                "common_name": c.common_name,
                "family": c.family,
                "raw_score": c.raw_score,
                "explanation": c.explanation,
                "matched_plant": matched_plant,
            }
        )
    return ranked


async def run_plant_identification(
    content: bytes,
    *,
    organ: str = "auto",
    scope: str = "PUBLIC",
    requested_by: str | None = None,
    public_client: Any | None = None,
    admin_client: Any | None = None,
    existing_dhashes: set[str] | None = None,
) -> dict[str, Any]:
    """Full modular pipeline: validation -> quality -> inference -> DB matching -> optional log."""
    t0 = time.perf_counter()
    settings = get_settings()
    quality = inspect_image_quality(
        content,
        max_bytes=settings.botanical_ai_max_image_bytes,
        existing_dhashes=existing_dhashes,
    )
    provider = get_identification_provider(settings)

    if not quality.ok:
        elapsed = int((time.perf_counter() - t0) * 1000)
        return {
            "request_id": None,
            "provider": provider.name,
            "model_configured": provider.is_configured,
            "outcome": "QUALITY_REJECTED",
            "message": quality.warnings[0].message if quality.warnings else "Invalid image.",
            "disclaimer": AI_DISCLAIMER,
            "image_quality": quality.to_dict(),
            "candidates": [],
            "processing_ms": elapsed,
        }

    # Honest unavailable state when no inference provider is configured (ZERO fake predictions)
    if not provider.is_configured:
        elapsed = int((time.perf_counter() - t0) * 1000)
        req_id = _log_ai_request(
            admin_client,
            requested_by=requested_by,
            scope=scope,
            provider=provider.name,
            organ=organ,
            outcome="MODEL_UNAVAILABLE",
            quality=quality.to_dict(),
            processing_ms=elapsed,
            candidates=[],
        )
        return {
            "request_id": req_id,
            "provider": provider.name,
            "model_configured": False,
            "outcome": "MODEL_UNAVAILABLE",
            "message": (
                "No external or self-hosted identification model is currently configured. "
                "Your image passed validation and quality checks—please use Smart Botanical "
                "Search to explore approved campus flora."
            ),
            "disclaimer": AI_DISCLAIMER,
            "image_quality": quality.to_dict(),
            "candidates": [],
            "processing_ms": elapsed,
        }

    try:
        resized, mime = resize_for_inference(content)
        raw_candidates = await provider.identify(resized, mime, organ)
    except Exception as exc:
        elapsed = int((time.perf_counter() - t0) * 1000)
        logger.warning("Identification provider %s failed: %s", provider.name, exc)
        req_id = _log_ai_request(
            admin_client,
            requested_by=requested_by,
            scope=scope,
            provider=provider.name,
            organ=organ,
            outcome="ERROR",
            quality=quality.to_dict(),
            processing_ms=elapsed,
            candidates=[],
            error_code="PROVIDER_ERROR",
        )
        return {
            "request_id": req_id,
            "provider": provider.name,
            "model_configured": True,
            "outcome": "ERROR",
            "message": "The identification service is temporarily unavailable. Try again shortly.",
            "disclaimer": AI_DISCLAIMER,
            "image_quality": quality.to_dict(),
            "candidates": [],
            "processing_ms": elapsed,
        }

    ranked = _match_campus_plants(public_client, raw_candidates)
    top_score = float(ranked[0]["raw_score"] or 0.0) if ranked else 0.0

    if not ranked:
        outcome = "UNABLE_TO_IDENTIFY"
        message = "I could not confidently identify this plant. Please upload a clearer photograph."
    elif top_score >= settings.botanical_ai_high_confidence:
        outcome = "HIGH_CONFIDENCE"
        message = (
            "Strong model similarity detected. Verify morphological features manually before "
            "treating this as confirmed."
        )
    elif top_score >= settings.botanical_ai_min_confidence:
        outcome = "MODERATE_CONFIDENCE"
        message = (
            "Multiple possible matches were returned. Compare leaves, flowers, and campus "
            "records carefully."
        )
    else:
        outcome = "LOW_CONFIDENCE"
        message = (
            "I could not confidently identify this plant. Please upload a clearer photograph "
            "showing leaves, flowers, or fruit."
        )

    elapsed = int((time.perf_counter() - t0) * 1000)
    req_id = _log_ai_request(
        admin_client,
        requested_by=requested_by,
        scope=scope,
        provider=provider.name,
        organ=organ,
        outcome=outcome,
        quality=quality.to_dict(),
        processing_ms=elapsed,
        candidates=ranked,
    )
    return {
        "request_id": req_id,
        "provider": provider.name,
        "model_configured": True,
        "outcome": outcome,
        "message": message,
        "disclaimer": AI_DISCLAIMER,
        "image_quality": quality.to_dict(),
        "candidates": ranked,
        "processing_ms": elapsed,
    }


def _log_ai_request(
    admin_client: Any | None,
    *,
    requested_by: str | None,
    scope: str,
    provider: str,
    organ: str,
    outcome: str,
    quality: dict[str, Any],
    processing_ms: int,
    candidates: list[dict[str, Any]],
    error_code: str | None = None,
) -> str | None:
    if admin_client is None:
        return None
    try:
        res = (
            admin_client.table("botanical_ai_requests")
            .insert(
                {
                    "requested_by": requested_by,
                    "scope": scope,
                    "provider": provider,
                    "organ": organ,
                    "outcome": outcome,
                    "image_width": quality.get("width"),
                    "image_height": quality.get("height"),
                    "image_quality_score": round(
                        min(1.0, float(quality.get("sharpness_score") or 0.0) / 50.0), 3
                    ),
                    "image_warnings": quality.get("warnings") or [],
                    "processing_ms": processing_ms,
                    "error_code": error_code,
                }
            )
            .execute()
            .data
            or []
        )
        if not res:
            return None
        req_id = str(res[0]["id"])
        for c in candidates:
            mp = c.get("matched_plant")
            admin_client.table("botanical_identification_results").insert(
                {
                    "request_id": req_id,
                    "rank": c["rank"],
                    "scientific_name": c["scientific_name"],
                    "common_name": c.get("common_name"),
                    "family": c.get("family"),
                    "raw_score": c.get("raw_score"),
                    "matched_plant_id": mp["id"] if isinstance(mp, dict) else None,
                    "explanation": c.get("explanation"),
                }
            ).execute()
        return req_id
    except Exception as exc:
        logger.warning("Skipping AI request telemetry log: %s", exc)
        return None
