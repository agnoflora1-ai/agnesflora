from __future__ import annotations

import contextlib
import logging
from collections import Counter
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel, Field

from app.api.v1.routes.plants import _fetch_all_approved_public_rows, _map_summary_row
from app.core.config import get_settings
from app.core.redis import rate_limit
from app.core.responses import APIResponse
from app.core.security import AuthenticatedUser, require_roles
from app.core.supabase import get_supabase_admin, get_supabase_public
from app.services.botanical_ai.assistant import answer_botanical_question
from app.services.botanical_ai.data_quality import audit_plant_data_quality
from app.services.botanical_ai.identification_service import run_plant_identification
from app.services.botanical_ai.image_quality import inspect_image_quality
from app.services.botanical_ai.model_registry import get_identification_provider
from app.services.botanical_ai.smart_search import execute_smart_search

logger = logging.getLogger("agnesflora.ai_routes")

router = APIRouter(tags=["Botanical Intelligence (Phase 9)"])

OrganType = Literal["leaf", "flower", "fruit", "bark", "whole_plant", "auto"]
FeedbackType = Literal["HELPFUL", "INCORRECT", "NO_MATCH", "BETTER_WITH_NEW_PHOTO"]


class SmartSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=180)
    limit: int = Field(default=24, ge=1, le=50)


class AskAssistantRequest(BaseModel):
    question: str = Field(min_length=2, max_length=300)


class IdentificationFeedbackRequest(BaseModel):
    feedback_type: FeedbackType
    notes: str | None = Field(default=None, max_length=500)


def _safe_public_client() -> Any | None:
    try:
        return get_supabase_public()
    except Exception:
        return None


def _safe_admin_client() -> Any | None:
    if not get_settings().is_supabase_admin_configured:
        return None
    try:
        return get_supabase_admin()
    except Exception:
        return None


# =============================================================================
# 1. Public Botanical Intelligence Endpoints (No Login Required)
# =============================================================================


@router.get(
    "/public/ai/status",
    response_model=APIResponse[dict[str, Any]],
    summary="Report honest AI identification provider configuration status",
)
async def get_public_ai_status() -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    provider = get_identification_provider(settings)
    return APIResponse(
        data={
            "provider": provider.name,
            "model_configured": provider.is_configured,
            "smart_search_enabled": True,
            "grounded_assistant_enabled": True,
            "image_quality_checks_enabled": True,
            "visitor_images_retained": False,
        }
    )


@router.post(
    "/public/ai/identify",
    response_model=APIResponse[dict[str, Any]],
    summary="Public image-based plant identification (does not permanently retain visitor photos)",
    dependencies=[Depends(rate_limit("qr"))],
)
async def public_identify_plant(
    image: UploadFile = File(...),
    organ: OrganType = Form(default="auto"),
) -> APIResponse[dict[str, Any]]:
    content = await image.read()
    res = await run_plant_identification(
        content,
        organ=organ,
        scope="PUBLIC",
        public_client=_safe_public_client(),
        admin_client=_safe_admin_client(),
    )
    return APIResponse(data=res)


@router.post(
    "/public/ai/identify/{request_id}/feedback",
    response_model=APIResponse[dict[str, Any]],
    summary="Submit anonymous helpfulness feedback for an identification result",
    dependencies=[Depends(rate_limit("public"))],
)
async def submit_identification_feedback(
    request_id: str,
    body: IdentificationFeedbackRequest,
) -> APIResponse[dict[str, Any]]:
    admin = _safe_admin_client()
    if admin is None:
        return APIResponse(data={"recorded": False, "reason": "storage_unconfigured"})
    admin.table("botanical_identification_feedback").insert(
        {
            "request_id": request_id,
            "feedback_type": body.feedback_type,
            "notes": body.notes,
        }
    ).execute()
    return APIResponse(data={"recorded": True, "request_id": request_id})


