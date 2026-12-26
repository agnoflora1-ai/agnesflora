from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
from tests.conftest import make_hs256_token


class _AdminDB:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "roles": [
                {"id": "r-s", "code": "STUDENT", "permissions": ["plants:read_public"]},
                {"id": "r-t", "code": "TEACHER", "permissions": ["plants:read_department"]},
                {"id": "r-a", "code": "SUPER_ADMIN", "permissions": ["*"]},
            ],
            "profiles": [
                {
                    "id": "admin-1",
                    "email": "admin@stagnescollege.edu.in",
                    "full_name": "Super Admin",
                    "role_code": "SUPER_ADMIN",
                    "role_id": "r-a",
                    "account_status": "ACTIVE",
                    "is_active": True,
                    "created_at": "2026-01-01T00:00:00Z",
                },
                {
                    "id": "teacher-1",
                    "email": "t@stagnescollege.edu.in",
                    "full_name": "Dr. Meera",
                    "role_code": "TEACHER",
                    "role_id": "r-t",
                    "department_code": "BOT",
                    "account_status": "ACTIVE",
                    "is_active": True,
                    "created_at": "2026-01-02T00:00:00Z",
                },
                {
                    "id": "student-1",
                    "email": "s@stagnescollege.edu.in",
                    "full_name": "Ananya",
                    "role_code": "STUDENT",
                    "role_id": "r-s",
                    "department_code": "BOT",
                    "account_status": "ACTIVE",
                    "is_active": True,
                    "created_at": "2026-01-03T00:00:00Z",
                },
            ],
            "plants": [
                {
                    "id": "p-1",
                    "accession_code": "SAC-001",
                    "common_name": "Neem",
                    "scientific_name": "Azadirachta indica",
                    "category": "TREE",
                    "approval_status": "APPROVED",
                    "is_published": True,
                    "is_native": True,
                }
            ],
            "plant_submissions": [],
            "plant_categories": [
                {
                    "id": "cat-1",
                    "code": "TREE",
                    "slug": "trees",
                    "display_name": "Trees",
                    "display_order": 1,
                    "is_active": True,
                }
            ],
            "plant_taxonomy": [],
            "plant_versions": [],
            "website_configuration": [
                {
                    "id": 1,
                    "public_title": "AgnesFlora",
                    "public_search_enabled": True,
                    "maintenance_mode": False,
                }
            ],
            "app_settings": [
                {"key": "institution.info", "value": {"name": "St. Agnes"}, "is_public": True}
            ],
            "qr_scan_events": [],
            "audit_logs": [],
            "notifications": [],
        }

    def table(self, name: str):
        return _QB(self, name)


class _QB:
    def __init__(self, db: _AdminDB, name: str) -> None:
        self._db = db
        self._name = name
        self._op = "select"
        self._filters: list[tuple[str, Any]] = []
        self._payload: Any = None
        self._limit: int | None = None

    def select(self, *_a, **_kw):
        return self

    def insert(self, payload: dict[str, Any]):
        self._op = "insert"
        self._payload = dict(payload)
        return self

    def update(self, payload: dict[str, Any]):
        self._op = "update"
        self._payload = dict(payload)
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col: str, val: Any):
        self._filters.append((col, val))
        return self

    def order(self, *_a, **_kw):
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def _matches(self, r: dict[str, Any]) -> bool:
        return all(r.get(col) == val for col, val in self._filters)

    def execute(self):
        rows = self._db.tables.setdefault(self._name, [])
        now = datetime.now(UTC).isoformat()
        if self._op == "insert":
            row = {"id": str(uuid.uuid4()), "created_at": now, **self._payload}
            rows.append(row)
            return type("R", (), {"data": [dict(row)]})()
        matched = [r for r in rows if self._matches(r)]
        if self._op == "update":
            for r in matched:
                r.update(self._payload)
            return type("R", (), {"data": [dict(r) for r in matched]})()
        if self._op == "delete":
            self._db.tables[self._name] = [r for r in rows if not self._matches(r)]
            return type("R", (), {"data": matched})()
        if self._limit is not None:
            matched = matched[: self._limit]
        return type("R", (), {"data": [dict(r) for r in matched]})()


def _setup(monkeypatch: pytest.MonkeyPatch):
    db = _AdminDB()
    users = {
        "admin-1": AuthenticatedUser(
            user_id="admin-1",
            email="admin@stagnescollege.edu.in",
            full_name="Super Admin",
            role="SUPER_ADMIN",
        ),
        "teacher-1": AuthenticatedUser(
            user_id="teacher-1",
            email="t@stagnescollege.edu.in",
            full_name="Dr. Meera",
            role="TEACHER",
        ),
        "student-1": AuthenticatedUser(
            user_id="student-1", email="s@stagnescollege.edu.in", full_name="Ananya", role="STUDENT"
        ),
    }
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: users[user_id],
    )
    monkeypatch.setattr("app.api.v1.routes.admin.get_supabase_admin", lambda: db)
    tokens = {k: make_hs256_token(sub=k) for k in users}
    return db, tokens


