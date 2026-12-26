from __future__ import annotations

import re
from typing import Any

from app.services.botanical_ai.smart_search import execute_smart_search

_MEDICAL_SAFETY_RE = re.compile(
    r"\b(cure|treat|dosage|medicine|medicinal|toxic|poison|edible|eat|drink|remedy|disease)\b",
    re.IGNORECASE,
)

SAFETY_DISCLAIMER = (
    "Safety Notice: AgnesFlora provides educational botanical information only—never medical "
    "advice, dosage instructions, or edibility guarantees. Do not consume unidentified plants."
)


def answer_botanical_question(
    question: str,
    *,
    glossary_rows: list[dict[str, Any]],
    plant_rows: list[dict[str, Any]],
    supabase_url: str | None = None,
) -> dict[str, Any]:
    """Grounded retrieval Q&A strictly citing approved AgnesFlora plants and glossary terms."""
    q_clean = question.strip()
    ql = q_clean.lower()
    tokens = {t for t in re.findall(r"[a-z]{3,}", ql) if t not in {"what", "which", "explain"}}

    citations: list[dict[str, str]] = []
    answer_parts: list[str] = []

    # 1. Match verified glossary entries
    matched_glossary: list[dict[str, Any]] = []
    for g in glossary_rows:
        term = str(g.get("term") or "")
        defn = str(g.get("definition") or "")
        if (
            term.lower() in ql
            or any(tok == term.lower() for tok in tokens)
            or (tokens and sum(1 for tok in tokens if tok in defn.lower()) >= 2)
        ):
            matched_glossary.append(g)

    for g in matched_glossary[:3]:
        answer_parts.append(f"**{g['term']}** ({g.get('category', 'Botany')}): {g['definition']}")
        citations.append(
            {
                "type": "GLOSSARY",
                "title": str(g["term"]),
                "href": f"/glossary/{g['slug']}",
                "snippet": str(g["definition"])[:140],
            }
        )

    # 2. Match approved AgnesFlora campus plants via smart search
    search_res = execute_smart_search(q_clean, plant_rows, supabase_url, limit=4)
    if search_res["items"]:
        names = [
            f"{p['common_name']} (*{p['scientific_name']}*, {p['accession_code']})"
            for p in search_res["items"]
        ]
        answer_parts.append(
            "Approved St. Agnes College records matching your question: " + "; ".join(names) + "."
        )
        for p in search_res["items"]:
            citations.append(
                {
                    "type": "PLANT",
                    "title": f"{p['common_name']} ({p['accession_code']})",
                    "href": f"/p/{p['accession_code']}",
                    "snippet": str(p.get("summary") or p["scientific_name"])[:140],
                }
            )

    if not answer_parts:
        answer = (
            "I could not find an approved campus plant record or glossary definition matching "
            "that question. Try asking about botanical terms (e.g., pinnate, opposite, native, "
            "inflorescence) or searching the catalog at /explore."
        )
    else:
        answer = "\n\n".join(answer_parts)

    safety = SAFETY_DISCLAIMER if _MEDICAL_SAFETY_RE.search(ql) else None
    return {
        "question": q_clean,
        "answer": answer,
        "mode": "GROUNDED_RETRIEVAL",
        "safety_disclaimer": safety,
        "citations": citations,
    }
