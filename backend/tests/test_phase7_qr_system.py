from __future__ import annotations

import concurrent.futures
import io
import re
import threading
import zipfile
from datetime import UTC, datetime
from typing import Any

import pytest
import zxingcpp
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from pypdf import PdfReader

from app.core.security import AuthenticatedUser
from app.services.qr_service import (
    A4LayoutConfig,
    LabelOptions,
    LabelPlantData,
    build_bulk_zip,
    generate_a4_label_sheet_pdf,
    generate_qr_png,
    generate_qr_svg,
    generate_single_label_pdf,
    is_bot_user_agent,
)
from tests.conftest import make_hs256_token


class _FakeResponse:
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
        self._order_col: str | None = None
        self._order_desc = False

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

    def gte(self, col: str, val: Any) -> _FakeTable:
        self._filters.append(("gte", col, val))
        return self

    def or_(self, expr: str) -> _FakeTable:
        self._filters.append(("or", "", expr))
        return self

    def order(self, col: str, desc: bool = False) -> _FakeTable:
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n: int) -> _FakeTable:
        self._limit = n
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and str(row.get(col)) != str(val):
                return False
            if op == "in" and row.get(col) not in val:
                return False
            if op == "is" and val == "null" and row.get(col) is not None:
                return False
            if op == "gte" and str(row.get(col) or "") < str(val):
                return False
            if op == "or":
                clauses = [c.strip() for c in str(val).split(",")]
                hit = False
                for cl in clauses:
                    if ".eq." in cl:
                        c_name, c_val = cl.split(".eq.", 1)
                        if str(row.get(c_name)) == c_val:
                            hit = True
                            break
                if not hit:
                    return False
        return True

    def execute(self) -> _FakeResponse:
        with self._db.lock:
            store = self._db.tables.setdefault(self._name, [])
            if self._op == "insert":
                items = self._payload if isinstance(self._payload, list) else [self._payload]
                out = []
                for item in items:
                    row = dict(item)
                    row.setdefault("id", f"{self._name}-{len(store) + 1}")
                    row.setdefault("created_at", datetime.now(UTC).isoformat())
                    row.setdefault("updated_at", datetime.now(UTC).isoformat())
                    if self._name == "qr_scan_events":
                        row.setdefault("scanned_at", datetime.now(UTC).isoformat())
                    store.append(row)
                    out.append(dict(row))
                return _FakeResponse(out)
            if self._op == "update":
                updated = []
                for row in store:
                    if self._matches(row):
                        row.update(self._payload)
                        updated.append(dict(row))
                return _FakeResponse(updated)
            rows = [dict(r) for r in store if self._matches(r)]
            if self._order_col:
                rows.sort(
                    key=lambda r: str(r.get(self._order_col or "") or ""),
                    reverse=self._order_desc,
                )
            if self._limit is not None:
                rows = rows[: self._limit]
            return _FakeResponse(rows)


class _FakeDB:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.seq = 0
        self.tables: dict[str, list[dict[str, Any]]] = {
            "plants": [
                {
                    "id": "p-approved-1",
                    "accession_code": "SAC-2026-AAA111",
                    "permanent_code": None,
                    "slug": "mangifera-indica-campus",
                    "common_name": "Mango Tree",
                    "scientific_name": "Mangifera indica",
                    "category": "TREE",
                    "approval_status": "APPROVED",
                    "is_published": True,
                    "created_by": "student-1",
                    "summary": "Shade-giving native fruit tree.",
                    "deleted_at": None,
                },
                {
                    "id": "p-pending-2",
                    "accession_code": "SAC-2026-BBB222",
                    "permanent_code": None,
                    "slug": "pending-plant",
                    "common_name": "Pending Shrub",
                    "scientific_name": "Hibiscus rosa-sinensis",
                    "category": "SHRUB",
                    "approval_status": "PENDING_REVIEW",
                    "is_published": False,
                    "created_by": "student-1",
                    "deleted_at": None,
                },
                {
                    "id": "p-archived-3",
                    "accession_code": "SAC-2026-CCC333",
                    "permanent_code": "AGF-0099",
                    "slug": "archived-fern",
                    "common_name": "Archived Fern",
                    "scientific_name": "Nephrolepis exaltata",
                    "category": "FERN",
                    "approval_status": "ARCHIVED",
                    "is_published": False,
                    "created_by": "teacher-1",
                    "deleted_at": None,
                },
            ],
            "qr_codes": [],
            "qr_scan_events": [],
            "qr_exports": [],
            "audit_logs": [],
            "plant_taxonomy": [],
            "plant_locations": [],
            "website_configuration": [{"id": 1, "public_title": "AgnesFlora"}],
        }

    def table(self, name: str) -> _FakeTable:
        return _FakeTable(self, name)

    def rpc(self, name: str, _params: dict[str, Any]) -> Any:
        if name == "allocate_next_agf_code":
            db = self

            class _Rpc:
                def execute(self) -> _FakeResponse:
                    with db.lock:
                        db.seq += 1
                        return _FakeResponse(f"AGF-{db.seq:04d}")

            return _Rpc()
        raise RuntimeError(f"Unknown RPC: {name}")