def test_rbac_blocks_students_and_teachers_from_admin_endpoints(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _db, tokens = _setup(monkeypatch)
    for role_key in ("student-1", "teacher-1"):
        h = {"Authorization": f"Bearer {tokens[role_key]}"}
        assert client.get("/api/v1/admin/dashboard", headers=h).status_code == 403
        assert client.get("/api/v1/admin/users", headers=h).status_code == 403
        assert client.get("/api/v1/admin/audit-logs", headers=h).status_code == 403
        assert client.get("/api/v1/admin/system-health", headers=h).status_code == 403


def test_last_super_admin_self_deactivation_and_role_guards(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, tokens = _setup(monkeypatch)
    h_a = {"Authorization": f"Bearer {tokens['admin-1']}"}

    # Cannot deactivate self
    assert client.post("/api/v1/admin/users/admin-1/deactivate", headers=h_a).status_code == 409

    # Cannot demote self
    assert (
        client.post(
            "/api/v1/admin/users/admin-1/change-role",
            headers=h_a,
            json={"new_role": "TEACHER"},
        ).status_code
        == 409
    )

    # Promoting student to SUPER_ADMIN requires explicit confirmation
    assert (
        client.post(
            "/api/v1/admin/users/student-1/change-role",
            headers=h_a,
            json={"new_role": "SUPER_ADMIN", "confirm_promotion": False},
        ).status_code
        == 400
    )

    ok_promo = client.post(
        "/api/v1/admin/users/student-1/change-role",
        headers=h_a,
        json={"new_role": "SUPER_ADMIN", "confirm_promotion": True},
    )
    assert ok_promo.status_code == 200
    assert ok_promo.json()["data"]["role_code"] == "SUPER_ADMIN"

    # Suspend/reactivate teacher
    susp = client.post(
        "/api/v1/admin/users/teacher-1/suspend",
        headers=h_a,
        json={"reason": "Sabbatical leave"},
    )
    assert susp.status_code == 200
    assert susp.json()["data"]["account_status"] == "SUSPENDED"
    assert db.tables["profiles"][1]["is_active"] is False

    act = client.post("/api/v1/admin/users/teacher-1/activate", headers=h_a)
    assert act.status_code == 200
    assert act.json()["data"]["is_active"] is True


def test_categories_plant_archival_analytics_health_and_csv_export(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, tokens = _setup(monkeypatch)
    h_a = {"Authorization": f"Bearer {tokens['admin-1']}"}

    # Cannot delete category currently in use by Neem (TREE)
    assert client.delete("/api/v1/admin/categories/cat-1", headers=h_a).status_code == 409

    # Archive & restore plant
    arch = client.post("/api/v1/admin/plants/p-1/archive", headers=h_a)
    assert arch.status_code == 200
    assert arch.json()["data"]["approval_status"] == "ARCHIVED"
    rest = client.post("/api/v1/admin/plants/p-1/restore", headers=h_a)
    assert rest.status_code == 200
    assert rest.json()["data"]["approval_status"] == "PENDING_REVIEW"

    # Website config update + audit log
    wc = client.patch(
        "/api/v1/admin/website-config",
        headers=h_a,
        json={"homepage_announcement": "Botany Week Exhibition"},
    )
    assert wc.status_code == 200
    assert wc.json()["data"]["homepage_announcement"] == "Botany Week Exhibition"

    # Dashboard, analytics, health & CSV exports
    assert client.get("/api/v1/admin/dashboard", headers=h_a).status_code == 200
    an = client.get("/api/v1/admin/analytics", headers=h_a)
    assert an.status_code == 200
    assert an.json()["data"]["native_vs_exotic"]["native"] == 1

    health = client.get("/api/v1/admin/system-health", headers=h_a)
    assert health.status_code == 200
    assert len(health.json()["data"]) == 5

    csv_logs = client.get("/api/v1/admin/audit-logs/export.csv", headers=h_a)
    assert csv_logs.status_code == 200
    assert "text/csv" in csv_logs.headers["content-type"]

    csv_an = client.get("/api/v1/admin/analytics/export.csv", headers=h_a)
    assert csv_an.status_code == 200
    assert len(db.tables["audit_logs"]) >= 3
