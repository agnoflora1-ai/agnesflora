from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.v1.routes.plants import (
    _fetch_all_approved_public_rows,
    _fuzzy_score,
    _map_summary_row,
    _public_storage_url,
    get_public_plant_detail,
)
from app.core.config import get_settings
from app.core.errors import ForbiddenError, NotFoundError
from app.core.redis import get_cache_service, rate_limit
from app.core.responses import APIResponse, PaginatedResponse, ResponseMeta, build_pagination
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin, get_supabase_public

logger = logging.getLogger("agnesflora.public_discovery")

router = APIRouter(prefix="/public", tags=["Public Discovery (Phase 8)"])

_COLLECTIONS: list[dict[str, str]] = [
    {
        "slug": "native-plants",
        "title": "Native Plants",
        "description": "Species occurring naturally in coastal Karnataka and Indian ecosystems.",
    },
    {
        "slug": "flowering-plants",
        "title": "Flowering Plants",
        "description": "Campus flora documented as flowering species.",
    },
    {
        "slug": "trees",
        "title": "Campus Trees",
        "description": "Canopy-forming woody perennials providing shade and urban habitat.",
    },
    {
        "slug": "medicinal-plants",
        "title": "Medicinal Plants",
        "description": "Plants with documented ethnobotanical or educational medicinal notes.",
    },
    {
        "slug": "ornamental-plants",
        "title": "Ornamental Plants",
        "description": "Species cultivated across St. Agnes College gardens for visual character.",
    },
    {
        "slug": "recently-added",
        "title": "Recently Added",
        "description": "Newest verified botanical specimens published to the digital garden.",
    },
]