def _decode_qr_png(png_bytes: bytes) -> list[str]:
    img = Image.open(io.BytesIO(png_bytes))
    results = zxingcpp.read_barcodes(img)
    return [r.text for r in results]


def _make_user(role: str, user_id: str) -> AuthenticatedUser:
    return AuthenticatedUser(
        user_id=user_id,
        email=f"{user_id}@stagnescollege.edu.in",
        full_name=f"User {user_id}",
        role=role,  # type: ignore[arg-type]
        token_exp=9999999999,
    )


def test_qr_png_svg_and_real_barcode_decoding() -> None:
    target = "https://agnesflora.in/p/AGF-0001"
    png_bytes = generate_qr_png(target, error_correction="H", box_size=12, border=4)
    decoded = _decode_qr_png(png_bytes)
    assert decoded == [target]

    svg_bytes = generate_qr_svg(target, error_correction="Q", border=4)
    svg_text = svg_bytes.decode("utf-8")
    assert "<svg" in svg_text
    assert "<rect " in svg_text
    assert "<path " in svg_text


def _decode_pdf_page_qrs(page: Any, scale: float = 4.0) -> list[str]:
    """Decode both raster and vector-path QR codes drawn on a PDF page via zxing-cpp."""
    found: list[str] = []
    for img_file in page.images:
        found.extend(_decode_qr_png(img_file.data))
    if found:
        return found

    page_w = float(page.mediabox.width)
    page_h = float(page.mediabox.height)
    img = Image.new("RGB", (int(page_w * scale) + 4, int(page_h * scale) + 4), "white")
    draw = ImageDraw.Draw(img)
    content = page.get_contents().get_data().decode("latin1", errors="ignore")
    # Parse only the combined QR vector path blocks: filled dark rectangles before 'f'
    num = r"(-?\d+(?:\.\d+)?)"
    rect_re = re.compile(rf"{num}\s+{num}\s+{num}\s+{num}\s+re")
    for block in re.split(r"\bf\b", content):
        rects = rect_re.findall(block)
        if len(rects) < 50:
            continue
        for xs, ys, ws, hs in rects:
            x, y, w, h = float(xs), float(ys), float(ws), float(hs)
            x0, x1 = x * scale, (x + w) * scale
            y0, y1 = (page_h - (y + h)) * scale, (page_h - y) * scale
            draw.rectangle([x0, y0, x1, y1], fill="black")
    results = zxingcpp.read_barcodes(img)
    return [r.text for r in results]


