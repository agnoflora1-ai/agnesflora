from __future__ import annotations

import io
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.core.security import AuthenticatedUser
from app.services.botanical_ai.assistant import answer_botanical_question
from app.services.botanical_ai.data_quality import audit_plant_data_quality
from app.services.botanical_ai.image_quality import inspect_image_quality
from app.services.botanical_ai.model_registry import RawCandidate
from app.services.botanical_ai.smart_search import (
    execute_smart_search,
    interpret_natural_language_query,
)
from tests.conftest import make_hs256_token


def _make_png(width: int = 400, height: int = 400, bg: int = 128, textured: bool = True) -> bytes:
    img = Image.new("RGB", (width, height), (bg, bg, bg))
    if textured:
        draw = ImageDraw.Draw(img)
        for i in range(0, width, 16):
            draw.line([(i, 0), (i, height)], fill=(30, 110, 60), width=4)
            draw.line([(0, i), (width, i)], fill=(230, 240, 220), width=3)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_real_image_quality_validation_blur_dark_and_duplicates() -> None:
    # Invalid magic bytes rejected
    bad = inspect_image_quality(b"not-an-image")
    assert bad.ok is False
    assert bad.warnings[0].code == "INVALID_FORMAT"

    # Crisp textured image passes cleanly
    crisp_bytes = _make_png(500, 500, bg=130, textured=True)
    crisp = inspect_image_quality(crisp_bytes)
    assert crisp.ok is True
    assert crisp.mime_type == "image/png"
    assert crisp.sharpness_score > 12.0
    assert crisp.dhash is not None

    # Duplicate detection via dhash
    dup = inspect_image_quality(crisp_bytes, existing_dhashes={crisp.dhash})
    assert any(w.code == "DUPLICATE_IMAGE" for w in dup.warnings)

    # Flat dark tiny image flags LOW_RESOLUTION, VERY_BLURRY, TOO_DARK
    dark_blur = inspect_image_quality(_make_png(160, 160, bg=10, textured=False))
    codes = {w.code for w in dark_blur.warnings}
    assert "LOW_RESOLUTION" in codes
    assert "VERY_BLURRY" in codes
    assert "TOO_DARK" in codes


def test_smart_nl_search_and_grounded_assistant() -> None:
    filters, expl, _residual = interpret_natural_language_query(
        "Show me native flowering trees with medicinal uses"
    )
    assert filters["is_native"] is True
    assert filters["is_flowering"] is True
    assert expl

    plants: list[dict[str, Any]] = [
        {
            "id": "p-1",
            "accession_code": "AGF-0001",
            "slug": "neem-tree",
            "common_name": "Neem Tree",
            "scientific_name": "Azadirachta indica",
            "category": "TREE",
            "conservation_status": "LEAST_CONCERN",
            "is_native": True,
            "is_flowering": True,
            "uses_tags": ["medicinal"],
            "summary": "Medicinal shade tree.",
            "description": "Evergreen native medicinal tree.",
            "taxonomy": {"family": "Meliaceae", "genus": "Azadirachta"},
            "images": [],
        }
    ]
    res = execute_smart_search("Show me native flowering trees", plants, None)
    assert res["total_matches"] == 1
    assert res["items"][0]["accession_code"] == "AGF-0001"

    glossary = [
        {
            "slug": "pinnate",
            "term": "Pinnate",
            "category": "Leaf Morphology",
            "definition": "Leaflets arranged on both sides of a central axis.",
        }
    ]
    ans = answer_botanical_question(
        "What is a pinnate medicinal leaf?", glossary_rows=glossary, plant_rows=plants
    )
    assert "Pinnate" in ans["answer"]
    assert ans["safety_disclaimer"] is not None
    assert any(c["type"] == "GLOSSARY" for c in ans["citations"])

    miss = answer_botanical_question(
        "Zyxqwx nonexistence", glossary_rows=glossary, plant_rows=plants
    )
    assert "could not find" in miss["answer"].lower()
    assert miss["citations"] == []


