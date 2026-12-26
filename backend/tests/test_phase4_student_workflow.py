from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
from tests.conftest import make_hs256_token

_VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n"
    + b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
)


class _InMemoryDB:
    """Minimal in-memory Supabase table simulator strictly for unit testing Phase 4 workflows."""

    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "plant_submissions": [],
            "submission_images": [],
            "plant_submission_history": [],
            "audit_logs": [],
            "notifications": [],
        }
        self.storage_objects: dict[tuple[str, str], bytes] = {}
        self.fail_next_image_insert = False

    def table(self, name: str):
        return _QueryBuilder(self, name)


class _QueryBuilder:
    def __init__(self, db: _InMemoryDB, table_name: str) -> None:
        self._db = db
        self._name = table_name
        self._op = "select"
        self._filters: list[tuple[str, str, Any]] = []
        self._payload: Any = None
        self._limit: int | None = None
        self._order_col: str | None = None
        self._order_desc = False

    def select(self, *_a, **_kw):
        if self._op == "select":
            self._op = "select"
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
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col: str, vals: list[Any]):
        self._filters.append(("in", col, set(vals)))
        return self

    def order(self, col: str, desc: bool = False):
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and row.get(col) != val:
                return False
            if op == "in" and row.get(col) not in val:
                return False
        return True

    def execute(self):
        rows = self._db.tables.setdefault(self._name, [])
        now = datetime.now(UTC).isoformat()

        if self._op == "insert":
            if self._name == "submission_images" and self._db.fail_next_image_insert:
                self._db.fail_next_image_insert = False
                raise RuntimeError("Simulated DB insert error")
            row = {
                "id": str(uuid.uuid4()),
                "created_at": now,
                "updated_at": now,
                **self._payload,
            }
            rows.append(row)
            return type("Resp", (), {"data": [dict(row)]})()

        matched = [r for r in rows if self._matches(r)]
        if self._op == "update":
            updated = []
            for r in matched:
                r.update(self._payload)
                r["updated_at"] = now
                updated.append(dict(r))
            return type("Resp", (), {"data": updated})()

        if self._op == "delete":
            self._db.tables[self._name] = [r for r in rows if not self._matches(r)]
            return type("Resp", (), {"data": matched})()

        if self._order_col:
            matched.sort(key=lambda r: str(r.get(self._order_col) or ""), reverse=self._order_desc)
        if self._limit is not None:
            matched = matched[: self._limit]
        return type("Resp", (), {"data": [dict(r) for r in matched]})()


class _FakeStorage:
    def __init__(self, db: _InMemoryDB) -> None:
        self._db = db

    def upload_bytes(self, bucket: str, path: str, content: bytes, _content_type: str) -> None:
        self._db.storage_objects[(bucket, path)] = content

    def delete_object(self, bucket: str, path: str) -> None:
        self._db.storage_objects.pop((bucket, path), None)

    def create_signed_download_url(
        self, bucket: str, storage_path: str, expires_in_seconds: int = 900
    ) -> str:
        return f"https://signed.local/{bucket}/{storage_path}?exp={expires_in_seconds}"


