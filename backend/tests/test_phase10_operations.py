from __future__ import annotations

import hashlib
import io
import zipfile
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
from app.services.apk_validator import validate_apk_artifact
from tests.conftest import make_hs256_token


def _make_fake_apk(*, signed: bool = True, include_manifest: bool = True) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        if include_manifest:
            zf.writestr("AndroidManifest.xml", b"<manifest/>")
        zf.writestr("classes.dex", b"dex\n035\x00")
        if signed:
            zf.writestr("META-INF/AGNESFLORA.RSA", b"fake-signature-bytes-for-zip-test")
    return buf.getvalue()


class _FakeResp:
    def __init__(self, data: Any) -> None:
        self.data = data


class _FakeTable:
    def __init__(self, db: _FakeDB, name: str) -> None:
        self._db = db
        self._name = name
        self._op = "select"
        self._payload: Any = None
        self._filters: list[tuple[str, Any]] = []
        self._limit: int | None = None

    def select(self, *_args: Any, **_kwargs: Any) -> _FakeTable:
        self._op = "select"
        return self

    def insert(self, payload: Any) -> _FakeTable:
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: Any) -> _FakeTable:
        self._op = "update"
        self._payload = payload
        return self

    def delete(self) -> _FakeTable:
        self._op = "delete"
        return self

    def eq(self, col: str, val: Any) -> _FakeTable:
        self._filters.append((col, val))
        return self

    def order(self, *_args: Any, **_kwargs: Any) -> _FakeTable:
        return self

    def limit(self, n: int) -> _FakeTable:
        self._limit = n
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        return all(str(row.get(c)) == str(v) for c, v in self._filters)

    def execute(self) -> _FakeResp:
        store = self._db.tables.setdefault(self._name, [])
        if self._op == "insert":
            item = dict(self._payload)
            item.setdefault("id", f"{self._name}-{len(store) + 1}")
            item.setdefault("created_at", datetime.now(UTC).isoformat())
            store.append(item)
            return _FakeResp([dict(item)])
        if self._op == "update":
            out = []
            for r in store:
                if self._matches(r):
                    r.update(self._payload)
                    out.append(dict(r))
            return _FakeResp(out)
        if self._op == "delete":
            removed = [dict(r) for r in store if self._matches(r)]
            self._db.tables[self._name] = [r for r in store if not self._matches(r)]
            return _FakeResp(removed)
        matched = [dict(r) for r in store if self._matches(r)]
        if self._limit is not None:
            matched = matched[: self._limit]
        return _FakeResp(matched)


class _FakeDB:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "app_releases": [],
            "security_events": [],
            "system_alerts": [{"id": "al-1", "severity": "WARNING", "status": "OPEN"}],
            "backup_history": [],
            "maintenance_settings": [
                {"id": 1, "web_enabled": False, "mobile_enabled": False, "message": "OK"}
            ],
            "notifications": [
                {
                    "id": "n-1",
                    "recipient_id": "student-1",
                    "type": "SYSTEM",
                    "title": "Welcome",
                    "body": "Hello",
                    "is_read": False,
                    "created_at": datetime.now(UTC).isoformat(),
                }
            ],
            "profiles": [
                {
                    "id": "student-1",
                    "notification_preferences": {
                        "push_enabled": True,
                        "submission_updates": True,
                        "app_updates": True,
                        "announcements": True,
                    },
                }
            ],
        }

    def table(self, name: str) -> _FakeTable:
        return _FakeTable(self, name)


def test_apk_validator_checks_structure_signature_and_sha256() -> None:
    assert validate_apk_artifact(b"abc", "wrong.txt").valid is False
    assert validate_apk_artifact(b"not-a-zip", "app.apk").valid is False
    assert (
        validate_apk_artifact(_make_fake_apk(signed=False), "unsigned.apk").valid is False
    )
    assert (
        validate_apk_artifact(_make_fake_apk(include_manifest=False), "nomanifest.apk").valid
        is False
    )

    valid_bytes = _make_fake_apk(signed=True, include_manifest=True)
    rep = validate_apk_artifact(valid_bytes, "agnesflora-v1.0.0.apk")
    assert rep.valid is True
    assert rep.has_manifest is True
    assert rep.has_dex is True
    assert rep.has_v1_signature is True
    assert rep.sha256_checksum == hashlib.sha256(valid_bytes).hexdigest()