def test_pdf_templates_a4_multilabel_and_zip_decode_every_qr() -> None:
    sample_plants = [
        LabelPlantData(
            permanent_code=f"AGF-{i:04d}",
            permanent_url=f"https://agnesflora.in/p/AGF-{i:04d}",
            common_name=(
                "Extraordinarily Long Common Name For Coastal Malabar Heritage Botanical Tree"
                if i == 1
                else f"Botanical Specimen {i}"
            ),
            scientific_name=f"Species specimenius var. campus {i}",
            family="Anacardiaceae",
            location_name="Main Quad Garden",
            description="Educational campus description for students and visitors.",
        )
        for i in range(1, 10)
    ]

    # Single PDF across all 4 templates — decode vector QR modules directly via zxing-cpp
    for tmpl in ("STANDARD", "COMPACT", "DETAILED", "QR_ONLY"):
        pdf_bytes = generate_single_label_pdf(
            sample_plants[0],
            LabelOptions(template=tmpl),  # type: ignore[arg-type]
        )
        reader = PdfReader(io.BytesIO(pdf_bytes))
        assert len(reader.pages) == 1
        found_urls = _decode_pdf_page_qrs(reader.pages[0])
        assert "https://agnesflora.in/p/AGF-0001" in found_urls

    # A4 sheets for 2, 4, 6, 8, 10 labels per page
    for per_page in (2, 4, 6, 8, 10):
        pdf_bytes = generate_a4_label_sheet_pdf(
            sample_plants,
            LabelOptions(template="STANDARD"),
            A4LayoutConfig(labels_per_page=per_page),
        )
        reader = PdfReader(io.BytesIO(pdf_bytes))
        expected_pages = (len(sample_plants) + per_page - 1) // per_page
        assert len(reader.pages) == expected_pages

    # Verify all vector QR codes in a 6-per-page A4 sheet decode accurately
    a4_bytes = generate_a4_label_sheet_pdf(
        sample_plants[:6],
        LabelOptions(template="STANDARD"),
        A4LayoutConfig(labels_per_page=6),
    )
    a4_reader = PdfReader(io.BytesIO(a4_bytes))
    decoded_set = set(_decode_pdf_page_qrs(a4_reader.pages[0]))
    for i in range(1, 7):
        assert f"https://agnesflora.in/p/AGF-{i:04d}" in decoded_set

    # Bulk ZIP export (PNG)
    zip_bytes, failed = build_bulk_zip(
        sample_plants[:3], LabelOptions(template="STANDARD"), asset_format="PNG"
    )
    assert failed == []
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        names = sorted(zf.namelist())
        assert names == ["AGF-0001.png", "AGF-0002.png", "AGF-0003.png"]
        for i in range(1, 4):
            assert _decode_qr_png(zf.read(f"AGF-{i:04d}.png")) == [
                f"https://agnesflora.in/p/AGF-{i:04d}"
            ]


def test_atomic_concurrent_id_generation_has_no_duplicates() -> None:
    db = _FakeDB()
    codes: list[str] = []

    def _alloc(_i: int) -> str:
        return str(db.rpc("allocate_next_agf_code", {}).execute().data)

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        codes = list(pool.map(_alloc, range(60)))

    assert len(codes) == 60
    assert len(set(codes)) == 60
    assert all(c.startswith("AGF-") for c in codes)