def _setup_env(monkeypatch: pytest.MonkeyPatch) -> tuple[_InMemoryDB, _FakeStorage, dict[str, str]]:
    db = _InMemoryDB()
    storage = _FakeStorage(db)

    users = {
        "student-a": AuthenticatedUser(
            user_id="student-a",
            email="a@stagnescollege.edu.in",
            full_name="Student A",
            role="STUDENT",
            department_code="BOT",
        ),
        "student-b": AuthenticatedUser(
            user_id="student-b",
            email="b@stagnescollege.edu.in",
            full_name="Student B",
            role="STUDENT",
            department_code="BOT",
        ),
        "teacher-1": AuthenticatedUser(
            user_id="teacher-1",
            email="t@stagnescollege.edu.in",
            full_name="Teacher One",
            role="TEACHER",
            department_code="BOT",
        ),
    }

    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: users[user_id],
    )
    monkeypatch.setattr("app.api.v1.routes.student.get_supabase_admin", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.student.get_storage_service", lambda: storage)

    tokens = {uid: make_hs256_token(sub=uid) for uid in users}
    return db, storage, tokens


def test_student_draft_submit_resubmit_and_dashboard_workflow(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, _storage, tokens = _setup_env(monkeypatch)
    headers_a = {"Authorization": f"Bearer {tokens['student-a']}"}
    headers_b = {"Authorization": f"Bearer {tokens['student-b']}"}
    headers_t = {"Authorization": f"Bearer {tokens['teacher-1']}"}

    # Teacher cannot access student-only endpoints
    assert client.get("/api/v1/student/dashboard", headers=headers_t).status_code == 403

    # Create draft (idempotent via client_draft_id; ignores spoofed owner/status)
    draft_uuid = str(uuid.uuid4())
    create_res = client.post(
        "/api/v1/student/plants",
        headers=headers_a,
        json={
            "client_draft_id": draft_uuid,
            "submitted_by": "student-b",
            "status": "APPROVED",
            "payload": {
                "common_name": "Tulsi",
                "scientific_name": "Ocimum tenuiflorum",
                "category": "MEDICINAL",
            },
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()["data"]
    plant_id = created["id"]
    assert created["status"] == "DRAFT"
    assert created["submission_code"].startswith("AF-")

    # Duplicate retry returns same draft without duplicating DB rows
    dup_res = client.post(
        "/api/v1/student/plants",
        headers=headers_a,
        json={
            "client_draft_id": draft_uuid,
            "payload": {"common_name": "Tulsi", "scientific_name": "Ocimum tenuiflorum"},
        },
    )
    assert dup_res.json()["data"]["id"] == plant_id
    assert len(db.tables["plant_submissions"]) == 1

    # Student B CANNOT view, edit, or delete Student A's record
    assert client.get(f"/api/v1/student/plants/{plant_id}", headers=headers_b).status_code == 403
    assert client.delete(f"/api/v1/student/plants/{plant_id}", headers=headers_b).status_code == 403

    # Submit draft -> PENDING_REVIEW + notification created
    sub_res = client.post(f"/api/v1/student/plants/{plant_id}/submit", headers=headers_a)
    assert sub_res.status_code == 200
    assert sub_res.json()["data"]["status"] == "PENDING_REVIEW"
    assert len(db.tables["notifications"]) == 1

    # Duplicate submit blocked
    assert (
        client.post(f"/api/v1/student/plants/{plant_id}/submit", headers=headers_a).status_code
        == 409
    )

    # Cannot edit or delete pending submission
    assert (
        client.patch(
            f"/api/v1/student/plants/{plant_id}",
            headers=headers_a,
            json={"payload": {"common_name": "Changed", "scientific_name": "X"}},
        ).status_code
        == 409
    )
    assert client.delete(f"/api/v1/student/plants/{plant_id}", headers=headers_a).status_code == 409

    # Simulate teacher rejecting the record in DB, then student edits & resubmits
    db.tables["plant_submissions"][0]["status"] = "REJECTED"
    db.tables["plant_submissions"][0]["rejection_reason"] = "Please add leaf description."
    edit_res = client.patch(
        f"/api/v1/student/plants/{plant_id}",
        headers=headers_a,
        json={
            "payload": {
                "common_name": "Holy Basil (Tulsi)",
                "scientific_name": "Ocimum tenuiflorum",
                "leaf_characteristics": "Aromatic ovate leaves with toothed margins.",
            }
        },
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["data"]["rejection_reason"] == "Please add leaf description."

    resub_res = client.post(f"/api/v1/student/plants/{plant_id}/resubmit", headers=headers_a)
    assert resub_res.status_code == 200
    assert resub_res.json()["data"]["status"] == "PENDING_REVIEW"
    assert resub_res.json()["data"]["resubmission_count"] == 1

    # Cannot edit approved record
    db.tables["plant_submissions"][0]["status"] = "APPROVED"
    assert (
        client.patch(
            f"/api/v1/student/plants/{plant_id}",
            headers=headers_a,
            json={"payload": {"common_name": "Tampered", "scientific_name": "X"}},
        ).status_code
        == 409
    )

    # Dashboard reflects real counts
    dash = client.get("/api/v1/student/dashboard", headers=headers_a).json()["data"]
    assert dash["total_contributed"] == 1
    assert dash["approved_count"] == 1
    assert dash["draft_count"] == 0

    # History contains chronological transitions
    hist_res = client.get(f"/api/v1/student/plants/{plant_id}/history", headers=headers_a)
    assert len(hist_res.json()["data"]) >= 3


def test_student_image_validation_and_orphan_cleanup(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, storage, tokens = _setup_env(monkeypatch)
    headers_a = {"Authorization": f"Bearer {tokens['student-a']}"}

    plant_id = client.post(
        "/api/v1/student/plants",
        headers=headers_a,
        json={"payload": {"common_name": "Neem", "scientific_name": "Azadirachta indica"}},
    ).json()["data"]["id"]

    # Reject non-image MIME
    bad_mime = client.post(
        f"/api/v1/student/plants/{plant_id}/images",
        headers=headers_a,
        files={"file": ("evil.txt", b"hello world", "text/plain")},
    )
    assert bad_mime.status_code == 400
    assert bad_mime.json()["error"]["code"] == "INVALID_IMAGE_TYPE"

    # Reject spoofed content renamed to .jpg
    spoofed = client.post(
        f"/api/v1/student/plants/{plant_id}/images",
        headers=headers_a,
        files={"file": ("fake.jpg", b"not actually a jpeg", "image/jpeg")},
    )
    assert spoofed.status_code == 400
    assert spoofed.json()["error"]["code"] == "INVALID_IMAGE_CONTENT"

    # Reject oversized image (>10 MB)
    huge = client.post(
        f"/api/v1/student/plants/{plant_id}/images",
        headers=headers_a,
        files={
            "file": ("huge.png", _VALID_PNG_BYTES + b"\x00" * (10 * 1024 * 1024 + 5), "image/png")
        },
    )
    assert huge.status_code == 413

    # Verify orphan cleanup when DB insert fails after storage upload
    db.fail_next_image_insert = True
    rollback_res = client.post(
        f"/api/v1/student/plants/{plant_id}/images",
        headers=headers_a,
        files={"file": ("leaf.png", _VALID_PNG_BYTES, "image/png")},
    )
    assert rollback_res.status_code == 500
    assert len(storage._db.storage_objects) == 0

    # Valid PNG upload succeeds and generates signed URL
    ok = client.post(
        f"/api/v1/student/plants/{plant_id}/images",
        headers=headers_a,
        data={"image_type": "LEAVES", "caption": "Compound neem leaf"},
        files={"file": ("leaf.png", _VALID_PNG_BYTES, "image/png")},
    )
    assert ok.status_code == 201
    img = ok.json()["data"]
    assert img["mime_type"] == "image/png"
    assert img["image_type"] == "LEAVES"
    assert img["storage_path"].startswith(f"plants/student-a/{plant_id}/")
    assert img["signed_url"].startswith("https://signed.local/plant-drafts/")

    # Delete image cleans up storage and DB
    del_res = client.delete(
        f"/api/v1/student/plants/{plant_id}/images/{img['id']}", headers=headers_a
    )
    assert del_res.status_code == 200
    assert len(storage._db.storage_objects) == 0
