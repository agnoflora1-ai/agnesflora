from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.security import AuthenticatedUser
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

    def delete(self) -> _FakeTable:
        self._op = "delete"
        return self

    def eq(self, col: str, val: Any) -> _FakeTable:
        self._filters.append(("eq", col, val))
        return self

    def is_(self, col: str, val: Any) -> _FakeTable:
        self._filters.append(("is", col, val))
        return self

    def order(self, *_args: Any, **_kwargs: Any) -> _FakeTable:
        return self

    def limit(self, n: int) -> _FakeTable:
        self._limit = n
        return self

    def or_(self, expr: str) -> _FakeTable:
        self._filters.append(("or", "", expr))
        return self

    @property
    def not_(self) -> Any:
        tbl = self

        class _Not:
            def is_(self, col: str, val: Any) -> _FakeTable:
                tbl._filters.append(("not_is", col, val))
                return tbl

        return _Not()

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and str(row.get(col)) != str(val):
                return False
            if op == "is" and val == "null" and row.get(col) is not None:
                return False
            if op == "not_is" and val == "null" and row.get(col) is None:
                return False
            if op == "or":
                clauses = [c.strip() for c in str(val).split(",")]
                hit = False
                for cl in clauses:
                    if ".eq." in cl:
                        cn, cv = cl.split(".eq.", 1)
                        if str(row.get(cn)) == cv:
                            hit = True
                            break
                if not hit:
                    return False
        return True

    def execute(self) -> _FakeResp:
        rows = self._db.tables.setdefault(self._name, [])
        if self._op == "insert":
            item = dict(self._payload)
            item.setdefault("id", f"{self._name}-{len(rows) + 1}")
            rows.append(item)
            return _FakeResp([dict(item)])
        if self._op == "update":
            updated = []
            for r in rows:
                if self._matches(r):
                    r.update(self._payload)
                    updated.append(dict(r))
            return _FakeResp(updated)
        if self._op == "delete":
            self._db.tables[self._name] = [r for r in rows if not self._matches(r)]
            return _FakeResp([])
        matched = [dict(r) for r in rows if self._matches(r)]
        if self._limit is not None:
            matched = matched[: self._limit]
        return _FakeResp(matched)


class _FakeDB:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "plants": [
                {
                    "id": "p-1",
                    "permanent_code": "AGF-0001",
                    "accession_code": "AGF-0001",
                    "slug": "mango-tree",
                    "common_name": "Mango Tree",
                    "scientific_name": "Mangifera indica",
                    "category": "TREE",
                    "approval_status": "APPROVED",
                    "is_published": True,
                    "is_native": True,
                    "is_flowering": True,
                    "created_by": "student-1",
                    "deleted_at": None,
                    "taxonomy_id": "t-1",
                    "taxonomy": {"family": "Anacardiaceae", "genus": "Mangifera"},
                    "latitude": 12.8732,
                    "longitude": 74.8593,
                    "summary": "Shade tree",
                    "description": "Large tropical fruit tree",
                    "uses_tags": ["medicinal"],
                    "images": [],
                },
                {
                    "id": "p-2",
                    "permanent_code": "AGF-0002",
                    "accession_code": "AGF-0002",
                    "slug": "cashew-tree",
                    "common_name": "Cashew Tree",
                    "scientific_name": "Anacardium occidentale",
                    "category": "TREE",
                    "approval_status": "APPROVED",
                    "is_published": True,
                    "is_native": False,
                    "is_flowering": True,
                    "created_by": "teacher-1",
                    "deleted_at": None,
                    "taxonomy_id": "t-2",
                    "taxonomy": {"family": "Anacardiaceae", "genus": "Anacardium"},
                    "latitude": None,
                    "longitude": None,
                    "uses_tags": [],
                    "images": [],
                },
                {
                    "id": "p-draft",
                    "permanent_code": None,
                    "accession_code": "DRAFT-1",
                    "slug": "secret-draft",
                    "common_name": "Hidden Draft",
                    "scientific_name": "Secretus draftii",
                    "category": "HERB",
                    "approval_status": "DRAFT",
                    "is_published": False,
                    "created_by": "student-1",
                    "deleted_at": None,
                },
            ],
            "plant_taxonomy": [
                {"id": "t-1", "family": "Anacardiaceae", "genus": "Mangifera"},
                {"id": "t-2", "family": "Anacardiaceae", "genus": "Anacardium"},
            ],
            "plant_images": [
                {
                    "id": "img-pub",
                    "plant_id": "p-1",
                    "storage_bucket": "plant-images",
                    "storage_path": "public/mango.jpg",
                    "alt_text": "Mango canopy",
                    "is_primary": True,
                    "sort_order": 0,
                },
                {
                    "id": "img-priv",
                    "plant_id": "p-1",
                    "storage_bucket": "plant-drafts",
                    "storage_path": "student-1/private.jpg",
                    "alt_text": "Private draft",
                    "is_primary": False,
                    "sort_order": 1,
                },
            ],
            "botanical_glossary": [
                {
                    "id": "g-1",
                    "slug": "pinnate",
                    "term": "Pinnate",
                    "definition": "Leaflets arranged on opposite sides of a central axis.",
                    "category": "Leaf Morphology",
                    "related_terms": ["palmate"],
                    "is_active": True,
                }
            ],
            "audit_logs": [],
        }

    def table(self, name: str) -> _FakeTable:
        return _FakeTable(self, name)


