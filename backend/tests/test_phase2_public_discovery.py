from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.redis import CacheService, invalidate_public_catalog_cache
from app.core.security import AuthenticatedUser
from tests.conftest import make_hs256_token

_FIXTURE_PLANTS: list[dict[str, Any]] = [
    {
        "id": "p-1",
        "accession_code": "SAC-NEEM-001",
        "slug": "neem-tree",
        "common_name": "Neem",
        "local_name": "Bevu",
        "scientific_name": "Azadirachta indica",
        "category": "MEDICINAL",
        "conservation_status": "LEAST_CONCERN",
        "summary": "Medicinal shade tree.",
        "is_native": True,
        "is_flowering": True,
        "habitat": "Open Courtyard",
        "uses_tags": ["medicinal", "shade"],
        "is_featured": True,
        "created_at": "2026-01-01T00:00:00Z",
        "taxonomy": {"family": "Meliaceae", "genus": "Azadirachta"},
        "location": {"zone_code": "Z-MAIN", "zone_name": "Main Courtyard"},
        "images": [],
    },
    {
        "id": "p-2",
        "accession_code": "SAC-HIB-002",
        "slug": "red-hibiscus",
        "common_name": "Hibiscus",
        "local_name": "Dasavala",
        "scientific_name": "Hibiscus rosa-sinensis",
        "category": "SHRUB",
        "conservation_status": "CULTIVATED",
        "summary": "Vibrant flowering shrub.",
        "is_native": False,
        "is_flowering": True,
        "habitat": "Garden Border",
        "uses_tags": ["ornamental", "pollinator"],
        "is_featured": False,
        "created_at": "2026-01-02T00:00:00Z",
        "taxonomy": {"family": "Malvaceae", "genus": "Hibiscus"},
        "location": {"zone_code": "Z-BIO", "zone_name": "Botany Garden"},
        "images": [],
    },
    {
        "id": "p-3",
        "accession_code": "SAC-FERN-003",
        "slug": "boston-fern",
        "common_name": "Boston Fern",
        "local_name": None,
        "scientific_name": "Nephrolepis exaltata",
        "category": "FERN",
        "conservation_status": "CULTIVATED",
        "summary": "Shaded ornamental fern.",
        "is_native": False,
        "is_flowering": False,
        "habitat": "Shaded Veranda",
        "uses_tags": ["ornamental"],
        "is_featured": False,
        "created_at": "2026-01-03T00:00:00Z",
        "taxonomy": {"family": "Nephrolepidaceae", "genus": "Nephrolepis"},
        "location": {"zone_code": "Z-BIO", "zone_name": "Botany Garden"},
        "images": [],
    },
]

_FIXTURE_ZONES: list[dict[str, Any]] = [
    {
        "id": "loc-1",
        "zone_code": "Z-MAIN",
        "zone_name": "Main Courtyard",
        "building_or_block": "Main Block",
        "description": "Central shade avenue.",
        "latitude": 12.8781,
        "longitude": 74.8555,
        "altitude_m": 22.0,
    },
    {
        "id": "loc-2",
        "zone_code": "Z-BIO",
        "zone_name": "Botany Garden",
        "building_or_block": "Science Block",
        "description": "Teaching conservatory.",
        "latitude": None,
        "longitude": None,
        "altitude_m": None,
    },
]


class _BrokenRedis:
    """Simulates Redis outage to verify graceful DB fallback."""

    def get(self, _key: str):
        raise RuntimeError("Redis timeout")

    def set(self, _key: str, _value: str, ex: int | None = None):
        raise RuntimeError("Redis write failure")

    def delete(self, *_keys: str):
        raise RuntimeError("Redis delete failure")

    def scan(self, cursor: int = 0, match: str = "*", count: int = 100):
        raise RuntimeError("Redis scan failure")

    def incr(self, _key: str) -> int:
        raise RuntimeError("Redis incr failure")

    def expire(self, _key: str, _seconds: int) -> bool:
        raise RuntimeError("Redis expire failure")

    def ping(self) -> bool:
        raise RuntimeError("Redis down")


def _patch_public_data(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "app.api.v1.routes.plants._fetch_all_approved_public_rows",
        lambda: list(_FIXTURE_PLANTS),
    )

    class _FakeTable:
        def select(self, *_a, **_kw):
            return self

        def eq(self, *_a, **_kw):
            return self

        def order(self, *_a, **_kw):
            return self

        def execute(self):
            return type("Resp", (), {"data": list(_FIXTURE_ZONES)})()

    class _FakeClient:
        def table(self, _name: str):
            return _FakeTable()

    monkeypatch.setattr("app.api.v1.routes.plants.get_supabase_public", lambda: _FakeClient())


