from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from typing import Any

from fastapi import APIRouter, Depends, Query

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.core.redis import get_cache_service, rate_limit
from app.core.responses import APIResponse, PaginatedResponse, ResponseMeta, build_pagination
from app.core.supabase import get_supabase_public
from app.models.schemas import (
    BiodiversityStats,
    CampusZoneOverview,
    CategoryOverview,
    HomepagePayload,
    PlantCategory,
    PlantFilterLocationOption,
    PlantFilterOptions,
    PlantImagePublic,
    PlantLocationPublic,
    PlantSortOption,
    PlantSuggestion,
    PlantTaxonomyPublic,
    PublicPlantDetail,
    PublicPlantSummary,
)

router = APIRouter(prefix="/plants", tags=["Plants (Public Catalog)"])

PLANT_CATEGORIES: list[PlantCategory] = [
    "TREE",
    "SHRUB",
    "HERB",
    "CLIMBER",
    "CREEPER",
    "FERN",
    "PALM",
    "AQUATIC",
    "SUCCULENT",
    "ORCHID",
    "GRASS",
    "MEDICINAL",
    "ORNAMENTAL",
    "OTHER",
]

CATEGORY_METADATA: dict[PlantCategory, tuple[str, str]] = {
    "TREE": ("trees", "Trees"),
    "SHRUB": ("shrubs", "Shrubs"),
    "HERB": ("herbs", "Herbs"),
    "CLIMBER": ("climbers", "Climbers"),
    "CREEPER": ("creepers", "Creepers"),
    "FERN": ("ferns", "Ferns"),
    "PALM": ("palms", "Palms"),
    "AQUATIC": ("aquatic", "Aquatic"),
    "SUCCULENT": ("succulents", "Succulents"),
    "ORCHID": ("orchids", "Orchids"),
    "GRASS": ("grasses", "Grasses"),
    "MEDICINAL": ("medicinal", "Medicinal"),
    "ORNAMENTAL": ("ornamental", "Ornamental"),
    "OTHER": ("other", "Other Flora"),
}

_PUBLIC_SUMMARY_SELECT = (
    "id, accession_code, slug, common_name, local_name, scientific_name, "
    "category, conservation_status, summary, is_native, is_flowering, "
    "habitat, uses_tags, is_featured, created_at, "
    "taxonomy:plant_taxonomy(family, genus), "
    "location:plant_locations(zone_code, zone_name), "
    "images:plant_images(storage_bucket, storage_path, is_primary, sort_order)"
)


def _public_storage_url(supabase_url: str | None, bucket: str, path: str) -> str | None:
    if not supabase_url or supabase_url.startswith("https://YOUR_"):
        return None
    base = supabase_url.rstrip("/")
    return f"{base}/storage/v1/object/public/{bucket}/{path.lstrip('/')}"


def _sanitize_search_term(raw: str) -> str:
    return raw.replace(",", " ").replace("(", " ").replace(")", " ").replace("%", "").strip()


def _extract_primary_image_url(row: dict[str, Any], supabase_url: str | None) -> str | None:
    images = sorted(
        row.get("images") or [],
        key=lambda img: (not bool(img.get("is_primary")), int(img.get("sort_order", 0))),
    )
    if not images:
        return None
    return _public_storage_url(
        supabase_url,
        images[0].get("storage_bucket", "plant-images"),
        images[0].get("storage_path", ""),
    )


def _map_summary_row(row: dict[str, Any], supabase_url: str | None) -> PublicPlantSummary:
    location = row.get("location") if isinstance(row.get("location"), dict) else None
    taxonomy = row.get("taxonomy") if isinstance(row.get("taxonomy"), dict) else None
    raw_uses = row.get("uses_tags")
    uses_list = [str(u) for u in raw_uses] if isinstance(raw_uses, list) else []
    return PublicPlantSummary(
        id=str(row["id"]),
        accession_code=str(row["accession_code"]),
        slug=str(row["slug"]),
        common_name=str(row["common_name"]),
        local_name=row.get("local_name"),
        scientific_name=str(row["scientific_name"]),
        category=row["category"],
        conservation_status=row.get("conservation_status", "UNKNOWN"),
        summary=row.get("summary"),
        primary_image_url=_extract_primary_image_url(row, supabase_url),
        location_name=location.get("zone_name") if location else None,
        location_code=location.get("zone_code") if location else None,
        family=taxonomy.get("family") if taxonomy else None,
        is_native=row.get("is_native"),
        is_flowering=row.get("is_flowering"),
        habitat=row.get("habitat"),
        uses_tags=uses_list,
        is_featured=bool(row.get("is_featured", False)),
    )


