from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.errors import ForbiddenError
from app.core.security import AuthenticatedUser
from tests.conftest import make_hs256_token


def test_suspended_account_returns_account_deactivated(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="suspended-user-1")

    def fake_suspended(user_id: str, token_exp: int | None = None):
        raise ForbiddenError(
            "Your account has been suspended. Contact the college administrator.",
            code="ACCOUNT_DEACTIVATED",
        )

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_suspended)
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "ACCOUNT_DEACTIVATED"


def test_profile_patch_ignores_privileged_fields(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="student-1")
    captured_updates: dict = {}

    def fake_student(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id,
            email="student@stagnescollege.edu.in",
            full_name="Ananya Rao",
            role="STUDENT",
            department_code="BOT",
            academic_year="II B.Sc.",
            token_exp=token_exp,
        )

    class _FakeTable:
        def update(self, payload: dict):
            captured_updates.update(payload)
            return self

        def eq(self, *_a, **_kw):
            return self

        def select(self, *_a, **_kw):
            return self

        def execute(self):
            return type(
                "Resp",
                (),
                {
                    "data": [
                        {
                            "id": "student-1",
                            "email": "student@stagnescollege.edu.in",
                            "full_name": captured_updates.get("full_name", "Ananya Rao"),
                            "role_code": "STUDENT",
                            "department_code": "BOT",
                            "register_number": "SAC24BOT01",
                            "phone": captured_updates.get("phone"),
                            "avatar_storage_path": None,
                            "academic_year": captured_updates.get("academic_year", "II B.Sc."),
                            "designation": None,
                            "theme_preference": captured_updates.get("theme_preference", "dark"),
                            "notification_preferences": {
                                "push_enabled": True,
                                "submission_updates": True,
                                "app_updates": True,
                                "announcements": False,
                            },
                            "is_active": True,
                        }
                    ]
                },
            )()

    class _FakeAdminClient:
        def table(self, _name: str):
            return _FakeTable()

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_student)
    monkeypatch.setattr("app.api.v1.routes.users.get_supabase_admin", lambda: _FakeAdminClient())

    res = client.patch(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "full_name": "Ananya R.",
            "theme_preference": "dark",
            "role": "SUPER_ADMIN",
            "role_code": "SUPER_ADMIN",
            "department_code": "ADMIN",
            "is_active": False,
        },
    )
    assert res.status_code == 200
    assert res.json()["data"]["role"] == "STUDENT"
    assert "role" not in captured_updates
    assert "role_code" not in captured_updates
    assert "department_code" not in captured_updates
    assert "is_active" not in captured_updates
    assert captured_updates["theme_preference"] == "dark"


def test_app_update_check_flags_mandatory_update(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = make_hs256_token(sub="student-1")

    def fake_user(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
        return AuthenticatedUser(
            user_id=user_id,
            email="student@stagnescollege.edu.in",
            full_name="Student",
            role="STUDENT",
            token_exp=token_exp,
        )

    class _FakeTable:
        def select(self, *_a, **_kw):
            return self

        def eq(self, *_a, **_kw):
            return self

        def order(self, *_a, **_kw):
            return self

        def limit(self, *_a, **_kw):
            return self

        def execute(self):
            return type(
                "Resp",
                (),
                {
                    "data": [
                        {
                            "id": "rel-2",
                            "channel": "production",
                            "version_name": "0.2.0",
                            "version_code": 2,
                            "release_notes": "Security update.",
                            "min_supported_version_code": 2,
                            "is_mandatory": False,
                            "storage_bucket": "apk-releases",
                            "storage_path": "production/agnesflora-0.2.0.apk",
                            "file_size_bytes": 42000000,
                            "sha256_checksum": "a" * 64,
                            "status": "PUBLISHED",
                            "published_at": "2026-12-26T00:00:00Z",
                        }
                    ]
                },
            )()

    class _FakeAdmin:
        def table(self, _name: str):
            return _FakeTable()

    class _FakeStorage:
        def create_signed_download_url(
            self, bucket: str, storage_path: str, expires_in_seconds: int = 900
        ) -> str:
            return f"https://example.supabase.co/signed/{bucket}/{storage_path}?exp={expires_in_seconds}"

    monkeypatch.setattr("app.core.security.load_authoritative_profile", fake_user)
    monkeypatch.setattr(
        "app.api.v1.routes.app_updates.get_supabase_admin", lambda: _FakeAdmin()
    )
    monkeypatch.setattr(
        "app.api.v1.routes.app_updates.get_storage_service", lambda: _FakeStorage()
    )

    res = client.get(
        "/api/v1/app-updates/check?channel=production&current_version_code=1",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200
    body = res.json()["data"]
    assert body["update_available"] is True
    assert body["is_mandatory"] is True  # min_supported=2 > current=1
    assert body["latest_release"]["sha256_checksum"] == "a" * 64
    assert body["download_url"].startswith("https://example.supabase.co/signed/apk-releases/")
