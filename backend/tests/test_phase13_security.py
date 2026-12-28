from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api.v1.routes.security import (
    LoadTestRequest,
    _dispatch_load_test_job,
    _github_actions_configured,
    _is_staging_origin,
)
from app.core.config import Settings
from app.core.redis import CacheService
from app.core.security import AuthenticatedUser
from tests.conftest import make_hs256_token


def test_security_overview_requires_super_admin(client: TestClient) -> None:
    response = client.get("/api/v1/admin/security/overview")
    assert response.status_code == 401


def test_security_overview_denies_student(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="phase13-student")

    def fake_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id, email="student@example.com", full_name="Student", role="STUDENT"
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_profile)
    response = client.get(
        "/api/v1/admin/security/overview",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 403


def test_load_test_rejects_arbitrary_target_url(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="phase13-admin")

    def fake_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id, email="admin@example.com", full_name="Admin", role="SUPER_ADMIN"
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_profile)
    response = client.post(
        "/api/v1/admin/security/load-tests",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "environment_id": "staging-api",
            "target_url": "https://agnesflora.example.com/api/v1/health",
            "profile": "SMOKE",
        },
    )
    assert response.status_code == 422


def test_load_test_defaults_fit_smoke_budget() -> None:
    request = LoadTestRequest(environment_id="staging-api")
    assert request.profile == "SMOKE"
    assert request.max_request_count <= request.request_rate * request.duration_seconds


def test_github_actions_runner_requires_repository_dispatch_configuration() -> None:
    assert _github_actions_configured(Settings()) is False
    assert _github_actions_configured(
        Settings(
            load_test_github_repository="agnoflora1-ai/agnesflora",
            load_test_github_token="github-token",
        )
    ) is True
    assert _github_actions_configured(
        Settings(
            load_test_github_repository="https://github.com/agnoflora1-ai/agnesflora",
            load_test_github_token="github-token",
        )
    ) is False


@pytest.mark.parametrize("response_status", [200, 201, 202, 204])
def test_github_actions_dispatch_accepts_success_and_uses_job_id_input(
    monkeypatch: pytest.MonkeyPatch,
    response_status: int,
) -> None:
    settings = Settings(
        load_test_github_repository="agnoflora1-ai/agnesflora",
        load_test_github_token="github-token",
    )
    captured: dict[str, object] = {}

    def fake_post(url: str, **kwargs: object) -> object:
        captured["url"] = url
        captured.update(kwargs)
        return type("Response", (), {"status_code": response_status})()

    monkeypatch.setattr("app.api.v1.routes.security.httpx.post", fake_post)
    _dispatch_load_test_job(settings, "authorized-job-id")

    assert captured["url"] == (
        "https://api.github.com/repos/agnoflora1-ai/agnesflora/"
        "actions/workflows/load-test-worker.yml/dispatches"
    )
    assert captured["json"] == {
        "ref": "main",
        "inputs": {"job_id": "authorized-job-id"},
    }


@pytest.mark.parametrize(
    "target",
    [
        "https://agnesflora.example.com",
        "http://staging-api.example.com",
        "https://staging-api.example.com/admin",
        "https://user:pass@staging-api.example.com",
    ],
)
def test_staging_target_must_be_https_credential_free_origin(target: str) -> None:
    assert _is_staging_origin(target) is False


def test_recovery_profile_is_health_only_for_api() -> None:
    with pytest.raises(ValueError, match="Recovery"):
        LoadTestRequest(
            environment_id="staging-api",
            profile="RECOVERY",
            scenario="PUBLIC_READ_ONLY",
            virtual_users=2,
            request_rate=1,
            duration_seconds=30,
            ramp_up_seconds=5,
            max_request_count=20,
        )


def test_load_test_creation_is_disabled_by_default(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="phase13-admin")

    def fake_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id, email="admin@example.com", full_name="Admin", role="SUPER_ADMIN"
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_profile)
    monkeypatch.setattr(
        "app.api.v1.routes.security.get_settings",
        lambda: Settings(load_testing_enabled=False),
    )
    response = client.post(
        "/api/v1/admin/security/load-tests",
        headers={"Authorization": f"Bearer {token}"},
        json={"environment_id": "staging-api"},
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "LOAD_TESTING_DISABLED"


def test_redis_unavailable_uses_bounded_local_fallback() -> None:
    cache = CacheService(None)
    for _ in range(12):
        allowed, _ = cache.check_rate_limit("public", "203.0.113.10", 10, 60)
    assert allowed is False