def test_phase10_releases_maintenance_notifications_and_rbac(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db = _FakeDB()
    monkeypatch.setattr("app.api.v1.routes.operations.get_supabase_admin", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.notifications.get_supabase_admin", lambda: db)

    # 1. Public liveness & system status work without login
    assert client.get("/api/v1/health/live").status_code == 200
    st = client.get("/api/v1/public/system-status")
    assert st.status_code == 200
    assert st.json()["data"]["web_maintenance"] is False

    token = make_hs256_token(sub="u")

    # 2. Student notifications flow + RBAC denial on admin ops endpoints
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
            "/api/v1/notifications/unread-count",
            headers={"Authorization": f"Bearer {token}"},
        ).json()["data"]["unread_count"]
        == 1
    )
    assert (
        client.post(
            "/api/v1/notifications/read-all",
            headers={"Authorization": f"Bearer {token}"},
        ).json()["data"]["marked_read"]
        == 1
    )
    assert (
        client.patch(
            "/api/v1/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"},
            json={"announcements": False},
        ).json()["data"]["announcements"]
        is False
    )
    assert (
        client.get(
            "/api/v1/admin/app-releases",
            headers={"Authorization": f"Bearer {token}"},
        ).status_code
        == 403
    )
    assert (
        client.patch(
            "/api/v1/admin/maintenance",
            headers={"Authorization": f"Bearer {token}"},
            json={"web_enabled": True},
        ).status_code
        == 403
    )

    # 3. Super Admin release lifecycle: draft -> block unvalidated -> upload -> publish -> withdraw
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: AuthenticatedUser(
            user_id="admin-1",
            email="admin@stagnescollege.edu.in",
            full_name="Admin",
            role="SUPER_ADMIN",
            token_exp=token_exp,
        ),
    )
    created = client.post(
        "/api/v1/admin/app-releases",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "version_name": "1.0.1",
            "version_code": 8,
            "release_notes": "Stability fixes",
            "min_supported_version_code": 7,
            "is_mandatory": False,
        },
    )
    assert created.status_code == 201
    rel_id = created.json()["data"]["id"]

    # Publishing unvalidated draft MUST fail
    blocked_pub = client.post(
        f"/api/v1/admin/app-releases/{rel_id}/publish",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert blocked_pub.status_code == 409

    # Upload valid signed APK artifact
    up = client.post(
        f"/api/v1/admin/app-releases/{rel_id}/upload",
        headers={"Authorization": f"Bearer {token}"},
        files={
            "file": (
                "agnesflora-1.0.1.apk",
                _make_fake_apk(signed=True),
                "application/vnd.android.package-archive",
            )
        },
    )
    assert up.status_code == 200
    assert up.json()["data"]["validation"]["valid"] is True

    # Publish & withdraw
    pub = client.post(
        f"/api/v1/admin/app-releases/{rel_id}/publish",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert pub.status_code == 200
    assert pub.json()["data"]["status"] == "PUBLISHED"

    wd = client.post(
        f"/api/v1/admin/app-releases/{rel_id}/withdraw",
        headers={"Authorization": f"Bearer {token}"},
        json={"reason": "Critical UI regression found"},
    )
    assert wd.status_code == 200
    assert wd.json()["data"]["status"] == "REVOKED"
    assert wd.json()["data"]["rollout_percentage"] == 0

    # 4. Maintenance mode & Alert acknowledgement
    maint = client.patch(
        "/api/v1/admin/maintenance",
        headers={"Authorization": f"Bearer {token}"},
        json={"web_enabled": True, "message": "Planned DB upgrade"},
    )
    assert maint.status_code == 200
    assert maint.json()["data"]["web_enabled"] is True

    ack = client.post(
        "/api/v1/admin/security/alerts/al-1/acknowledge",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ack.status_code == 200
    assert ack.json()["data"]["status"] == "ACKNOWLEDGED"

    # Security events were logged for release + maintenance actions
    assert len(db.tables["security_events"]) >= 4
