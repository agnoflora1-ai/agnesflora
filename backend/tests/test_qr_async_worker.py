from __future__ import annotations

import threading
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
from app.services.qr_export_worker import process_qr_export_job
from tests.conftest import make_hs256_token


class _FakeResp:
    def __init__(self, data: Any) -> None:
        self.data = data


class _FakeTable:
    def __init__(self, db: _FakeDB, name: str) -> None:
        self._db = db
        self._name = name
        self._op = "select"
        self._payload: Any = None
        self._filters: list[tuple[str, str, Any]] = []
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

    def eq(self, col: str, val: Any) -> _FakeTable:
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col: str, vals: Any) -> _FakeTable:
        self._filters.append(("in", col, list(vals)))
        return self

    def is_(self, col: str, val: Any) -> _FakeTable:
        self._filters.append(("is", col, val))
        return self

    def order(self, *_args: Any, **_kwargs: Any) -> _FakeTable:
        return self

    def limit(self, n: int) -> _FakeTable:
        self._limit = n
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and str(row.get(col)) != str(val):
                return False
            if op == "in" and str(row.get(col)) not in [str(v) for v in val]:
                return False
            if op == "is" and val == "null" and row.get(col) is not None:
                return False
        return True

    def execute(self) -> _FakeResp:
        with self._db.lock:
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
            matched = [dict(r) for r in store if self._matches(r)]
            if self._limit is not None:
                matched = matched[: self._limit]
            return _FakeResp(matched)


class _FakeDB:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.seq = 0
        self.tables: dict[str, list[dict[str, Any]]] = {
            "plants": [
                {
                    "id": f"p-{i}",
                    "accession_code": f"AGF-000{i}",
                    "permanent_code": f"AGF-000{i}",
                    "slug": f"plant-{i}",
                    "common_name": f"Specimen {i}",
                    "scientific_name": f"Species campus {i}",
                    "category": "TREE" if i % 2 == 0 else "HERB",
                    "approval_status": "APPROVED",
                    "is_published": True,
                    "deleted_at": None,
                }
                for i in range(1, 6)
            ],
            "qr_codes": [],
            "qr_exports": [],
            "plant_taxonomy": [],
            "plant_locations": [],
            "plant_images": [],
            "audit_logs": [],
            "website_configuration": [{"id": 1, "public_title": "AgnesFlora"}],
        }

    def table(self, name: str) -> _FakeTable:
        return _FakeTable(self, name)


def test_chunked_export_worker_tracks_progress_and_partial_failures() -> None:
    db = _FakeDB()
    db.tables["qr_exports"].append(
        {
            "id": "exp-chunk-1",
            "requested_by": "teacher-1",
            "plant_ids": ["p-1", "p-2", "p-3", "p-4", "p-5", "p-missing"],
            "plant_count": 6,
            "export_format": "PDF_A4",
            "template": "DETAILED",
            "layout_config": {
                "columns": 3,
                "rows": 2,
                "margin_mm": 8.0,
                "h_spacing_mm": 4.0,
                "v_spacing_mm": 4.0,
                "include_photo": False,
                "include_location": True,
                "include_description": True,
                "include_college_branding": True,
            },
            "status": "PENDING",
            "succeeded_count": 0,
            "failed_items": [],
        }
    )

    result = process_qr_export_job(
        "exp-chunk-1", client=db, chunk_size=2, upload_to_storage=False
    )
    assert result["status"] == "PARTIAL"
    assert result["succeeded_count"] == 5
    assert len(result["failed_items"]) == 1
    assert result["failed_items"][0]["plant_id"] == "p-missing"
    assert result["file_size_bytes"] > 500
    assert len(db.tables["qr_codes"]) == 5


def test_async_bulk_export_endpoint_queues_and_enforces_rbac(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db = _FakeDB()
    monkeypatch.setattr("app.api.v1.routes.qr.get_supabase_admin", lambda: db)
    token = make_hs256_token(sub="u")

    # Students blocked from bulk async export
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
        client.post(
            "/api/v1/qr/bulk/export-async",
            headers={"Authorization": f"Bearer {token}"},
            json={"all_approved": True, "export_format": "PDF_A4"},
        ).status_code
        == 403
    )

    # Teacher queues category-scoped async export cleanly (202 Accepted)
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: AuthenticatedUser(
            user_id="teacher-1",
            email="t@stagnescollege.edu.in",
            full_name="Teacher",
            role="TEACHER",
            token_exp=token_exp,
        ),
    )
    res = client.post(
        "/api/v1/qr/bulk/export-async",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "category": "TREE",
            "export_format": "SVG",
            "template": "COMPACT",
            "layout": {"columns": 2, "rows": 2, "margin_mm": 8},
        },
    )
    assert res.status_code == 202
    data = res.json()["data"]
    assert data["plant_count"] == 2
    assert data["status_url"].endswith("/status")

    # Check status after FastAPI BackgroundTasks finishes
    st = client.get(
        data["status_url"],
        headers={"Authorization": f"Bearer {token}"},
    )
    assert st.status_code == 200
    assert st.json()["data"]["status"] == "COMPLETED"
    assert st.json()["data"]["succeeded_count"] == 2
