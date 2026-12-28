from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
from app.core.redis import CacheService
from tests.conftest import make_hs256_token


def test_security_overview_requires_super_admin(client: TestClient) -> None:
    response = client.get("/api/v1/admin/security/overview")
    assert response.status_code == 401


def test_security_overview_denies_student(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    token = make_hs256_token(sub="phase13-student")

    def fake_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(user_id=user_id, email="student@example.com", full_name="Student", role="STUDENT")

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_profile)
    response = client.get(
        "/api/v1/admin/security/overview",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 403


def test_load_test_rejects_production_target(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    token = make_hs256_token(sub="phase13-admin")

    def fake_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(user_id=user_id, email="admin@example.com", full_name="Admin", role="SUPER_ADMIN")

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_profile)
    response = client.post(
        "/api/v1/admin/security/load-tests",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "target_url": "https://agnesflora.example.com/api/v1/health",
            "profile": "SMOKE",
            "virtual_users": 5,
            "duration_seconds": 30,
            "ramp_up_seconds": 10,
            "request_rate": 5,
            "max_request_count": 300,
        },
    )
    assert response.status_code == 403


def test_redis_unavailable_uses_bounded_local_fallback() -> None:
    cache = CacheService(None)
    for _ in range(12):
        allowed, _ = cache.check_rate_limit("public", "203.0.113.10", 10, 60)
    assert allowed is False