def _fetch_all_approved_public_rows() -> list[dict[str, Any]]:
    """Fetches approved, published, non-deleted plant rows via public anon RLS client."""
    client = get_supabase_public()
    response = (
        client.table("plants")
        .select(_PUBLIC_SUMMARY_SELECT)
        .eq("approval_status", "APPROVED")
        .eq("is_published", True)
        .is_("deleted_at", "null")
        .order("common_name")
        .limit(1000)
        .execute()
    )
    return list(response.data or [])


def _fuzzy_score(query_lower: str, text: str | None) -> float:
    if not text:
        return 0.0
    candidate = text.lower()
    if query_lower == candidate:
        return 1.0
    if candidate.startswith(query_lower):
        return 0.96
    if query_lower in candidate:
        return 0.90
    best_token = max(
        (SequenceMatcher(None, query_lower, tok).ratio() for tok in candidate.split()),
        default=0.0,
    )
    return max(SequenceMatcher(None, query_lower, candidate).ratio(), best_token)


def _matches_plant_query(row: dict[str, Any], query_lower: str) -> tuple[bool, str, float]:
    taxonomy = row.get("taxonomy") if isinstance(row.get("taxonomy"), dict) else {}
    fields: list[tuple[str, str | None]] = [
        ("common_name", row.get("common_name")),
        ("scientific_name", row.get("scientific_name")),
        ("local_name", row.get("local_name")),
        ("family", taxonomy.get("family") if taxonomy else None),
    ]
    best_score = 0.0
    best_field = "fuzzy"
    for field_name, value in fields:
        if not value:
            continue
        low = value.lower()
        if query_lower in low:
            score = 0.96 if low.startswith(query_lower) else 0.90
            if score > best_score:
                best_score = score
                best_field = field_name
        else:
            score = _fuzzy_score(query_lower, value)
            if score > best_score:
                best_score = score
                best_field = "fuzzy"
    threshold = 0.56 if len(query_lower) >= 4 else 0.72
    return best_score >= threshold, best_field, best_score