@router.post(
    "/public/ai/search",
    response_model=APIResponse[dict[str, Any]],
    summary="Smart natural-language botanical search with transparent filter interpretation",
    dependencies=[Depends(rate_limit("public"))],
)
async def public_smart_search(body: SmartSearchRequest) -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    rows = _fetch_all_approved_public_rows()
    result = execute_smart_search(body.query, rows, settings.supabase_url, limit=body.limit)

    admin = _safe_admin_client()
    if admin is not None:
        try:
            admin.table("botanical_search_queries").insert(
                {
                    "query_text": body.query.strip()[:180],
                    "interpreted_filters": result["interpreted_filters"],
                    "result_count": result["total_matches"],
                    "used_fallback": result["used_fallback"],
                }
            ).execute()
        except Exception as exc:
            logger.warning("Skipping search query log: %s", exc)

    return APIResponse(data=result)


@router.post(
    "/public/ai/ask",
    response_model=APIResponse[dict[str, Any]],
    summary="Grounded botanical assistant citing approved campus plants and glossary definitions",
    dependencies=[Depends(rate_limit("public"))],
)
async def public_ask_assistant(body: AskAssistantRequest) -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    pub = get_supabase_public()
    plant_rows = _fetch_all_approved_public_rows()
    glossary_rows = list(
        pub.table("botanical_glossary")
        .select("slug, term, definition, category, related_terms")
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    ans = answer_botanical_question(
        body.question,
        glossary_rows=glossary_rows,
        plant_rows=plant_rows,
        supabase_url=settings.supabase_url,
    )
    return APIResponse(data=ans)


@router.get(
    "/public/ai/recommendations",
    response_model=APIResponse[dict[str, Any]],
    summary="Educational botanical recommendations grounded in live catalog & glossary",
    dependencies=[Depends(rate_limit("public"))],
)
async def public_recommendations() -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    pub = get_supabase_public()
    rows = _fetch_all_approved_public_rows()
    glossary = list(
        pub.table("botanical_glossary")
        .select("slug, term, category, definition")
        .eq("is_active", True)
        .limit(6)
        .execute()
        .data
        or []
    )
    native = [r for r in rows if r.get("is_native") is True][:4]
    return APIResponse(
        data={
            "featured_native_plants": [
                {
                    "reason": "Native species documented on the St. Agnes College campus.",
                    "plant": _map_summary_row(r, settings.supabase_url).model_dump(mode="json"),
                }
                for r in native
            ],
            "glossary_topics": glossary,
        }
    )


@router.get(
    "/public/ai/recommendations/plants/{plant_code}",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Rule-based educational plant recommendations with transparent reasons",
    dependencies=[Depends(rate_limit("public"))],
)
async def public_plant_recommendations(plant_code: str) -> APIResponse[list[dict[str, Any]]]:
    settings = get_settings()
    rows = _fetch_all_approved_public_rows()
    clean = plant_code.strip()
    target = next(
        (
            r
            for r in rows
            if str(r.get("accession_code") or "") == clean
            or str(r.get("slug") or "") == clean
            or str(r.get("permanent_code") or "") == clean
        ),
        None,
    )
    if not target:
        return APIResponse(data=[])

    raw_t = target.get("taxonomy")
    t_tax: dict[str, Any] = raw_t if isinstance(raw_t, dict) else {}
    recs: list[dict[str, Any]] = []
    for r in rows:
        if r.get("id") == target.get("id"):
            continue
        raw_rt = r.get("taxonomy")
        r_tax: dict[str, Any] = raw_rt if isinstance(raw_rt, dict) else {}
        reason = None
        if t_tax.get("family") and r_tax.get("family") == t_tax.get("family"):
            reason = f"Same botanical family: {t_tax['family']}"
        elif r.get("category") == target.get("category"):
            reason = f"Same plant category: {str(target.get('category')).title()}"
        elif target.get("is_native") is not None and r.get("is_native") is target.get("is_native"):
            reason = "Same origin classification (Native/Exotic)"
        if reason:
            recs.append(
                {
                    "reason": reason,
                    "plant": _map_summary_row(r, settings.supabase_url).model_dump(mode="json"),
                }
            )
    return APIResponse(data=recs[:6])


# =============================================================================
# 2. Student AI-Assisted Submission Endpoints (Never Auto-Approves)
# =============================================================================


@router.post(
    "/student/ai/image-quality",
    response_model=APIResponse[dict[str, Any]],
    summary="Check blur, brightness, resolution, and duplicate hash for student upload",
    dependencies=[Depends(rate_limit("auth"))],
)
async def student_check_image_quality(
    image: UploadFile = File(...),
    _user: AuthenticatedUser = Depends(require_roles("STUDENT", "TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    content = await image.read()
    report = inspect_image_quality(content, max_bytes=get_settings().botanical_ai_max_image_bytes)
    return APIResponse(data=report.to_dict())


@router.post(
    "/student/ai/identify",
    response_model=APIResponse[dict[str, Any]],
    summary="AI-assisted identification suggestions during student submission (never approves)",
    dependencies=[Depends(rate_limit("auth"))],
)
async def student_identify_plant(
    image: UploadFile = File(...),
    organ: OrganType = Form(default="auto"),
    user: AuthenticatedUser = Depends(require_roles("STUDENT", "TEACHER", "SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    content = await image.read()
    res = await run_plant_identification(
        content,
        organ=organ,
        scope="STUDENT",
        requested_by=user.user_id,
        public_client=_safe_public_client(),
        admin_client=_safe_admin_client(),
    )
    return APIResponse(data=res)


# =============================================================================
# 3. Teacher Verification Assistance (Warnings Only — Never Auto-Rejects)
# =============================================================================


@router.get(
    "/teacher/ai/verification-assistance",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Rule-based botanical data quality warnings for teacher verification",
    dependencies=[Depends(rate_limit("auth"))],
)
async def teacher_verification_assistance(
    _user: AuthenticatedUser = Depends(require_roles("TEACHER", "SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    plants = list(client.table("plants").select("*").is_("deleted_at", "null").execute().data or [])
    imgs = list(
        client.table("plant_images")
        .select("plant_id")
        .eq("storage_bucket", "plant-images")
        .execute()
        .data
        or []
    )
    img_ids = {str(i.get("plant_id")) for i in imgs if i.get("plant_id")}
    return APIResponse(data=audit_plant_data_quality(plants, img_ids))


# =============================================================================
# 4. Super Admin Botanical Intelligence & Data-Quality Dashboard
# =============================================================================


@router.get(
    "/admin/ai/models",
    response_model=APIResponse[dict[str, Any]],
    summary="Configured identification provider & recorded model evaluation versions",
)
async def admin_ai_models(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    provider = get_identification_provider(settings)
    recorded: list[dict[str, Any]] = []
    admin = _safe_admin_client()
    if admin is not None:
        try:
            recorded = list(
                admin.table("botanical_model_versions")
                .select("*")
                .order("created_at", desc=True)
                .execute()
                .data
                or []
            )
        except Exception:
            recorded = []
    return APIResponse(
        data={
            "active_provider": provider.name,
            "model_configured": provider.is_configured,
            "min_confidence_threshold": settings.botanical_ai_min_confidence,
            "high_confidence_threshold": settings.botanical_ai_high_confidence,
            "timeout_seconds": settings.botanical_ai_timeout_seconds,
            "versions": recorded,
        }
    )


@router.get(
    "/admin/ai/data-quality",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Live rule-based botanical data quality audit report",
)
async def admin_ai_data_quality(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[list[dict[str, Any]]]:
    client = get_supabase_admin()
    plants = list(client.table("plants").select("*").is_("deleted_at", "null").execute().data or [])
    imgs = list(
        client.table("plant_images")
        .select("plant_id")
        .eq("storage_bucket", "plant-images")
        .execute()
        .data
        or []
    )
    img_ids = {str(i.get("plant_id")) for i in imgs if i.get("plant_id")}
    return APIResponse(data=audit_plant_data_quality(plants, img_ids))


@router.post(
    "/admin/ai/data-quality/{issue_id}/resolve",
    response_model=APIResponse[dict[str, Any]],
    summary="Mark a persisted data-quality issue as resolved",
)
async def admin_resolve_dq_issue(
    issue_id: str,
    admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    now_iso = datetime.now(UTC).isoformat()
    client = get_supabase_admin()
    with contextlib.suppress(Exception):
        client.table("botanical_data_quality_issues").update(
            {"status": "RESOLVED", "resolved_by": admin.user_id, "resolved_at": now_iso}
        ).eq("id", issue_id).execute()
    return APIResponse(data={"id": issue_id, "status": "RESOLVED", "resolved_at": now_iso})


@router.get(
    "/admin/ai/analytics",
    response_model=APIResponse[dict[str, Any]],
    summary="Real database-derived collection, search, and AI usage intelligence",
)
async def admin_ai_analytics(
    _admin: AuthenticatedUser = Depends(require_roles("SUPER_ADMIN")),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    settings = get_settings()
    provider = get_identification_provider(settings)

    plants = list(
        client.table("plants")
        .select(
            "id, approval_status, taxonomy_id, description, is_native, deleted_at, "
            "taxonomy:plant_taxonomy(family, genus)"
        )
        .is_("deleted_at", "null")
        .execute()
        .data
        or []
    )
    approved = [p for p in plants if p.get("approval_status") == "APPROVED"]
    imgs = list(
        client.table("plant_images")
        .select("plant_id")
        .eq("storage_bucket", "plant-images")
        .execute()
        .data
        or []
    )
    img_ids = {str(i.get("plant_id")) for i in imgs if i.get("plant_id")}

    families: set[str] = set()
    genera: set[str] = set()
    for p in approved:
        raw_t = p.get("taxonomy")
        if isinstance(raw_t, dict):
            if raw_t.get("family"):
                families.add(str(raw_t["family"]))
            if raw_t.get("genus"):
                genera.add(str(raw_t["genus"]))

    ai_reqs: list[dict[str, Any]] = []
    search_qs: list[dict[str, Any]] = []
    try:
        ai_reqs = list(
            client.table("botanical_ai_requests")
            .select("outcome, processing_ms")
            .execute()
            .data
            or []
        )
    except Exception:
        ai_reqs = []
    try:
        search_qs = list(
            client.table("botanical_search_queries")
            .select("query_text, result_count")
            .execute()
            .data
            or []
        )
    except Exception:
        search_qs = []

    zero_matches = [str(s.get("query_text") or "") for s in search_qs if s.get("result_count") == 0]
    avg_ms = (
        round(
            sum(int(r.get("processing_ms") or 0) for r in ai_reqs) / len(ai_reqs),
            1,
        )
        if ai_reqs
        else 0.0
    )

    dq_issues = audit_plant_data_quality(plants, img_ids)
    return APIResponse(
        data={
            "collection_insights": {
                "total_approved_plants": len(approved),
                "unique_families": len(families),
                "unique_genera": len(genera),
                "missing_taxonomy": sum(1 for p in approved if not p.get("taxonomy_id")),
                "missing_photos": sum(1 for p in approved if str(p.get("id")) not in img_ids),
                "missing_descriptions": sum(
                    1 for p in approved if not str(p.get("description") or "").strip()
                ),
                "native_count": sum(1 for p in approved if p.get("is_native") is True),
                "exotic_count": sum(1 for p in approved if p.get("is_native") is False),
            },
            "ai_usage_insights": {
                "provider": provider.name,
                "model_configured": provider.is_configured,
                "total_requests": len(ai_reqs),
                "high_or_moderate": sum(
                    1
                    for r in ai_reqs
                    if r.get("outcome") in ("HIGH_CONFIDENCE", "MODERATE_CONFIDENCE")
                ),
                "low_confidence": sum(1 for r in ai_reqs if r.get("outcome") == "LOW_CONFIDENCE"),
                "model_unavailable": sum(
                    1 for r in ai_reqs if r.get("outcome") == "MODEL_UNAVAILABLE"
                ),
                "errors": sum(1 for r in ai_reqs if r.get("outcome") == "ERROR"),
                "avg_processing_ms": avg_ms,
            },
            "search_insights": {
                "total_queries": len(search_qs),
                "zero_match_queries": len(zero_matches),
                "top_zero_matches": [
                    {"query": q, "count": c} for q, c in Counter(zero_matches).most_common(5)
                ],
            },
            "open_data_quality_issues": len(dq_issues),
        }
    )