def test_phase2_openapi_registers_all_discovery_routes(client: TestClient) -> None:
    paths = set(client.get("/api/v1/openapi.json").json()["paths"].keys())
    required = [
        "/api/v1/plants/meta/homepage",
        "/api/v1/plants/meta/stats",
        "/api/v1/plants/meta/categories/overview",
        "/api/v1/plants/meta/filters",
        "/api/v1/plants/meta/suggestions",
        "/api/v1/plants/meta/featured",
        "/api/v1/plants/meta/plant-of-the-day",
        "/api/v1/plants/meta/locations",
        "/api/v1/admin/cache/invalidate-public",
    ]
    for path in required:
        assert path in paths, f"Missing route: {path}"


def test_simultaneous_filters_and_sorting(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _patch_public_data(monkeypatch)

    # Filter native + flowering
    res = client.get("/api/v1/plants?is_native=true&is_flowering=true")
    assert res.status_code == 200
    items = res.json()["data"]
    assert len(items) == 1
    assert items[0]["slug"] == "neem-tree"

    # Filter non-flowering + location Z-BIO
    res2 = client.get("/api/v1/plants?is_flowering=false&location_code=Z-BIO")
    assert res2.status_code == 200
    assert [i["slug"] for i in res2.json()["data"]] == ["boston-fern"]

    # Filter family + use tag
    res3 = client.get("/api/v1/plants?family=Malvaceae&use=ornamental")
    assert res3.status_code == 200
    assert [i["slug"] for i in res3.json()["data"]] == ["red-hibiscus"]

    # Sort descending by name
    res4 = client.get("/api/v1/plants?sort=name_desc")
    assert res4.status_code == 200
    assert [i["common_name"] for i in res4.json()["data"]] == ["Neem", "Hibiscus", "Boston Fern"]


def test_typo_tolerant_search_and_suggestions(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _patch_public_data(monkeypatch)

    # Minor typo for "Hibiscus"
    res = client.get("/api/v1/plants?search=hibscus")
    assert res.status_code == 200
    assert res.json()["data"][0]["slug"] == "red-hibiscus"

    # Search by regional name
    res_local = client.get("/api/v1/plants?search=Dasavala")
    assert res_local.status_code == 200
    assert res_local.json()["data"][0]["slug"] == "red-hibiscus"

    # Suggestions by family
    sug = client.get("/api/v1/plants/meta/suggestions?q=Meliaceae")
    assert sug.status_code == 200
    assert sug.json()["data"][0]["slug"] == "neem-tree"
    assert sug.json()["data"][0]["match_type"] == "family"


def test_homepage_stats_categories_and_locations_do_not_fabricate_coords(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _patch_public_data(monkeypatch)

    home = client.get("/api/v1/plants/meta/homepage")
    assert home.status_code == 200
    data = home.json()["data"]
    assert data["has_published_plants"] is True
    assert data["stats"]["total_plants"] == 3
    assert data["stats"]["total_families"] == 3
    assert data["stats"]["native_species"] == 1
    assert data["stats"]["flowering_species"] == 2
    assert data["stats"]["campus_zones"] == 2
    assert data["featured_plants"][0]["slug"] == "neem-tree"
    assert data["plant_of_the_day"] is not None

    # Verify zone without stored coordinates stays null (never fabricated!)
    bio_zone = next(z for z in data["campus_zones"] if z["zone_code"] == "Z-BIO")
    assert bio_zone["latitude"] is None
    assert bio_zone["longitude"] is None
    assert bio_zone["plant_count"] == 2


def test_redis_outage_falls_back_gracefully_to_database(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _patch_public_data(monkeypatch)
    monkeypatch.setattr(
        "app.api.v1.routes.plants.get_cache_service",
        lambda: CacheService(_BrokenRedis()),  # type: ignore[arg-type]
    )

    res = client.get("/api/v1/plants/meta/homepage")
    assert res.status_code == 200
    assert res.json()["meta"]["cached"] is False
    assert res.json()["data"]["stats"]["total_plants"] == 3


def test_invalidate_public_cache_requires_super_admin(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="admin-1")

    def fake_student(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id,
            email="student@stagnescollege.edu.in",
            full_name="Student",
            role="STUDENT",
            token_exp=token_exp,
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_student)
    denied = client.post(
        "/api/v1/admin/cache/invalidate-public",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert denied.status_code == 403

    def fake_admin(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id,
            email="admin@stagnescollege.edu.in",
            full_name="Super Admin",
            role="SUPER_ADMIN",
            token_exp=token_exp,
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_admin)
    allowed = client.post(
        "/api/v1/admin/cache/invalidate-public",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert allowed.status_code == 200
    assert "namespaces" in allowed.json()["data"]
    assert invalidate_public_catalog_cache(CacheService(None))["plants:homepage"] == 0