def _apply_filters_in_memory(
    rows: list[dict[str, Any]],
    *,
    search: str | None = None,
    category: PlantCategory | None = None,
    family: str | None = None,
    is_native: bool | None = None,
    is_flowering: bool | None = None,
    habitat: str | None = None,
    use: str | None = None,
    location_code: str | None = None,
    sort: PlantSortOption = "name_asc",
) -> list[dict[str, Any]]:
    filtered: list[tuple[float, dict[str, Any]]] = []
    q_clean = _sanitize_search_term(search or "").lower()
    fam_lower = family.strip().lower() if family else None
    hab_lower = habitat.strip().lower() if habitat else None
    use_lower = use.strip().lower() if use else None
    loc_lower = location_code.strip().lower() if location_code else None

    for row in rows:
        if category and row.get("category") != category:
            continue
        taxonomy = row.get("taxonomy") if isinstance(row.get("taxonomy"), dict) else {}
        location = row.get("location") if isinstance(row.get("location"), dict) else {}

        if fam_lower:
            row_fam = str(taxonomy.get("family") or "").lower() if taxonomy else ""
            if row_fam != fam_lower:
                continue
        if is_native is not None and row.get("is_native") is not is_native:
            continue
        if is_flowering is not None and row.get("is_flowering") is not is_flowering:
            continue
        if hab_lower:
            row_hab = str(row.get("habitat") or "").lower()
            if hab_lower not in row_hab:
                continue
        if use_lower:
            uses = [str(u).lower() for u in (row.get("uses_tags") or [])]
            med_text = str(row.get("medicinal_uses") or "").lower()
            if use_lower not in uses and use_lower not in med_text:
                continue
        if loc_lower:
            row_loc = str(location.get("zone_code") or "").lower() if location else ""
            if row_loc != loc_lower:
                continue

        if q_clean:
            matched, _, score = _matches_plant_query(row, q_clean)
            if not matched:
                continue
            filtered.append((score, row))
        else:
            filtered.append((1.0, row))

    if sort == "name_asc":
        filtered.sort(key=lambda pair: str(pair[1].get("common_name") or "").lower())
    elif sort == "name_desc":
        filtered.sort(key=lambda pair: str(pair[1].get("common_name") or "").lower(), reverse=True)
    elif sort == "scientific_asc":
        filtered.sort(key=lambda pair: str(pair[1].get("scientific_name") or "").lower())
    elif sort == "newest":
        filtered.sort(key=lambda pair: str(pair[1].get("created_at") or ""), reverse=True)
    elif sort == "featured":
        filtered.sort(
            key=lambda pair: (
                not bool(pair[1].get("is_featured", False)),
                str(pair[1].get("common_name") or "").lower(),
            )
        )

    if q_clean and sort == "name_asc":
        filtered.sort(key=lambda pair: (-pair[0], str(pair[1].get("common_name") or "").lower()))

    return [pair[1] for pair in filtered]


def _compute_stats(
    rows: list[dict[str, Any]], campus_zones_count: int
) -> BiodiversityStats:
    families: set[str] = set()
    genera: set[str] = set()
    categories: set[str] = set()
    native = 0
    flowering = 0
    for row in rows:
        categories.add(str(row.get("category")))
        tax = row.get("taxonomy") if isinstance(row.get("taxonomy"), dict) else None
        if tax:
            if tax.get("family"):
                families.add(str(tax["family"]).strip().lower())
            if tax.get("genus"):
                genera.add(str(tax["genus"]).strip().lower())
        if row.get("is_native") is True:
            native += 1
        if row.get("is_flowering") is True:
            flowering += 1
    return BiodiversityStats(
        total_plants=len(rows),
        total_families=len(families),
        total_genera=len(genera),
        active_categories=len(categories),
        native_species=native,
        flowering_species=flowering,
        campus_zones=campus_zones_count,
    )


def _compute_categories_overview(
    rows: list[dict[str, Any]], supabase_url: str | None
) -> list[CategoryOverview]:
    counts: dict[str, int] = {cat: 0 for cat in PLANT_CATEGORIES}
    samples: dict[str, str | None] = {cat: None for cat in PLANT_CATEGORIES}
    for row in rows:
        cat = str(row.get("category"))
        if cat in counts:
            counts[cat] += 1
            if samples[cat] is None:
                samples[cat] = _extract_primary_image_url(row, supabase_url)
    return [
        CategoryOverview(
            category=cat,
            slug=CATEGORY_METADATA[cat][0],
            label=CATEGORY_METADATA[cat][1],
            plant_count=counts[cat],
            sample_image_url=samples[cat],
        )
        for cat in PLANT_CATEGORIES
    ]


_IST = timezone(timedelta(hours=5, minutes=30))


def _today_ist() -> datetime:
    return datetime.now(_IST)