def test_qr_permissions_lifecycle_public_states_and_analytics(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db = _FakeDB()
    monkeypatch.setattr("app.api.v1.routes.qr.get_supabase_admin", lambda: db)
    monkeypatch.setattr("app.api.v1.routes.qr.get_supabase_public", lambda: db)
    fake_settings = type(
        "S",
        (),
        {
            "public_web_url": "https://agnesflora.in",
            "is_supabase_admin_configured": False,
            "qr_visitor_hash_salt": "salt-test",
            "qr_scan_dedupe_window_seconds": 1800,
            "qr_export_ttl_hours": 24,
            "qr_bulk_max_items": 100,
            "cache_qr_ttl_seconds": 300,
        },
    )()
    monkeypatch.setattr("app.api.v1.routes.qr.get_settings", lambda: fake_settings)
    monkeypatch.setattr("app.services.qr_service.get_settings", lambda: fake_settings)

    token = make_hs256_token(sub="u")

    # 1. Pending plant cannot get QR
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: _make_user("STUDENT", "student-1"),
    )
    pending_res = client.post(
        "/api/v1/qr/plants/p-pending-2/generate",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert pending_res.status_code == 409

    # 2. Other student cannot generate QR for student-1's approved plant
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: _make_user("STUDENT", "student-2"),
    )
    denied = client.post(
        "/api/v1/qr/plants/p-approved-1/generate",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert denied.status_code == 403

    # 3. Owner student generates permanent AGF-0001 QR; repeat returns identical ID
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: _make_user("STUDENT", "student-1"),
    )
    gen1 = client.post(
        "/api/v1/qr/plants/p-approved-1/generate",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert gen1.status_code == 200
    body1 = gen1.json()["data"]
    assert body1["code"] == "AGF-0001"
    assert body1["permanent_url"] == "https://agnesflora.in/p/AGF-0001"
    assert body1["newly_created"] is True

    gen2 = client.post(
        "/api/v1/qr/plants/p-approved-1/generate",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert gen2.status_code == 200
    assert gen2.json()["data"]["code"] == "AGF-0001"
    assert gen2.json()["data"]["newly_created"] is False

    # 4. PNG download actually decodes to permanent URL
    dl = client.get(
        "/api/v1/qr/plants/p-approved-1/download?format=png",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert dl.status_code == 200
    assert _decode_qr_png(dl.content) == ["https://agnesflora.in/p/AGF-0001"]

    # 5. Archived public QR returns ARCHIVED status (no silent redirect)
    arch = client.get("/api/v1/qr/public/AGF-0099")
    assert arch.status_code == 200
    assert arch.json()["data"]["status"] == "ARCHIVED"
    assert arch.json()["data"]["code"] == "AGF-0099"

    # 6. Super Admin can disable & restore QR mapping preserving AGF-0001
    monkeypatch.setattr(
        "app.core.security.load_authoritative_profile",
        lambda user_id, token_exp=None: _make_user("SUPER_ADMIN", "admin-1"),
    )
    dis = client.post(
        "/api/v1/qr/plants/p-approved-1/disable",
        headers={"Authorization": f"Bearer {token}"},
        json={"reason": "Plaque verification hold"},
    )
    assert dis.status_code == 200
    assert dis.json()["data"]["status"] == "DISABLED"

    pub_dis = client.get("/api/v1/qr/public/AGF-0001")
    assert pub_dis.status_code == 200
    assert pub_dis.json()["data"]["status"] == "DISABLED"

    rest = client.post(
        "/api/v1/qr/plants/p-approved-1/restore",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert rest.status_code == 200
    assert rest.json()["data"]["status"] == "ACTIVE"
    assert rest.json()["data"]["code"] == "AGF-0001"

    # 7. Bot filtering & internal preview exclusion
    assert is_bot_user_agent("Googlebot/2.1") is True
    assert is_bot_user_agent("Mozilla/5.0 (Linux; Android 14)") is False

    bot_scan = client.post(
        "/api/v1/qr/public/AGF-0001/scan",
        headers={"User-Agent": "WhatsApp/2.24"},
        json={"source": "WEB", "event_type": "QR_SCAN"},
    )
    assert bot_scan.status_code == 200
    assert bot_scan.json()["data"]["recorded"] is False
    assert bot_scan.json()["data"]["reason"] == "bot_filtered"

    internal_scan = client.post(
        "/api/v1/qr/public/AGF-0001/scan",
        headers={"User-Agent": "Mozilla/5.0", "X-AgnesFlora-Internal-Preview": "1"},
        json={"source": "ANDROID_APP", "event_type": "QR_SCAN"},
    )
    assert internal_scan.json()["data"]["recorded"] is False
    assert internal_scan.json()["data"]["reason"] == "internal_preview_excluded"

    # 8. Seed a genuine non-bot scan event & verify analytics + CSV export
    db.tables["qr_scan_events"].append(
        {
            "id": "ev-real-1",
            "qr_code_id": body1["id"],
            "plant_id": "p-approved-1",
            "event_type": "QR_SCAN",
            "source": "WEB",
            "dedupe_key": "hash-abc",
            "is_bot": False,
            "is_internal": False,
            "scanned_at": datetime.now(UTC).isoformat(),
        }
    )
    db.tables["qr_scan_events"].append(
        {
            "id": "ev-bot-1",
            "qr_code_id": body1["id"],
            "plant_id": "p-approved-1",
            "event_type": "QR_SCAN",
            "source": "WEB",
            "dedupe_key": "hash-bot",
            "is_bot": True,
            "is_internal": False,
            "scanned_at": datetime.now(UTC).isoformat(),
        }
    )
    ov = client.get(
        "/api/v1/qr/analytics/overview?days=30",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ov.status_code == 200
    assert ov.json()["data"]["total_scans"] == 1
    assert ov.json()["data"]["approximate_unique_visits"] == 1

    csv_res = client.get(
        "/api/v1/qr/analytics/history/export.csv",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert csv_res.status_code == 200
    assert "AGF-0001" in csv_res.text

    # 9. Bulk A4 PDF export succeeds via endpoint
    bulk_res = client.post(
        "/api/v1/qr/bulk/export",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "plant_ids": ["p-approved-1"],
            "export_format": "PDF_A4",
            "template": "STANDARD",
            "layout": {"labels_per_page": 6},
        },
    )
    assert bulk_res.status_code == 200
    assert bulk_res.headers["content-type"].startswith("application/pdf")
    reader = PdfReader(io.BytesIO(bulk_res.content))
    assert len(reader.pages) == 1
    decoded_bulk = set(_decode_pdf_page_qrs(reader.pages[0]))
    assert "https://agnesflora.in/p/AGF-0001" in decoded_bulk