def test_data_quality_engine_detects_missing_and_invalid_fields() -> None:
    plants = [
        {
            "id": "1",
            "permanent_code": "AGF-0001",
            "common_name": "Plant One",
            "scientific_name": "Ficus benghalensis",
            "taxonomy_id": None,
            "description": "",
            "latitude": 120.0,  # invalid > 90
            "longitude": 74.8,
        },
        {
            "id": "2",
            "permanent_code": "AGF-0002",
            "common_name": "Plant Two",
            "scientific_name": "Ficus benghalensis",
            "taxonomy_id": "t-1",
            "description": "Banyan specimen.",
            "latitude": 12.87,
            "longitude": 74.85,
        },
    ]
    issues = audit_plant_data_quality(plants, image_plant_ids={"2"})
    codes = {i["issue_code"] for i in issues}
    assert "MISSING_TAXONOMY" in codes
    assert "MISSING_PHOTO" in codes
    assert "MISSING_DESCRIPTION" in codes
    assert "INVALID_COORDINATES" in codes
    assert "DUPLICATE_SCIENTIFIC_NAME" in codes


def test_public_identify_honest_unavailable_and_configured_provider_matching(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 1. Default unconfigured state returns MODEL_UNAVAILABLE honestly (zero fake candidates)
    status_res = client.get("/api/v1/public/ai/status")
    assert status_res.status_code == 200
    assert status_res.json()["data"]["model_configured"] is False
    assert status_res.json()["data"]["visitor_images_retained"] is False

    png = _make_png(480, 480, textured=True)
    res_unavail = client.post(
        "/api/v1/public/ai/identify",
        files={"image": ("leaf.png", png, "image/png")},
        data={"organ": "leaf"},
    )
    assert res_unavail.status_code == 200
    body = res_unavail.json()["data"]
    assert body["outcome"] == "MODEL_UNAVAILABLE"
    assert body["candidates"] == []
    assert body["image_quality"]["ok"] is True

    # 2. Invalid non-image rejected cleanly
    bad_res = client.post(
        "/api/v1/public/ai/identify",
        files={"image": ("bad.jpg", b"hello world", "image/jpeg")},
        data={"organ": "auto"},
    )
    assert bad_res.status_code == 200
    assert bad_res.json()["data"]["outcome"] == "QUALITY_REJECTED"

    # 3. With a configured provider returning real candidates, classify outcome honestly
    class _StubProvider:
        name = "test_onnx"
        is_configured = True

        async def identify(
            self, _img: bytes, _mime: str, _organ: str
        ) -> list[RawCandidate]:
            return [
                RawCandidate(
                    scientific_name="Mangifera indica",
                    common_name="Mango",
                    family="Anacardiaceae",
                    raw_score=0.84,
                    explanation="Leaf venation similarity.",
                )
            ]

    monkeypatch.setattr(
        "app.services.botanical_ai.identification_service.get_identification_provider",
        lambda _s=None: _StubProvider(),
    )
    res_hit = client.post(
        "/api/v1/public/ai/identify",
        files={"image": ("mango.png", png, "image/png")},
        data={"organ": "leaf"},
    )
    assert res_hit.status_code == 200
    hit_body = res_hit.json()["data"]
    assert hit_body["outcome"] == "HIGH_CONFIDENCE"
    assert hit_body["candidates"][0]["scientific_name"] == "Mangifera indica"
    assert hit_body["candidates"][0]["matched_plant"] is None  # no fake campus match!


def test_ai_rbac_blocks_students_from_teacher_and_admin_endpoints(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="s1")
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: AuthenticatedUser(
            user_id="student-1",
            email="s@stagnescollege.edu.in",
            full_name="Student",
            role="STUDENT",
            token_exp=token_exp,
        ),
    )
    assert (
        client.get(
            "/api/v1/teacher/ai/verification-assistance",
            headers={"Authorization": f"Bearer {token}"},
        ).status_code
        == 403
    )
    assert (
        client.get(
            "/api/v1/admin/ai/analytics",
            headers={"Authorization": f"Bearer {token}"},
        ).status_code
        == 403
    )