def _seconds_until_ist_midnight(max_ttl: int) -> int:
    now_ist = _today_ist()
    tomorrow = (now_ist + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    remaining = max(1, int((tomorrow - now_ist).total_seconds()))
    return min(remaining, max_ttl)


def _pick_plant_of_the_day(
    rows: list[dict[str, Any]], supabase_url: str | None
) -> PublicPlantSummary | None:
    if not rows:
        return None
    # Sort deterministically by stable plant ID so every midnight IST advances to the next plant
    ordered = sorted(
        rows,
        key=lambda r: str(r.get("id") or r.get("accession_code") or ""),
    )
    today_ist = _today_ist().date()
    day_index = today_ist.toordinal() % len(ordered)
    return _map_summary_row(ordered[day_index], supabase_url)


def _fetch_campus_zones(rows: list[dict[str, Any]]) -> list[CampusZoneOverview]:
    client = get_supabase_public()
    loc_response = (
        client.table("plant_locations")
        .select(
            "id, zone_code, zone_name, building_or_block, description, "
            "latitude, longitude, altitude_m"
        )
        .eq("is_public", True)
        .order("zone_name")
        .execute()
    )
    loc_rows = list(loc_response.data or [])
    counts_by_code: dict[str, int] = {}
    for plant_row in rows:
        loc = plant_row.get("location") if isinstance(plant_row.get("location"), dict) else None
        if loc and loc.get("zone_code"):
            code = str(loc["zone_code"])
            counts_by_code[code] = counts_by_code.get(code, 0) + 1

    return [
        CampusZoneOverview(
            id=str(loc["id"]),
            zone_code=str(loc["zone_code"]),
            zone_name=str(loc["zone_name"]),
            building_or_block=loc.get("building_or_block"),
            description=loc.get("description"),
            latitude=float(loc["latitude"]) if loc.get("latitude") is not None else None,
            longitude=float(loc["longitude"]) if loc.get("longitude") is not None else None,
            altitude_m=float(loc["altitude_m"]) if loc.get("altitude_m") is not None else None,
            plant_count=counts_by_code.get(str(loc["zone_code"]), 0),
        )
        for loc in loc_rows
    ]


@router.get(
    "/meta/site-config",
    response_model=APIResponse[dict[str, Any]],
    summary="Non-secret public website configuration managed by Super Admin",
)
async def get_public_site_config() -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    cache = get_cache_service()
    cached = cache.get_json("plants:site-config", "v1")
    if isinstance(cached, dict):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))
    client = get_supabase_public()
    rows = (
        client.table("website_configuration")
        .select(
            "public_title, homepage_announcement, about_content, contact_email, "
            "public_search_enabled, maintenance_mode, maintenance_message"
        )
        .eq("id", 1)
        .limit(1)
        .execute()
        .data
        or []
    )
    cfg = (
        rows[0]
        if rows
        else {
            "public_title": "AgnesFlora — St. Agnes College (Autonomous)",
            "public_search_enabled": True,
            "maintenance_mode": False,
        }
    )
    cache.set_json("plants:site-config", "v1", cfg, ttl_seconds=settings.cache_homepage_ttl_seconds)
    return APIResponse(data=cfg, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/categories",
    response_model=APIResponse[list[str]],
    summary="List canonical botanical plant categories",
)
async def list_categories() -> APIResponse[list[str]]:
    cache = get_cache_service()
    cached = cache.get_json("plants:categories", "list")
    if isinstance(cached, list):
        return APIResponse(data=cached, meta=ResponseMeta(cached=True))
    items = list(PLANT_CATEGORIES)
    cache.set_json("plants:categories", "list", items, ttl_seconds=600)
    return APIResponse(data=items, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/categories/overview",
    response_model=APIResponse[list[CategoryOverview]],
    summary="List botanical categories with approved plant counts and cover image",
    dependencies=[Depends(rate_limit("public"))],
)
async def list_categories_overview() -> APIResponse[list[CategoryOverview]]:
    settings = get_settings()
    cache = get_cache_service()
    cached = cache.get_json("plants:categories", "overview")
    if cached is not None:
        return APIResponse(
            data=[CategoryOverview.model_validate(item) for item in cached],
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    overview = _compute_categories_overview(rows, settings.supabase_url)
    cache.set_json(
        "plants:categories",
        "overview",
        [item.model_dump(mode="json") for item in overview],
        ttl_seconds=settings.cache_categories_ttl_seconds,
    )
    return APIResponse(data=overview, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/stats",
    response_model=APIResponse[BiodiversityStats],
    summary="Live approved campus biodiversity statistics",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_stats() -> APIResponse[BiodiversityStats]:
    settings = get_settings()
    cache = get_cache_service()
    cached = cache.get_json("plants:stats", "summary")
    if cached is not None:
        return APIResponse(
            data=BiodiversityStats.model_validate(cached),
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    zones = _fetch_campus_zones(rows)
    stats = _compute_stats(rows, len(zones))
    cache.set_json(
        "plants:stats",
        "summary",
        stats.model_dump(mode="json"),
        ttl_seconds=settings.cache_stats_ttl_seconds,
    )
    return APIResponse(data=stats, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/filters",
    response_model=APIResponse[PlantFilterOptions],
    summary="Available filter facets derived strictly from approved public records",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_filter_options() -> APIResponse[PlantFilterOptions]:
    settings = get_settings()
    cache = get_cache_service()
    cached = cache.get_json("plants:filters", "options")
    if cached is not None:
        return APIResponse(
            data=PlantFilterOptions.model_validate(cached),
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    zones = _fetch_campus_zones(rows)

    families: set[str] = set()
    habitats: set[str] = set()
    uses: set[str] = set()
    for row in rows:
        tax = row.get("taxonomy") if isinstance(row.get("taxonomy"), dict) else None
        if tax and tax.get("family"):
            families.add(str(tax["family"]).strip())
        if row.get("habitat"):
            habitats.add(str(row["habitat"]).strip())
        for tag in row.get("uses_tags") or []:
            if str(tag).strip():
                uses.add(str(tag).strip())

    options = PlantFilterOptions(
        categories=list(PLANT_CATEGORIES),
        families=sorted(families),
        habitats=sorted(habitats),
        uses=sorted(uses),
        locations=[
            PlantFilterLocationOption(zone_code=z.zone_code, zone_name=z.zone_name) for z in zones
        ],
    )
    cache.set_json(
        "plants:filters",
        "options",
        options.model_dump(mode="json"),
        ttl_seconds=settings.cache_categories_ttl_seconds,
    )
    return APIResponse(data=options, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/suggestions",
    response_model=APIResponse[list[PlantSuggestion]],
    summary="Instant typo-tolerant botanical search suggestions",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_search_suggestions(
    q: str = Query(min_length=1, max_length=80),
    limit: int = Query(default=8, ge=1, le=20),
) -> APIResponse[list[PlantSuggestion]]:
    settings = get_settings()
    cache = get_cache_service()
    normalized = _sanitize_search_term(q).lower()
    if not normalized:
        return APIResponse(data=[])

    cache_key = hashlib.sha256(f"{normalized}|{limit}".encode()).hexdigest()[:24]
    cached = cache.get_json("plants:suggestions", cache_key)
    if cached is not None:
        return APIResponse(
            data=[PlantSuggestion.model_validate(item) for item in cached],
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    scored: list[tuple[float, PlantSuggestion]] = []
    for row in rows:
        matched, field_name, score = _matches_plant_query(row, normalized)
        if not matched:
            continue
        tax = row.get("taxonomy") if isinstance(row.get("taxonomy"), dict) else None
        scored.append(
            (
                score,
                PlantSuggestion(
                    slug=str(row["slug"]),
                    common_name=str(row["common_name"]),
                    scientific_name=str(row["scientific_name"]),
                    local_name=row.get("local_name"),
                    family=tax.get("family") if tax else None,
                    category=row["category"],
                    match_type=field_name,  # type: ignore[arg-type]
                ),
            )
        )
    scored.sort(key=lambda pair: (-pair[0], pair[1].common_name.lower()))
    suggestions = [pair[1] for pair in scored[:limit]]

    cache.set_json(
        "plants:suggestions",
        cache_key,
        [item.model_dump(mode="json") for item in suggestions],
        ttl_seconds=settings.cache_suggestions_ttl_seconds,
    )
    return APIResponse(data=suggestions, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/featured",
    response_model=APIResponse[list[PublicPlantSummary]],
    summary="Featured approved campus plant collection",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_featured_plants(
    limit: int = Query(default=6, ge=1, le=24),
) -> APIResponse[list[PublicPlantSummary]]:
    settings = get_settings()
    cache = get_cache_service()
    cache_key = f"featured:{limit}"
    cached = cache.get_json("plants:featured", cache_key)
    if cached is not None:
        return APIResponse(
            data=[PublicPlantSummary.model_validate(item) for item in cached],
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    featured_rows = [row for row in rows if row.get("is_featured")]
    chosen = featured_rows[:limit] if featured_rows else rows[:limit]
    items = [_map_summary_row(row, settings.supabase_url) for row in chosen]

    cache.set_json(
        "plants:featured",
        cache_key,
        [item.model_dump(mode="json") for item in items],
        ttl_seconds=settings.cache_featured_ttl_seconds,
    )
    return APIResponse(data=items, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/plant-of-the-day",
    response_model=APIResponse[PublicPlantSummary | None],
    summary="Deterministic daily spotlight from approved campus flora",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_plant_of_the_day() -> APIResponse[PublicPlantSummary | None]:
    settings = get_settings()
    cache = get_cache_service()
    today_key = _today_ist().date().isoformat()
    cached = cache.get_json("plants:daily", today_key)
    if cached is not None:
        return APIResponse(
            data=PublicPlantSummary.model_validate(cached) if cached else None,
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    chosen = _pick_plant_of_the_day(rows, settings.supabase_url)
    if chosen is not None:
        cache.set_json(
            "plants:daily",
            today_key,
            chosen.model_dump(mode="json"),
            ttl_seconds=_seconds_until_ist_midnight(settings.cache_featured_ttl_seconds),
        )
    return APIResponse(data=chosen, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/locations",
    response_model=APIResponse[list[CampusZoneOverview]],
    summary="Public campus garden zones with actual stored coordinates and plant counts",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_campus_locations() -> APIResponse[list[CampusZoneOverview]]:
    settings = get_settings()
    cache = get_cache_service()
    cached = cache.get_json("plants:locations", "public")
    if cached is not None:
        return APIResponse(
            data=[CampusZoneOverview.model_validate(item) for item in cached],
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    zones = _fetch_campus_zones(rows)
    cache.set_json(
        "plants:locations",
        "public",
        [z.model_dump(mode="json") for z in zones],
        ttl_seconds=settings.cache_locations_ttl_seconds,
    )
    return APIResponse(data=zones, meta=ResponseMeta(cached=False))


@router.get(
    "/meta/homepage",
    response_model=APIResponse[HomepagePayload],
    summary="Aggregated homepage payload cached in Upstash Redis",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_homepage_data() -> APIResponse[HomepagePayload]:
    settings = get_settings()
    cache = get_cache_service()
    homepage_key = f"v2:{_today_ist().date().isoformat()}"
    cached = cache.get_json("plants:homepage", homepage_key)
    if cached is not None:
        return APIResponse(
            data=HomepagePayload.model_validate(cached),
            meta=ResponseMeta(cached=True),
        )

    rows = _fetch_all_approved_public_rows()
    zones = _fetch_campus_zones(rows)
    stats = _compute_stats(rows, len(zones))
    categories = _compute_categories_overview(rows, settings.supabase_url)
    featured_rows = [row for row in rows if row.get("is_featured")]
    chosen_featured = featured_rows[:6] if featured_rows else rows[:6]
    payload = HomepagePayload(
        stats=stats,
        categories=categories,
        featured_plants=[_map_summary_row(r, settings.supabase_url) for r in chosen_featured],
        plant_of_the_day=_pick_plant_of_the_day(rows, settings.supabase_url),
        campus_zones=zones,
        has_published_plants=len(rows) > 0,
    )
    cache.set_json(
        "plants:homepage",
        homepage_key,
        payload.model_dump(mode="json"),
        ttl_seconds=_seconds_until_ist_midnight(settings.cache_homepage_ttl_seconds),
    )
    return APIResponse(data=payload, meta=ResponseMeta(cached=False))


@router.get(
    "",
    response_model=PaginatedResponse[PublicPlantSummary],
    summary="Explore approved public campus plants with search, filters, and sorting",
    dependencies=[Depends(rate_limit("public"))],
)
async def list_public_plants(
    search: str | None = Query(default=None, max_length=120),
    category: PlantCategory | None = Query(default=None),
    family: str | None = Query(default=None, max_length=120),
    is_native: bool | None = Query(default=None),
    is_flowering: bool | None = Query(default=None),
    habitat: str | None = Query(default=None, max_length=120),
    use: str | None = Query(default=None, max_length=80),
    location_code: str | None = Query(default=None, max_length=32),
    sort: PlantSortOption = Query(default="name_asc"),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=12, ge=1, le=50),
) -> PaginatedResponse[PublicPlantSummary]:
    settings = get_settings()
    cache = get_cache_service()
    cache_key = hashlib.sha256(
        (
            f"q={search or ''}|c={category or ''}|fam={family or ''}|"
            f"nat={is_native}|flw={is_flowering}|hab={habitat or ''}|"
            f"use={use or ''}|loc={location_code or ''}|sort={sort}|p={page}|s={page_size}"
        ).encode()
    ).hexdigest()[:24]

    cached = cache.get_json("plants:list", cache_key)
    if cached is not None:
        return PaginatedResponse(
            data=[PublicPlantSummary.model_validate(item) for item in cached["data"]],
            pagination=cached["pagination"],
            meta=ResponseMeta(cached=True),
        )

    all_rows = _fetch_all_approved_public_rows()
    matched_rows = _apply_filters_in_memory(
        all_rows,
        search=search,
        category=category,
        family=family,
        is_native=is_native,
        is_flowering=is_flowering,
        habitat=habitat,
        use=use,
        location_code=location_code,
        sort=sort,
    )
    total = len(matched_rows)
    offset = (page - 1) * page_size
    page_rows = matched_rows[offset : offset + page_size]
    items = [_map_summary_row(row, settings.supabase_url) for row in page_rows]

    pagination = build_pagination(page=page, page_size=page_size, total_items=total)
    cache.set_json(
        "plants:list",
        cache_key,
        {
            "data": [item.model_dump(mode="json") for item in items],
            "pagination": pagination.model_dump(mode="json"),
        },
        ttl_seconds=settings.cache_plants_list_ttl_seconds,
    )
    return PaginatedResponse(data=items, pagination=pagination, meta=ResponseMeta(cached=False))


@router.get(
    "/{slug}",
    response_model=APIResponse[PublicPlantDetail],
    summary="Fetch full details for an approved public plant by slug",
    dependencies=[Depends(rate_limit("public"))],
)
async def get_public_plant_detail(slug: str) -> APIResponse[PublicPlantDetail]:
    settings = get_settings()
    cache = get_cache_service()

    cached = cache.get_json("plants:detail", slug)
    if cached is not None:
        return APIResponse(
            data=PublicPlantDetail.model_validate(cached),
            meta=ResponseMeta(cached=True),
        )

    client = get_supabase_public()
    response = (
        client.table("plants")
        .select(
            "id, accession_code, slug, common_name, local_name, scientific_name, category, "
            "conservation_status, summary, description, morphological_notes, ecological_notes, "
            "medicinal_uses, native_region, distribution, blooming_season, planted_year, "
            "latitude, longitude, is_native, is_flowering, habitat, uses_tags, is_featured, "
            "updated_at, "
            "taxonomy:plant_taxonomy("
            "id, family, genus, species, scientific_name, author_citation), "
            "location:plant_locations("
            "id, zone_code, zone_name, building_or_block, latitude, longitude), "
            "images:plant_images("
            "id, storage_bucket, storage_path, alt_text, caption, is_primary, sort_order)"
        )
        .eq("slug", slug)
        .eq("approval_status", "APPROVED")
        .eq("is_published", True)
        .is_("deleted_at", "null")
        .limit(1)
        .execute()
    )
    rows = response.data or []
    if not rows:
        raise NotFoundError(f"Approved plant '{slug}' was not found.", code="PLANT_NOT_FOUND")
    row = rows[0]

    raw_images = sorted(
        row.get("images") or [],
        key=lambda img: (not bool(img.get("is_primary")), int(img.get("sort_order", 0))),
    )
    images = [
        PlantImagePublic(
            id=str(img["id"]),
            storage_bucket=str(img["storage_bucket"]),
            storage_path=str(img["storage_path"]),
            public_url=_public_storage_url(
                settings.supabase_url, img["storage_bucket"], img["storage_path"]
            ),
            alt_text=str(img.get("alt_text") or ""),
            caption=img.get("caption"),
            is_primary=bool(img.get("is_primary", False)),
            sort_order=int(img.get("sort_order", 0)),
        )
        for img in raw_images
    ]
    tax_raw = row.get("taxonomy")
    loc_raw = row.get("location")
    raw_uses = row.get("uses_tags")
    uses_list = [str(u) for u in raw_uses] if isinstance(raw_uses, list) else []

    # Lookup active QR code if present.
    qr_code_value: str | None = None
    try:
        qr_res = (
            client.table("qr_codes")
            .select("code")
            .eq("plant_id", row["id"])
            .eq("is_active", True)
            .limit(1)
            .execute()
        )
        if qr_res.data:
            qr_code_value = str(qr_res.data[0]["code"])
    except Exception:
        qr_code_value = None

    # Fetch related approved plants (same category or family, excluding self).
    related_items: list[PublicPlantSummary] = []
    try:
        rel_res = (
            client.table("plants")
            .select(_PUBLIC_SUMMARY_SELECT)
            .eq("approval_status", "APPROVED")
            .eq("is_published", True)
            .is_("deleted_at", "null")
            .eq("category", row["category"])
            .neq("id", row["id"])
            .limit(4)
            .execute()
        )
        related_items = [
            _map_summary_row(r, settings.supabase_url) for r in (rel_res.data or [])
        ]
    except Exception:
        related_items = []

    detail = PublicPlantDetail(
        id=str(row["id"]),
        accession_code=str(row["accession_code"]),
        slug=str(row["slug"]),
        common_name=str(row["common_name"]),
        local_name=row.get("local_name"),
        scientific_name=str(row["scientific_name"]),
        category=row["category"],
        conservation_status=row.get("conservation_status", "UNKNOWN"),
        summary=row.get("summary"),
        description=row.get("description"),
        morphological_notes=row.get("morphological_notes"),
        ecological_notes=row.get("ecological_notes"),
        medicinal_uses=row.get("medicinal_uses"),
        native_region=row.get("native_region"),
        distribution=row.get("distribution"),
        blooming_season=row.get("blooming_season"),
        planted_year=row.get("planted_year"),
        latitude=float(row["latitude"]) if row.get("latitude") is not None else None,
        longitude=float(row["longitude"]) if row.get("longitude") is not None else None,
        primary_image_url=images[0].public_url if images else None,
        location_name=loc_raw.get("zone_name") if isinstance(loc_raw, dict) else None,
        location_code=loc_raw.get("zone_code") if isinstance(loc_raw, dict) else None,
        family=tax_raw.get("family") if isinstance(tax_raw, dict) else None,
        is_native=row.get("is_native"),
        is_flowering=row.get("is_flowering"),
        habitat=row.get("habitat"),
        uses_tags=uses_list,
        is_featured=bool(row.get("is_featured", False)),
        taxonomy=PlantTaxonomyPublic.model_validate(tax_raw) if isinstance(tax_raw, dict) else None,
        location=PlantLocationPublic.model_validate(loc_raw) if isinstance(loc_raw, dict) else None,
        images=images,
        qr_code=qr_code_value,
        related_plants=related_items,
        updated_at=row.get("updated_at"),
    )

    cache.set_json(
        "plants:detail",
        slug,
        detail.model_dump(mode="json"),
        ttl_seconds=settings.cache_plant_detail_ttl_seconds,
    )
    return APIResponse(data=detail, meta=ResponseMeta(cached=False))
