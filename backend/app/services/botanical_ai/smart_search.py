from __future__ import annotations

import re
from typing import Any

from app.api.v1.routes.plants import _fuzzy_score, _map_summary_row

_STOPWORDS = {
    "show",
    "me",
    "find",
    "list",
    "search",
    "plants",
    "plant",
    "with",
    "that",
    "have",
    "on",
    "campus",
    "the",
    "a",
    "an",
    "in",
    "of",
    "for",
    "and",
    "are",
    "which",
    "what",
}


def interpret_natural_language_query(query: str) -> tuple[dict[str, Any], list[str], str]:
    """Deterministically translate natural-language botanical queries into structured filters."""
    ql = query.strip().lower()
    filters: dict[str, Any] = {}
    explanations: list[str] = []

    if re.search(r"\bnative\b|\bindigenous\b", ql):
        filters["is_native"] = True
        explanations.append("Origin = Native")
    elif re.search(r"\bexotic\b|\bintroduced\b", ql):
        filters["is_native"] = False
        explanations.append("Origin = Exotic")

    if re.search(r"\bflowering\b|\bflower(?:s)?\b|\bbloom(?:ing)?\b", ql):
        filters["is_flowering"] = True
        explanations.append("Flowering = Yes")

    category_patterns = [
        (r"\btree(?:s)?\b", "TREE", "Category = Tree"),
        (r"\bshrub(?:s)?\b", "SHRUB", "Category = Shrub"),
        (r"\bherb(?:s)?\b", "HERB", "Category = Herb"),
        (r"\bclimber(?:s)?\b|\bvine(?:s)?\b", "CLIMBER", "Category = Climber"),
        (r"\bfern(?:s)?\b", "FERN", "Category = Fern"),
        (r"\bpalm(?:s)?\b", "PALM", "Category = Palm"),
        (r"\borchid(?:s)?\b", "ORCHID", "Category = Orchid"),
        (r"\bsucculent(?:s)?\b", "SUCCULENT", "Category = Succulent"),
        (r"\bmedicinal\b", "MEDICINAL", "Use / Category = Medicinal"),
        (r"\bornamental\b", "ORNAMENTAL", "Use / Category = Ornamental"),
    ]
    for pattern, cat, label in category_patterns:
        if re.search(pattern, ql):
            if cat in ("MEDICINAL", "ORNAMENTAL"):
                filters["use"] = cat.lower()
            else:
                filters["category"] = cat
            explanations.append(label)
            break

    if re.search(r"\bshade\b|\bshaded\b", ql):
        filters["habitat"] = "shade"
        explanations.append("Habitat mentions shade")

    tokens = [
        t
        for t in re.findall(r"[a-z]{3,}", ql)
        if t not in _STOPWORDS
        and t
        not in {
            "native",
            "exotic",
            "flowering",
            "flower",
            "flowers",
            "tree",
            "trees",
            "shrub",
            "shrubs",
            "herb",
            "herbs",
            "climber",
            "climbers",
            "fern",
            "ferns",
            "palm",
            "palms",
            "orchid",
            "orchids",
            "succulent",
            "succulents",
            "medicinal",
            "ornamental",
            "shaded",
            "shade",
        }
    ]
    residual = " ".join(tokens).strip()
    return filters, explanations, residual


def execute_smart_search(
    query: str,
    rows: list[dict[str, Any]],
    supabase_url: str | None,
    *,
    limit: int = 24,
) -> dict[str, Any]:
    """Hybrid NL filter interpreter + fuzzy text search against approved records only."""
    filters, explanations, residual = interpret_natural_language_query(query)
    used_fallback = False

    def _matches(r: dict[str, Any]) -> bool:
        if "is_native" in filters and r.get("is_native") is not filters["is_native"]:
            return False
        if "is_flowering" in filters and r.get("is_flowering") is not filters["is_flowering"]:
            return False
        if "category" in filters and str(r.get("category") or "") != filters["category"]:
            return False
        if "use" in filters:
            u = str(filters["use"]).lower()
            tags = [str(t).lower() for t in (r.get("uses_tags") or [])]
            if str(r.get("category") or "").lower() != u and u not in tags:
                return False
        if "habitat" in filters:
            h = str(filters["habitat"]).lower()
            hay = f"{r.get('habitat') or ''} {r.get('description') or ''}".lower()
            if h not in hay:
                return False
        return True

    matched = [r for r in rows if _matches(r)]
    search_term = residual or ("" if filters else query.strip())

    if search_term:
        ql = search_term.lower()
        scored: list[tuple[float, dict[str, Any]]] = []
        for r in matched:
            raw_t = r.get("taxonomy")
            tax: dict[str, Any] = raw_t if isinstance(raw_t, dict) else {}
            score = max(
                _fuzzy_score(ql, str(r.get("common_name") or "")),
                _fuzzy_score(ql, str(r.get("scientific_name") or "")),
                _fuzzy_score(ql, r.get("local_name")),
                _fuzzy_score(ql, tax.get("family")),
                _fuzzy_score(ql, tax.get("genus")),
            )
            if ql in str(r.get("description") or "").lower():
                score = max(score, 0.72)
            if score >= 0.48:
                scored.append((score, r))
        scored.sort(key=lambda pair: -pair[0])
        matched = [r for _s, r in scored]

    # Graceful fallback to plain full-query fuzzy search if structured filters returned 0
    if not matched and filters and query.strip():
        used_fallback = True
        ql = query.strip().lower()
        scored_fb: list[tuple[float, dict[str, Any]]] = []
        for r in rows:
            sc = max(
                _fuzzy_score(ql, str(r.get("common_name") or "")),
                _fuzzy_score(ql, str(r.get("scientific_name") or "")),
            )
            if sc >= 0.46:
                scored_fb.append((sc, r))
        scored_fb.sort(key=lambda pair: -pair[0])
        matched = [r for _s, r in scored_fb]

    return {
        "query": query.strip(),
        "interpreted_filters": filters,
        "filter_explanations": explanations,
        "used_fallback": used_fallback,
        "total_matches": len(matched),
        "items": [
            _map_summary_row(r, supabase_url).model_dump(mode="json") for r in matched[:limit]
        ],
    }