def _slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def _resolve_public_plant_row(plant_code: str) -> dict[str, Any]:
    client = get_supabase_public()
    clean = plant_code.strip()
    rows = (
        client.table("plants")
        .select("*")
        .or_(f"permanent_code.eq.{clean},accession_code.eq.{clean},slug.eq.{clean}")
        .eq("approval_status", "APPROVED")
        .eq("is_published", True)
        .is_("deleted_at", "null")
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError(
            f"Public plant '{clean}' was not found or is not published.",
            code="PLANT_NOT_FOUND",
        )
    return rows[0]


def _load_section_visibility() -> dict[str, bool]:
    defaults = {
        "taxonomy": True,
        "morphological_notes": True,
        "habitat_cultivation": True,
        "ecological_notes": True,
        "uses": True,
        "campus_location": True,
        "related_plants": True,
    }
    try:
        rows = (
            get_supabase_public()
            .table("website_configuration")
            .select("profile_section_visibility")
            .eq("id", 1)
            .limit(1)
            .execute()
            .data
            or []
        )
        if rows and isinstance(rows[0].get("profile_section_visibility"), dict):
            for k, v in rows[0]["profile_section_visibility"].items():
                if k in defaults:
                    defaults[k] = bool(v)
    except Exception:
        pass
    return defaults


def _filter_collection_rows(slug: str, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if slug == "native-plants":
        return [r for r in rows if r.get("is_native") is True]
    if slug == "flowering-plants":
        return [r for r in rows if r.get("is_flowering") is True]
    if slug == "trees":
        return [r for r in rows if str(r.get("category") or "") == "TREE"]
    if slug == "medicinal-plants":
        return [
            r
            for r in rows
            if str(r.get("category") or "") == "MEDICINAL"
            or "medicinal" in [str(t).lower() for t in (r.get("uses_tags") or [])]
        ]
    if slug == "ornamental-plants":
        return [
            r
            for r in rows
            if str(r.get("category") or "") == "ORNAMENTAL"
            or "ornamental" in [str(t).lower() for t in (r.get("uses_tags") or [])]
        ]
    if slug == "recently-added":
        return sorted(rows, key=lambda r: str(r.get("created_at") or ""), reverse=True)[:12]
    raise NotFoundError(f"Collection '{slug}' not found.", code="COLLECTION_NOT_FOUND")


@router.get(
    "/plants/search",
    response_model=PaginatedResponse[dict[str, Any]],
    summary="Public typo-tolerant search & multi-filter plant discovery",
    dependencies=[Depends(rate_limit("public"))],
)
async def public_search_plants(
    q: str | None = Query(default=None, max_length=120),
    category: str | None = Query(default=None),
    family: str | None = Query(default=None),
    genus: str | None = Query(default=None),
    is_native: bool | None = Query(default=None),
    is_flowering: bool | None = Query(default=None),
    habitat: str | None = Query(default=None),
    location_code: str | None = Query(default=None),
    sort: str = Query(default="name_asc"),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=16, ge=1, le=50),
) -> PaginatedResponse[dict[str, Any]]:
    settings = get_settings()
    rows = _fetch_all_approved_public_rows()

    def _matches(r: dict[str, Any]) -> bool:
        if category and str(r.get("category") or "") != category:
            return False
        raw_tax = r.get("taxonomy")
        tax: dict[str, Any] = raw_tax if isinstance(raw_tax, dict) else {}
        if family and str(tax.get("family") or "").lower() != family.lower():
            return False
        if genus and str(tax.get("genus") or "").lower() != genus.lower():
            return False
        if is_native is not None and r.get("is_native") is not is_native:
            return False
        if is_flowering is not None and r.get("is_flowering") is not is_flowering:
            return False
        if habitat and habitat.lower() not in str(r.get("habitat") or "").lower():
            return False
        raw_loc = r.get("location")
        loc: dict[str, Any] = raw_loc if isinstance(raw_loc, dict) else {}
        return not (
            location_code and str(loc.get("zone_code") or "").lower() != location_code.lower()
        )

    filtered = [r for r in rows if _matches(r)]
    if q and q.strip():
        ql = q.strip().lower()
        scored: list[tuple[float, dict[str, Any]]] = []
        for r in filtered:
            raw_t = r.get("taxonomy")
            tax_d: dict[str, Any] = raw_t if isinstance(raw_t, dict) else {}
            best = max(
                _fuzzy_score(ql, str(r.get("common_name") or "")),
                _fuzzy_score(ql, str(r.get("scientific_name") or "")),
                _fuzzy_score(ql, r.get("local_name")),
                _fuzzy_score(ql, tax_d.get("family")),
                _fuzzy_score(ql, tax_d.get("genus")),
            )
            if best >= 0.48:
                scored.append((best, r))
        scored.sort(key=lambda pair: -pair[0])
        filtered = [r for _s, r in scored]
    elif sort == "newest":
        filtered.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    elif sort == "name_desc":
        filtered.sort(key=lambda r: str(r.get("common_name") or "").lower(), reverse=True)
    else:
        filtered.sort(key=lambda r: str(r.get("common_name") or "").lower())

    total = len(filtered)
    start = (page - 1) * page_size
    items = [
        _map_summary_row(r, settings.supabase_url).model_dump(mode="json")
        for r in filtered[start : start + page_size]
    ]
    return PaginatedResponse(data=items, pagination=build_pagination(page, page_size, total))


@router.get(
    "/plants/{plant_code}",
    response_model=APIResponse[dict[str, Any]],
    summary="Full approved public plant profile with section visibility config",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_plant_by_code(plant_code: str) -> APIResponse[dict[str, Any]]:
    row = _resolve_public_plant_row(plant_code)
    detail_res = await get_public_plant_detail(str(row["slug"]))
    return APIResponse(
        data={
            "permanent_code": row.get("permanent_code") or row.get("accession_code"),
            "section_visibility": _load_section_visibility(),
            "plant": detail_res.data.model_dump(mode="json"),
        }
    )


@router.get(
    "/plants/{plant_code}/related",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Transparent rule-based related plants (same family, genus, category, or origin)",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_related_public_plants(plant_code: str) -> APIResponse[list[dict[str, Any]]]:
    settings = get_settings()
    target = _resolve_public_plant_row(plant_code)
    target_id = str(target["id"])
    rows = _fetch_all_approved_public_rows()

    target_tax: dict[str, Any] = {}
    if target.get("taxonomy_id"):
        t_rows = (
            get_supabase_public()
            .table("plant_taxonomy")
            .select("family, genus")
            .eq("id", target["taxonomy_id"])
            .limit(1)
            .execute()
            .data
            or []
        )
        if t_rows:
            target_tax = t_rows[0]

    ranked: list[tuple[int, dict[str, Any]]] = []
    for r in rows:
        if str(r.get("id")) == target_id:
            continue
        score = 0
        raw_t = r.get("taxonomy")
        tax_r: dict[str, Any] = raw_t if isinstance(raw_t, dict) else {}
        if target_tax.get("genus") and tax_r.get("genus") == target_tax.get("genus"):
            score += 5
        if target_tax.get("family") and tax_r.get("family") == target_tax.get("family"):
            score += 4
        if r.get("category") == target.get("category"):
            score += 3
        if target.get("is_native") is not None and r.get("is_native") is target.get("is_native"):
            score += 1
        if target.get("habitat") and r.get("habitat") == target.get("habitat"):
            score += 2
        if score > 0:
            ranked.append((score, r))

    ranked.sort(key=lambda pair: (-pair[0], str(pair[1].get("common_name") or "")))
    out = [
        _map_summary_row(r, settings.supabase_url).model_dump(mode="json")
        for _s, r in ranked[:6]
    ]
    return APIResponse(data=out)


@router.get(
    "/plants/{plant_code}/gallery",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Approved public plant photographs (never exposes private drafts bucket)",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_plant_gallery(plant_code: str) -> APIResponse[list[dict[str, Any]]]:
    settings = get_settings()
    plant = _resolve_public_plant_row(plant_code)
    rows = (
        get_supabase_public()
        .table("plant_images")
        .select("id, storage_bucket, storage_path, alt_text, caption, is_primary, sort_order")
        .eq("plant_id", plant["id"])
        .eq("storage_bucket", "plant-images")
        .order("is_primary", desc=True)
        .order("sort_order")
        .execute()
        .data
        or []
    )
    items = [
        {
            "id": str(img["id"]),
            "public_url": _public_storage_url(
                settings.supabase_url, "plant-images", str(img.get("storage_path") or "")
            ),
            "alt_text": str(img.get("alt_text") or plant.get("common_name") or ""),
            "caption": img.get("caption"),
            "is_primary": bool(img.get("is_primary", False)),
        }
        for img in rows
    ]
    return APIResponse(data=items)


@router.get(
    "/plants/{plant_code}/preview",
    response_model=APIResponse[dict[str, Any]],
    summary="Authenticated role-checked public profile preview with missing-field audit",
)
async def preview_plant_profile(
    plant_code: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[dict[str, Any]]:
    client = get_supabase_admin()
    clean = plant_code.strip()
    rows = (
        client.table("plants")
        .select("*")
        .or_(f"permanent_code.eq.{clean},accession_code.eq.{clean},slug.eq.{clean},id.eq.{clean}")
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError("Plant record not found.", code="PLANT_NOT_FOUND")
    plant = rows[0]

    if user.role == "STUDENT" and str(plant.get("created_by") or "") != user.user_id:
        raise ForbiddenError(
            "Students can only preview their own plant records.", code="PREVIEW_DENIED"
        )

    missing_fields: list[str] = []
    for field_name, label in [
        ("summary", "Short Summary"),
        ("description", "General Description"),
        ("morphological_notes", "Botanical Characteristics"),
        ("ecological_notes", "Ecological Importance"),
        ("habitat", "Habitat"),
        ("native_region", "Native Region"),
        ("taxonomy_id", "Scientific Taxonomy Link"),
        ("location_id", "Campus Location Zone"),
    ]:
        val = plant.get(field_name)
        if not val or (isinstance(val, str) and not val.strip()):
            missing_fields.append(label)

    imgs = (
        client.table("plant_images")
        .select("id")
        .eq("plant_id", plant["id"])
        .eq("storage_bucket", "plant-images")
        .execute()
        .data
        or []
    )
    if not imgs:
        missing_fields.append("Approved Public Photograph")

    return APIResponse(
        data={
            "id": str(plant["id"]),
            "permanent_code": plant.get("permanent_code") or plant.get("accession_code"),
            "common_name": str(plant.get("common_name") or ""),
            "scientific_name": str(plant.get("scientific_name") or ""),
            "approval_status": str(plant.get("approval_status") or ""),
            "is_published": bool(plant.get("is_published", False)),
            "public_url_path": f"/p/{plant.get('permanent_code') or plant.get('accession_code')}",
            "missing_fields": missing_fields,
            "completeness_score": max(0, round(((9 - len(missing_fields)) / 9) * 100)),
        }
    )


@router.get(
    "/families",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="List botanical families with real approved plant counts & genera",
    dependencies=[Depends(rate_limit("public"))],
)
async def list_public_families() -> APIResponse[list[dict[str, Any]]]:
    cache = get_cache_service()
    cached = cache.get_json("public:families", "all")
    if isinstance(cached, list):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    rows = _fetch_all_approved_public_rows()
    by_fam: dict[str, dict[str, Any]] = {}
    for r in rows:
        raw_t = r.get("taxonomy")
        tax_f: dict[str, Any] = raw_t if isinstance(raw_t, dict) else {}
        fam = str(tax_f.get("family") or "").strip()
        if not fam:
            continue
        entry = by_fam.setdefault(
            fam,
            {"slug": _slugify(fam), "family": fam, "plant_count": 0, "genera": set()},
        )
        entry["plant_count"] += 1
        if tax_f.get("genus"):
            entry["genera"].add(str(tax_f["genus"]))

    out = [
        {
            "slug": v["slug"],
            "family": v["family"],
            "plant_count": v["plant_count"],
            "genera": sorted(v["genera"]),
        }
        for v in sorted(by_fam.values(), key=lambda x: x["family"].lower())
    ]
    cache.set_json("public:families", "all", out, ttl_seconds=600)
    return APIResponse(data=out)


@router.get(
    "/families/{slug}",
    response_model=APIResponse[dict[str, Any]],
    summary="Botanical family detail with matching approved public plants",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_family_detail(slug: str) -> APIResponse[dict[str, Any]]:
    cache = get_cache_service()
    target = slug.strip().lower()
    cached = cache.get_json("public:families", f"detail:{target}")
    if isinstance(cached, dict):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    settings = get_settings()
    rows = _fetch_all_approved_public_rows()
    matched: list[dict[str, Any]] = []
    for r in rows:
        raw_t = r.get("taxonomy")
        if isinstance(raw_t, dict) and _slugify(str(raw_t.get("family") or "")) == target:
            matched.append(r)
    if not matched:
        raise NotFoundError(f"Botanical family '{slug}' has no public records.", code="NOT_FOUND")
    first_tax = matched[0].get("taxonomy")
    family_name = str(first_tax.get("family") or "") if isinstance(first_tax, dict) else ""
    genera = sorted(
        {
            str(r["taxonomy"]["genus"])
            for r in matched
            if isinstance(r.get("taxonomy"), dict) and r["taxonomy"].get("genus")
        }
    )
    payload = {
        "slug": target,
        "family": family_name,
        "genera": genera,
        "plant_count": len(matched),
        "plants": [
            _map_summary_row(r, settings.supabase_url).model_dump(mode="json") for r in matched
        ],
    }
    cache.set_json("public:families", f"detail:{target}", payload, ttl_seconds=600)
    return APIResponse(data=payload, meta=ResponseMeta(cached=False))


@router.get(
    "/collections",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Dynamic botanical collections with real plant counts",
    dependencies=[Depends(rate_limit("public"))],
)
async def list_public_collections() -> APIResponse[list[dict[str, Any]]]:
    cache = get_cache_service()
    cached = cache.get_json("public:collections", "all")
    if isinstance(cached, list):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    rows = _fetch_all_approved_public_rows()
    out = [
        {
            "slug": col["slug"],
            "title": col["title"],
            "description": col["description"],
            "plant_count": len(_filter_collection_rows(col["slug"], rows)),
        }
        for col in _COLLECTIONS
    ]
    cache.set_json("public:collections", "all", out, ttl_seconds=600)
    return APIResponse(data=out, meta=ResponseMeta(cached=False))


@router.get(
    "/collections/{slug}",
    response_model=APIResponse[dict[str, Any]],
    summary="Dynamic collection plants",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_collection_detail(slug: str) -> APIResponse[dict[str, Any]]:
    meta = next((c for c in _COLLECTIONS if c["slug"] == slug), None)
    if not meta:
        raise NotFoundError(f"Collection '{slug}' not found.", code="COLLECTION_NOT_FOUND")
    cache = get_cache_service()
    cached = cache.get_json("public:collections", f"detail:{slug}")
    if isinstance(cached, dict):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    settings = get_settings()
    matched = _filter_collection_rows(slug, _fetch_all_approved_public_rows())
    payload = {
        **meta,
        "plant_count": len(matched),
        "plants": [
            _map_summary_row(r, settings.supabase_url).model_dump(mode="json") for r in matched
        ],
    }
    cache.set_json("public:collections", f"detail:{slug}", payload, ttl_seconds=600)
    return APIResponse(data=payload, meta=ResponseMeta(cached=False))


@router.get(
    "/glossary",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Searchable alphabetical botanical glossary",
    dependencies=[Depends(rate_limit("public"))],
)
async def list_public_glossary(
    q: str | None = Query(default=None, max_length=80),
) -> APIResponse[list[dict[str, Any]]]:
    cache = get_cache_service()
    cache_key = (q or "all").strip().lower()
    cached = cache.get_json("public:glossary", cache_key)
    if isinstance(cached, list):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    rows = list(
        get_supabase_public()
        .table("botanical_glossary")
        .select("id, slug, term, definition, category, related_terms")
        .eq("is_active", True)
        .order("term")
        .execute()
        .data
        or []
    )
    if q and q.strip():
        ql = q.strip().lower()
        rows = [
            r
            for r in rows
            if ql in str(r.get("term") or "").lower()
            or ql in str(r.get("definition") or "").lower()
            or ql in str(r.get("category") or "").lower()
        ]
    cache.set_json("public:glossary", cache_key, rows, ttl_seconds=600)
    return APIResponse(data=rows)


@router.get(
    "/glossary/{slug}",
    response_model=APIResponse[dict[str, Any]],
    summary="Single botanical glossary term detail",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_glossary_term(slug: str) -> APIResponse[dict[str, Any]]:
    clean = slug.strip().lower()
    cache = get_cache_service()
    cached = cache.get_json("public:glossary", f"term:{clean}")
    if isinstance(cached, dict):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    rows = (
        get_supabase_public()
        .table("botanical_glossary")
        .select("id, slug, term, definition, category, related_terms")
        .eq("slug", clean)
        .eq("is_active", True)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        raise NotFoundError(f"Glossary term '{slug}' not found.", code="GLOSSARY_NOT_FOUND")
    cache.set_json("public:glossary", f"term:{clean}", rows[0], ttl_seconds=600)
    return APIResponse(data=rows[0], meta=ResponseMeta(cached=False))


@router.get(
    "/map/plants",
    response_model=APIResponse[list[dict[str, Any]]],
    summary="Approved plants with verified stored GPS coordinates only",
    dependencies=[Depends(rate_limit("public"))],
)
async def list_public_map_plants() -> APIResponse[list[dict[str, Any]]]:
    cache = get_cache_service()
    cached = cache.get_json("public:map", "plants")
    if isinstance(cached, list):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))

    settings = get_settings()
    rows = (
        get_supabase_public()
        .table("plants")
        .select(
            "id, permanent_code, accession_code, slug, common_name, scientific_name, category, "
            "latitude, longitude, "
            "location:plant_locations(zone_code, zone_name, building_or_block), "
            "images:plant_images(storage_bucket, storage_path, is_primary, sort_order)"
        )
        .eq("approval_status", "APPROVED")
        .eq("is_published", True)
        .is_("deleted_at", "null")
        .not_.is_("latitude", "null")
        .not_.is_("longitude", "null")
        .execute()
        .data
        or []
    )
    out = []
    for r in rows:
        loc = r.get("location") if isinstance(r.get("location"), dict) else {}
        imgs = sorted(
            r.get("images") or [],
            key=lambda img: (not bool(img.get("is_primary")), int(img.get("sort_order", 0))),
        )
        thumb = (
            _public_storage_url(
                settings.supabase_url, "plant-images", str(imgs[0].get("storage_path") or "")
            )
            if imgs
            else None
        )
        out.append(
            {
                "id": str(r["id"]),
                "code": str(r.get("permanent_code") or r.get("accession_code") or ""),
                "slug": str(r.get("slug") or ""),
                "common_name": str(r.get("common_name") or ""),
                "scientific_name": str(r.get("scientific_name") or ""),
                "category": str(r.get("category") or "OTHER"),
                "latitude": float(r["latitude"]),
                "longitude": float(r["longitude"]),
                "zone_code": loc.get("zone_code"),
                "zone_name": loc.get("zone_name"),
                "building_or_block": loc.get("building_or_block"),
                "thumbnail_url": thumb,
            }
        )
    cache.set_json("public:map", "plants", out, ttl_seconds=300)
    return APIResponse(data=out, meta=ResponseMeta(cached=False))