def test_public_discovery_families_collections_related_gallery_map_glossary(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db = _FakeDB()
    monkeypatch.setattr("app.api.v1.routes.public_discovery.get_supabase_public", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.public_discovery.get_supabase_admin", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.plants.get_supabase_public", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.admin.get_supabase_admin", lambda: db)

    # 1. Gallery NEVER exposes private plant-drafts bucket images
    gal = client.get("/api/v1/public/plants/AGF-0001/gallery")
    assert gal.status_code == 200
    assert len(gal.json()["data"]) == 1
    assert "private.jpg" not in str(gal.json()["data"])

    # 2. Related plants excludes self & ranks same-family match
    rel = client.get("/api/v1/public/plants/AGF-0001/related")
    assert rel.status_code == 200
    rel_codes = [p["accession_code"] for p in rel.json()["data"]]
    assert "AGF-0001" not in rel_codes
    assert "AGF-0002" in rel_codes

    # 3. Unapproved draft is NEVER returned publicly
    draft = client.get("/api/v1/public/plants/DRAFT-1")
    assert draft.status_code == 404

    # 4. Families & family detail
    fams = client.get("/api/v1/public/families")
    assert fams.status_code == 200
    assert fams.json()["data"][0]["family"] == "Anacardiaceae"
    assert fams.json()["data"][0]["plant_count"] == 2

    fam_det = client.get("/api/v1/public/families/anacardiaceae")
    assert fam_det.status_code == 200
    assert len(fam_det.json()["data"]["plants"]) == 2

    # 5. Dynamic collections use real counts
    cols = client.get("/api/v1/public/collections")
    assert cols.status_code == 200
    col_map = {c["slug"]: c["plant_count"] for c in cols.json()["data"]}
    assert col_map["native-plants"] == 1
    assert col_map["trees"] == 2
    assert col_map["medicinal-plants"] == 1

    # 6. Map returns ONLY verified stored coordinates (never fabricates p-2)
    mp = client.get("/api/v1/public/map/plants")
    assert mp.status_code == 200
    assert len(mp.json()["data"]) == 1
    assert mp.json()["data"][0]["code"] == "AGF-0001"

    # 7. Glossary search & term lookup
    gl = client.get("/api/v1/public/glossary?q=pinn")
    assert gl.status_code == 200
    assert len(gl.json()["data"]) == 1
    term = client.get("/api/v1/public/glossary/pinnate")
    assert term.status_code == 200
    assert term.json()["data"]["term"] == "Pinnate"

    # 8. Authenticated preview enforces student ownership
    token = make_hs256_token(sub="u")
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: AuthenticatedUser(
            user_id="student-2",
            email="s2@stagnescollege.edu.in",
            full_name="Other Student",
            role="STUDENT",
            token_exp=token_exp,
        ),
    )
    denied = client.get(
        "/api/v1/public/plants/AGF-0001/preview",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert denied.status_code == 403

    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: AuthenticatedUser(
            user_id="student-1",
            email="s1@stagnescollege.edu.in",
            full_name="Owner Student",
            role="STUDENT",
            token_exp=token_exp,
        ),
    )
    ok_prev = client.get(
        "/api/v1/public/plants/AGF-0001/preview",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ok_prev.status_code == 200
    assert ok_prev.json()["data"]["completeness_score"] > 0
    assert "Campus Location Zone" in ok_prev.json()["data"]["missing_fields"]

    # 9. Super Admin glossary create & delete + audit log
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
        "/api/v1/admin/glossary",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "term": "Stipule",
            "category": "Leaf Morphology",
            "definition": "Small leaf-like appendage occurring at the base of a petiole.",
        },
    )
    assert created.status_code == 201
    entry_id = created.json()["data"]["id"]
    deleted = client.delete(
        f"/api/v1/admin/glossary/{entry_id}",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert deleted.status_code == 200
    assert len(db.tables["audit_logs"]) == 2
