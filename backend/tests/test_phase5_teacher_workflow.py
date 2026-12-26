from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
from tests.conftest import make_hs256_token


class _InMemoryDB:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "profiles": [
                {
                    "id": "student-1",
                    "full_name": "Ananya Rao",
                    "role_code": "STUDENT",
                    "department_code": "BOT",
                    "register_number": "SAC24BOT01",
                    "academic_year": "II B.Sc.",
                }
            ],
            "plant_submissions": [],
            "submission_images": [],
            "plant_submission_history": [],
            "plant_verification_checklist": [],
            "plant_correction_requests": [],
            "plants": [],
            "plant_versions": [],
            "notifications": [],
            "audit_logs": [],
        }

    def table(self, name: str):
        return _QB(self, name)


class _QB:
    def __init__(self, db: _InMemoryDB, name: str) -> None:
        self._db = db
        self._name = name
        self._op = "select"
        self._filters: list[tuple[str, str, Any]] = []
        self._payload: Any = None
        self._order_col: str | None = None
        self._order_desc = False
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

    def _matches(self, r: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and r.get(col) != val:
                return False
            if op == "in" and r.get(col) not in val:
                return False
        return True

    def execute(self):
        rows = self._db.tables.setdefault(self._name, [])
        now = datetime.now(UTC).isoformat()
        if self._op == "insert":
            row = {"id": str(uuid.uuid4()), "created_at": now, "updated_at": now, **self._payload}
            rows.append(row)
            return type("R", (), {"data": [dict(row)]})()
        matched = [r for r in rows if self._matches(r)]
        if self._op == "update":
            out = []
            for r in matched:
                r.update(self._payload)
                r["updated_at"] = now
                out.append(dict(r))
            return type("R", (), {"data": out})()
        if self._order_col:
            matched.sort(key=lambda r: str(r.get(self._order_col) or ""), reverse=self._order_desc)
        if self._limit is not None:
            matched = matched[: self._limit]
        return type("R", (), {"data": [dict(r) for r in matched]})()


def _setup(monkeypatch: pytest.MonkeyPatch):
    db = _InMemoryDB()
    users = {
        "student-1": AuthenticatedUser(
            user_id="student-1",
            email="s@stagnescollege.edu.in",
            full_name="Ananya Rao",
            role="STUDENT",
            department_code="BOT",
        ),
        "teacher-1": AuthenticatedUser(
            user_id="teacher-1",
            email="t@stagnescollege.edu.in",
            full_name="Dr. Meera Shenoy",
            role="TEACHER",
            department_code="BOT",
        ),
        "teacher-2": AuthenticatedUser(
            user_id="teacher-2",
            email="t2@stagnescollege.edu.in",
            full_name="Prof. Arun Pai",
            role="TEACHER",
            department_code="BOT",
        ),
    }
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: users[user_id],
    )
    monkeypatch.setattr("app.api.v1.routes.teacher.get_supabase_admin", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.student.get_supabase_admin", lambda: db)
    tokens = {k: make_hs256_token(sub=k) for k in users}
    return db, tokens


def test_teacher_checklist_approve_concurrent_lock_and_public_promotion(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, tokens = _setup(monkeypatch)
    h_s = {"Authorization": f"Bearer {tokens['student-1']}"}
    h_t1 = {"Authorization": f"Bearer {tokens['teacher-1']}"}
    h_t2 = {"Authorization": f"Bearer {tokens['teacher-2']}"}

    # Student cannot hit teacher endpoints
    assert client.get("/api/v1/teacher/dashboard", headers=h_s).status_code == 403

    # Existing approved plant to trigger duplicate detection
    db.tables["plants"].append(
        {
            "id": "existing-1",
            "accession_code": "SAC-2026-DUP1",
            "common_name": "Neem",
            "scientific_name": "Azadirachta indica",
            "approval_status": "APPROVED",
            "is_published": True,
        }
    )

    # Student creates and submits Neem
    sub = client.post(
        "/api/v1/student/plants",
        headers=h_s,
        json={
            "payload": {
                "common_name": "Neem",
                "scientific_name": "Azadirachta indica",
                "category": "MEDICINAL",
            }
        },
    ).json()["data"]
    sub_id = sub["id"]
    client.post(f"/api/v1/student/plants/{sub_id}/submit", headers=h_s)

    # Teacher detail flags duplicate candidate without auto-rejecting
    detail = client.get(f"/api/v1/teacher/submissions/{sub_id}", headers=h_t1).json()["data"]
    assert detail["duplicate_candidates"][0]["accession_code"] == "SAC-2026-DUP1"

    # Saving checklist does NOT auto-approve
    cl = client.post(
        f"/api/v1/teacher/submissions/{sub_id}/verify-checklist",
        headers=h_t1,
        json={"items": [{"item_key": "scientific_name_correct", "status": "VERIFIED"}]},
    )
    assert cl.status_code == 200
    assert db.tables["plant_submissions"][0]["status"] == "PENDING_REVIEW"

    # Explicit approve succeeds & promotes to public plants table
    app_res = client.post(
        f"/api/v1/teacher/submissions/{sub_id}/approve",
        headers=h_t1,
        json={"expected_lock_version": 1, "verification_notes": "Verified specimen."},
    )
    assert app_res.status_code == 200
    assert app_res.json()["data"]["status"] == "APPROVED"
    assert len(db.tables["plants"]) == 2

    # Concurrent second teacher approval blocked by optimistic lock (409)
    stale_res = client.post(
        f"/api/v1/teacher/submissions/{sub_id}/approve",
        headers=h_t2,
        json={"expected_lock_version": 1},
    )
    assert stale_res.status_code == 409
    assert stale_res.json()["error"]["code"] == "CONCURRENT_MODIFICATION"

    # Teacher dashboard reflects real counts
    dash = client.get("/api/v1/teacher/dashboard", headers=h_t1).json()["data"]
    assert dash["approved_plants"] == 1
    assert dash["pending_verification"] == 0
    assert dash["active_student_contributors"] == 1


def test_teacher_corrections_student_resubmit_rejection_and_versioning(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, tokens = _setup(monkeypatch)
    h_s = {"Authorization": f"Bearer {tokens['student-1']}"}
    h_t = {"Authorization": f"Bearer {tokens['teacher-1']}"}

    sub = client.post(
        "/api/v1/student/plants",
        headers=h_s,
        json={"payload": {"common_name": "Tulsi", "scientific_name": "Ocimum tenuiflorum"}},
    ).json()["data"]
    sub_id = sub["id"]
    client.post(f"/api/v1/student/plants/{sub_id}/submit", headers=h_s)

    # Request corrections -> REVISION_REQUESTED
    corr = client.post(
        f"/api/v1/teacher/submissions/{sub_id}/request-corrections",
        headers=h_t,
        json={
            "fields_requiring_correction": ["leaf_characteristics"],
            "field_feedback": {"leaf_characteristics": "Add margin details"},
            "overall_explanation": "Please describe leaf shape and margin.",
        },
    )
    assert corr.status_code == 200
    assert corr.json()["data"]["status"] == "REVISION_REQUESTED"

    # Student can edit & resubmit REVISION_REQUESTED record
    assert (
        client.patch(
            f"/api/v1/student/plants/{sub_id}",
            headers=h_s,
            json={
                "payload": {
                    "common_name": "Tulsi",
                    "scientific_name": "Ocimum tenuiflorum",
                    "leaf_characteristics": "Ovate serrated leaves.",
                }
            },
        ).status_code
        == 200
    )
    resub = client.post(f"/api/v1/student/plants/{sub_id}/resubmit", headers=h_s)
    assert resub.status_code == 200
    assert resub.json()["data"]["status"] == "PENDING_REVIEW"

    # Reject preserves record permanently
    rej = client.post(
        f"/api/v1/teacher/submissions/{sub_id}/reject",
        headers=h_t,
        json={
            "rejection_category": "INSUFFICIENT_PHOTOS",
            "written_explanation": "Please attach clear flower and whole plant photos.",
        },
    )
    assert rej.status_code == 200
    assert rej.json()["data"]["status"] == "REJECTED"
    assert len(db.tables["plant_submissions"]) == 1

    # Direct teacher plant creation starts unverified; editing approved triggers re-verification
    direct = client.post(
        "/api/v1/teacher/plants",
        headers=h_t,
        json={"common_name": "Ashoka", "scientific_name": "Saraca asoca", "category": "TREE"},
    ).json()["data"]
    assert direct["is_published"] is False

    db.tables["plants"][0]["approval_status"] = "APPROVED"
    db.tables["plants"][0]["is_published"] = True
    edited = client.patch(
        f"/api/v1/teacher/plants/{direct['id']}",
        headers=h_t,
        json={"scientific_name": "Monoon longifolium", "edit_reason": "Corrected species ID"},
    ).json()["data"]
    assert edited["is_published"] is False
    assert edited["approval_status"] == "PENDING_REVIEW"
    assert len(db.tables["plant_versions"]) == 1
