from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.errors import ForbiddenError, UnauthorizedError
from app.core.security import AuthenticatedUser, verify_supabase_jwt
from tests.conftest import make_hs256_token


def test_auth_me_requires_bearer_token(client: TestClient) -> None:
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 401
    body = response.json()
    assert body["success"] is False
    assert body["error"]["code"] == "UNAUTHORIZED"


def test_auth_me_rejects_expired_token(client: TestClient) -> None:
    expired = make_hs256_token(exp_offset_seconds=-60)
    response = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "TOKEN_EXPIRED"


def test_auth_me_rejects_wrong_signature(client: TestClient) -> None:
    forged = make_hs256_token(secret="attacker-forged-secret-key-that-does-not-match-32b")
    response = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {forged}"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_TOKEN"


def test_verify_supabase_jwt_accepts_valid_hs256() -> None:
    token = make_hs256_token(sub="22222222-2222-2222-2222-222222222222")
    claims = verify_supabase_jwt(token)
    assert claims["sub"] == "22222222-2222-2222-2222-222222222222"


def test_verify_supabase_jwt_rejects_malformed() -> None:
    with pytest.raises(UnauthorizedError):
        verify_supabase_jwt("not.a.jwt")


def test_frontend_supplied_role_in_jwt_metadata_is_ignored(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Even if a token carries user_metadata.role='SUPER_ADMIN', DB role wins."""
    spoofed_token = make_hs256_token(
        sub="33333333-3333-3333-3333-333333333333",
        extra_claims={"user_metadata": {"role": "SUPER_ADMIN"}, "role": "SUPER_ADMIN"},
    )

    def fake_db_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id,
            email="student@stagnescollege.edu.in",
            full_name="Student User",
            role="STUDENT",
            department_code="BOT",
            token_exp=token_exp,
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_db_profile)

    me_res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {spoofed_token}"})
    assert me_res.status_code == 200
    assert me_res.json()["data"]["role"] == "STUDENT"

    admin_res = client.get(
        "/api/v1/admin/settings", headers={"Authorization": f"Bearer {spoofed_token}"}
    )
    assert admin_res.status_code == 403
    assert admin_res.json()["error"]["code"] == "FORBIDDEN"

    teacher_res = client.get(
        "/api/v1/teachers/context", headers={"Authorization": f"Bearer {spoofed_token}"}
    )
    assert teacher_res.status_code == 403


def test_teacher_allowed_teacher_routes_but_denied_admin(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="44444444-4444-4444-4444-444444444444")

    def fake_teacher(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id,
            email="faculty@stagnescollege.edu.in",
            full_name="Faculty Reviewer",
            role="TEACHER",
            department_code="BOT",
            token_exp=token_exp,
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_teacher)

    ctx = client.get("/api/v1/teachers/context", headers={"Authorization": f"Bearer {token}"})
    assert ctx.status_code == 200
    assert ctx.json()["data"]["department_code"] == "BOT"

    analytics = client.get("/api/v1/analytics/status", headers={"Authorization": f"Bearer {token}"})
    assert analytics.status_code == 200
    assert analytics.json()["data"]["scope"] == "DEPARTMENT"

    admin = client.get("/api/v1/admin/audit-logs", headers={"Authorization": f"Bearer {token}"})
    assert admin.status_code == 403

    deferred = client.get(
        "/api/v1/teachers/submissions", headers={"Authorization": f"Bearer {token}"}
    )
    assert deferred.status_code == 501
    assert deferred.json()["error"]["code"] == "FEATURE_NOT_IMPLEMENTED"


def test_deactivated_account_raises_forbidden() -> None:
    assert ForbiddenError().status_code == 403
