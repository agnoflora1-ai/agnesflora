from __future__ import annotations

import hashlib
import io
import logging
import re
import time
import zipfile
from dataclasses import dataclass, field
from typing import Any, Literal

import qrcode
import qrcode.constants
from qrcode.image.svg import SvgPathImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfgen import canvas

from app.core.config import get_settings

logger = logging.getLogger("agnesflora.qr_service")

QRErrorCorrection = Literal["L", "M", "Q", "H"]
LabelTemplate = Literal["STANDARD", "COMPACT", "DETAILED", "QR_ONLY"]
ExportFormat = Literal["PNG", "SVG", "PDF_INDIVIDUAL", "PDF_A4", "ZIP"]

_EC_MAP: dict[str, int] = {
    "L": qrcode.constants.ERROR_CORRECT_L,
    "M": qrcode.constants.ERROR_CORRECT_M,
    "Q": qrcode.constants.ERROR_CORRECT_Q,
    "H": qrcode.constants.ERROR_CORRECT_H,
}

# Predefined A4 grids for 2, 4, 6, 8, 10 labels per page
A4_LAYOUT_PRESETS: dict[int, tuple[int, int]] = {
    2: (1, 2),
    4: (2, 2),
    6: (2, 3),
    8: (2, 4),
    10: (2, 5),
}

_BOT_UA_RE = re.compile(
    r"(bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|"
    r"slackbot|discordbot|twitterbot|linkedinbot|embedly|lighthouse|pagespeed|"
    r"headlesschrome|phantomjs|python-requests|python-httpx|curl/|wget/|go-http-client|"
    r"java/|uptime|pingdom|monitoring)",
    re.IGNORECASE,
)

FOREST_HEX = "#0D3B2E"
EMERALD_HEX = "#1B6B4F"
SAGE_HEX = "#7FA18C"
IVORY_HEX = "#F8F6F0"
DARK_TEXT_HEX = "#0D241C"
MUTED_TEXT_HEX = "#4E685D"


@dataclass
class LabelPlantData:
    permanent_code: str
    permanent_url: str
    common_name: str
    scientific_name: str
    family: str | None = None
    location_name: str | None = None
    description: str | None = None
    photo_bytes: bytes | None = None


@dataclass
class LabelOptions:
    template: LabelTemplate = "STANDARD"
    include_photo: bool = True
    include_location: bool = True
    include_description: bool = True
    include_college_branding: bool = True
    brand_title: str = "AgnesFlora"
    institution_name: str = "St. Agnes College (Autonomous), Mangaluru"
    error_correction: QRErrorCorrection = "H"
    logo_bytes: bytes | None = None


@dataclass
class A4LayoutConfig:
    labels_per_page: int | None = 6
    columns: int | None = None
    rows: int | None = None
    label_width_mm: float | None = None
    label_height_mm: float | None = None
    h_spacing_mm: float = 6.0
    v_spacing_mm: float = 6.0
    margin_mm: float = 10.0
    extra: dict[str, Any] = field(default_factory=dict)

    def resolve_grid(self) -> tuple[int, int]:
        if self.columns and self.rows:
            return max(1, min(6, int(self.columns))), max(1, min(10, int(self.rows)))
        if self.labels_per_page in A4_LAYOUT_PRESETS:
            return A4_LAYOUT_PRESETS[int(self.labels_per_page)]
        return A4_LAYOUT_PRESETS[6]


def build_permanent_url(permanent_code: str, base_url: str | None = None) -> str:
    """Build the canonical permanent public HTTPS/HTTP URL for a plant QR code."""
    settings = get_settings()
    origin = (base_url or settings.public_web_url).rstrip("/")
    clean_code = permanent_code.strip()
    return f"{origin}/p/{clean_code}"


def allocate_next_permanent_code(client: Any) -> str:
    """Atomically allocate the next AGF-XXXX code from PostgreSQL sequence RPC."""
    res = client.rpc("allocate_next_agf_code", {}).execute()
    data = res.data
    if isinstance(data, str) and re.match(r"^AGF-\d{4,}$", data):
        return data
    if isinstance(data, list) and data and isinstance(data[0], str):
        return data[0]
    raise RuntimeError(f"Unexpected response from allocate_next_agf_code RPC: {data!r}")


def is_bot_user_agent(user_agent: str | None) -> bool:
    if not user_agent or not user_agent.strip():
        return False
    return bool(_BOT_UA_RE.search(user_agent))


def compute_visitor_hash(salt: str, client_ip: str, user_agent: str | None) -> str | None:
    if not salt:
        return None
    raw = f"{salt}:{client_ip}:{(user_agent or '')[:64]}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def compute_dedupe_key(
    salt: str,
    plant_code: str,
    client_ip: str,
    user_agent: str | None,
    window_seconds: int = 1800,
    now_ts: float | None = None,
) -> str:
    """Privacy-safe time-bucketed deduplication key (no raw IP or PII stored)."""
    ts = now_ts if now_ts is not None else time.time()
    bucket = int(ts // max(60, window_seconds))
    effective_salt = salt or "agnesflora-default-ephemeral"
    raw = f"{effective_salt}:{plant_code}:{client_ip}:{(user_agent or '')[:64]}:{bucket}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def generate_qr_png(
    url: str,
    *,
    error_correction: QRErrorCorrection = "H",
    box_size: int = 12,
    border: int = 4,
    fill_color: str = FOREST_HEX,
    back_color: str = "#FFFFFF",
) -> bytes:
    """Generate a high-resolution, standards-compliant PNG QR code with quiet zone."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=_EC_MAP.get(error_correction, qrcode.constants.ERROR_CORRECT_H),
        box_size=max(4, min(32, box_size)),
        border=max(4, border),
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color=fill_color, back_color=back_color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def generate_qr_svg(
    url: str,
    *,
    error_correction: QRErrorCorrection = "H",
    border: int = 4,
    fill_color: str = FOREST_HEX,
) -> bytes:
    """Generate a resolution-independent SVG QR code preserving full quiet zone."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=_EC_MAP.get(error_correction, qrcode.constants.ERROR_CORRECT_H),
        box_size=10,
        border=max(4, border),
        image_factory=SvgPathImage,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color=fill_color)
    buf = io.BytesIO()
    img.save(buf)
    svg_text = buf.getvalue().decode("utf-8")
    # Ensure white background rect so SVG prints cleanly on any surface
    if "<rect " not in svg_text and "<path " in svg_text:
        svg_text = svg_text.replace(
            "<path ",
            '<rect width="100%" height="100%" fill="#FFFFFF"/><path ',
            1,
        )
    return svg_text.encode("utf-8")


def _draw_wrapped_text(
    c: canvas.Canvas,
    text: str,
    x: float,
    y: float,
    max_width: float,
    font_name: str,
    font_size: float,
    leading: float,
    max_lines: int,
    color_hex: str,
) -> float:
    """Draw wrapped text cleanly inside max_width and max_lines; returns next baseline y."""
    c.setFont(font_name, font_size)
    c.setFillColor(colors.HexColor(color_hex))
    lines = simpleSplit(text or "", font_name, font_size, max_width)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        lines[-1] = (last[:-3] + "...") if len(last) > 3 else "..."
    curr_y = y
    for line in lines:
        c.drawString(x, curr_y, line)
        curr_y -= leading
    return curr_y


def _draw_label_card(
    c: canvas.Canvas,
    plant: LabelPlantData,
    opts: LabelOptions,
    x: float,
    y: float,
    w: float,
    h: float,
) -> None:
    """Render one botanical QR label strictly within (x, y, w, h) with square QR."""
    pad = max(3 * mm, min(w, h) * 0.055)
    c.saveState()

    # Outer card background & crisp botanical border
    c.setFillColor(colors.white)
    c.setStrokeColor(colors.HexColor(SAGE_HEX))
    c.setLineWidth(0.9)
    c.roundRect(x, y, w, h, 3 * mm, stroke=1, fill=1)

    qr_fill = "#000000" if opts.template == "QR_ONLY" else FOREST_HEX
    qr_png = generate_qr_png(
        plant.permanent_url,
        error_correction=opts.error_correction,
        box_size=10,
        border=4,
        fill_color=qr_fill,
        back_color="#FFFFFF",
    )
    qr_reader = ImageReader(io.BytesIO(qr_png))

    if opts.template == "QR_ONLY":
        max_qr = min(w - 2 * pad, h - 2 * pad - 11 * mm)
        qr_size = max(12 * mm, max_qr)
        qr_x = x + (w - qr_size) / 2
        qr_y = y + h - pad - qr_size
        c.drawImage(qr_reader, qr_x, qr_y, width=qr_size, height=qr_size, preserveAspectRatio=True)

        c.setFont("Helvetica-Bold", max(7, min(11, h * 0.09)))
        c.setFillColor(colors.HexColor(DARK_TEXT_HEX))
        c.drawCentredString(x + w / 2, y + pad + 4.2 * mm, plant.permanent_code)

        c.setFont("Helvetica", max(5.5, min(7.5, h * 0.055)))
        c.setFillColor(colors.HexColor(MUTED_TEXT_HEX))
        short_url = plant.permanent_url.replace("https://", "").replace("http://", "")
        if len(short_url) > 36:
            short_url = short_url[:33] + "..."
        c.drawCentredString(x + w / 2, y + pad + 0.8 * mm, short_url)
        c.restoreState()
        return

    # Forest green top header strip
    header_h = max(7.5 * mm, min(14 * mm, h * 0.17))
    c.setFillColor(colors.HexColor(FOREST_HEX))
    c.roundRect(x, y + h - header_h, w, header_h, 3 * mm, stroke=0, fill=1)
    # Square off bottom corners of header strip
    c.rect(x, y + h - header_h, w, header_h / 2, stroke=0, fill=1)

    text_x = x + pad
    if opts.logo_bytes and opts.include_college_branding:
        try:
            logo_h = header_h - 2.4 * mm
            c.drawImage(
                ImageReader(io.BytesIO(opts.logo_bytes)),
                x + pad,
                y + h - header_h + 1.2 * mm,
                width=logo_h,
                height=logo_h,
                preserveAspectRatio=True,
                mask="auto",
            )
            text_x += logo_h + 2 * mm
        except Exception:
            pass

    if opts.include_college_branding:
        brand_size = max(7, min(12, header_h * 0.44))
        c.setFont("Helvetica-Bold", brand_size)
        c.setFillColor(colors.HexColor(IVORY_HEX))
        c.drawString(text_x, y + h - header_h * 0.46, opts.brand_title)
        sub_size = max(5, min(7.5, header_h * 0.25))
        c.setFont("Helvetica", sub_size)
        c.setFillColor(colors.HexColor("#C9DACF"))
        c.drawString(text_x, y + h - header_h * 0.80, opts.institution_name)

    # Plant ID badge on right side of header
    id_size = max(6.5, min(10, header_h * 0.36))
    c.setFont("Courier-Bold", id_size)
    c.setFillColor(colors.HexColor(IVORY_HEX))
    c.drawRightString(x + w - pad, y + h - header_h * 0.62, plant.permanent_code)

    body_top = y + h - header_h - pad * 0.85
    body_bottom = y + pad
    body_h = max(12 * mm, body_top - body_bottom)

    # Square QR code anchored on the right side
    qr_target = min(body_h - 4.5 * mm, w * (0.36 if opts.template == "COMPACT" else 0.34))
    qr_size = max(16 * mm, qr_target)
    qr_x = x + w - pad - qr_size
    qr_y = body_bottom + 4.2 * mm
    c.drawImage(qr_reader, qr_x, qr_y, width=qr_size, height=qr_size, preserveAspectRatio=True)

    c.setFont("Helvetica-Bold", max(5, min(6.5, qr_size * 0.16)))
    c.setFillColor(colors.HexColor(EMERALD_HEX))
    c.drawCentredString(qr_x + qr_size / 2, body_bottom + 1.0 * mm, "SCAN TO DISCOVER")

    # Left column botanical content
    left_w = max(20 * mm, qr_x - x - pad * 1.6)
    curr_y = body_top - 1 * mm

    name_size = max(8.5, min(14, body_h * 0.22))
    curr_y = _draw_wrapped_text(
        c,
        plant.common_name,
        x + pad,
        curr_y,
        left_w,
        "Times-Bold",
        name_size,
        name_size * 1.18,
        2,
        DARK_TEXT_HEX,
    )

    sci_size = max(7, min(10.5, body_h * 0.15))
    curr_y = _draw_wrapped_text(
        c,
        plant.scientific_name,
        x + pad,
        curr_y - 0.5 * mm,
        left_w,
        "Times-Italic",
        sci_size,
        sci_size * 1.2,
        2,
        EMERALD_HEX,
    )

    if opts.template != "COMPACT" and plant.family:
        curr_y = _draw_wrapped_text(
            c,
            f"Family: {plant.family}",
            x + pad,
            curr_y - 0.5 * mm,
            left_w,
            "Helvetica",
            max(6, min(8, body_h * 0.11)),
            max(7.2, min(9.5, body_h * 0.13)),
            1,
            MUTED_TEXT_HEX,
        )

    if (
        opts.template == "DETAILED"
        and opts.include_description
        and plant.description
        and curr_y > body_bottom + 10 * mm
    ):
        curr_y = _draw_wrapped_text(
            c,
            plant.description,
            x + pad,
            curr_y - 1.2 * mm,
            left_w,
            "Helvetica",
            max(5.5, min(7.2, body_h * 0.095)),
            max(6.8, min(8.6, body_h * 0.115)),
            3,
            DARK_TEXT_HEX,
        )

    if opts.include_photo and plant.photo_bytes and opts.template in ("STANDARD", "DETAILED"):
        avail_h = curr_y - (body_bottom + 5 * mm)
        if avail_h >= 12 * mm:
            try:
                thumb = min(avail_h, left_w * 0.48, 22 * mm)
                c.drawImage(
                    ImageReader(io.BytesIO(plant.photo_bytes)),
                    x + pad,
                    body_bottom + 4.5 * mm,
                    width=thumb,
                    height=thumb,
                    preserveAspectRatio=True,
                )
            except Exception:
                pass

    if opts.include_location and plant.location_name:
        _draw_wrapped_text(
            c,
            f"Location: {plant.location_name}",
            x + pad,
            body_bottom + 1.6 * mm,
            left_w,
            "Helvetica",
            max(5.5, min(7.2, body_h * 0.095)),
            7.2,
            1,
            MUTED_TEXT_HEX,
        )

    c.restoreState()


def generate_single_label_pdf(
    plant: LabelPlantData,
    opts: LabelOptions,
    *,
    width_mm: float = 100.0,
    height_mm: float = 65.0,
) -> bytes:
    """Generate an individual print-ready botanical label PDF."""
    w = max(50.0, min(210.0, width_mm)) * mm
    h = max(35.0, min(297.0, height_mm)) * mm
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(w, h))
    c.setTitle(f"AgnesFlora Label - {plant.permanent_code}")
    c.setAuthor("AgnesFlora - St. Agnes College (Autonomous)")
    _draw_label_card(c, plant, opts, 2 * mm, 2 * mm, w - 4 * mm, h - 4 * mm)
    c.showPage()
    c.save()
    return buf.getvalue()


def generate_a4_label_sheet_pdf(
    plants: list[LabelPlantData],
    opts: LabelOptions,
    layout: A4LayoutConfig | None = None,
) -> bytes:
    """Generate a multi-page A4 label sheet PDF supporting 2/4/6/8/10 or custom grids."""
    cfg = layout or A4LayoutConfig()
    cols, rows = cfg.resolve_grid()
    page_w, page_h = A4
    margin = max(4.0, min(25.0, cfg.margin_mm)) * mm
    h_gap = max(0.0, min(20.0, cfg.h_spacing_mm)) * mm
    v_gap = max(0.0, min(20.0, cfg.v_spacing_mm)) * mm

    usable_w = page_w - 2 * margin - (cols - 1) * h_gap
    usable_h = page_h - 2 * margin - (rows - 1) * v_gap
    cell_w = (cfg.label_width_mm * mm) if cfg.label_width_mm else usable_w / cols
    cell_h = (cfg.label_height_mm * mm) if cfg.label_height_mm else usable_h / rows
    cell_w = min(cell_w, usable_w / cols)
    cell_h = min(cell_h, usable_h / rows)

    per_page = cols * rows
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setTitle("AgnesFlora Botanical QR Label Sheet (A4)")
    c.setAuthor("AgnesFlora - St. Agnes College (Autonomous)")

    if not plants:
        c.setFont("Helvetica", 11)
        c.setFillColor(colors.HexColor(MUTED_TEXT_HEX))
        c.drawCentredString(page_w / 2, page_h / 2, "No approved plants selected.")
        c.showPage()
        c.save()
        return buf.getvalue()

    for idx, plant in enumerate(plants):
        if idx > 0 and idx % per_page == 0:
            c.showPage()
        slot = idx % per_page
        col = slot % cols
        row = slot // cols
        x = margin + col * (cell_w + h_gap)
        y = page_h - margin - (row + 1) * cell_h - row * v_gap
        _draw_label_card(c, plant, opts, x, y, cell_w, cell_h)

    c.showPage()
    c.save()
    return buf.getvalue()


def build_bulk_zip(
    plants: list[LabelPlantData],
    opts: LabelOptions,
    *,
    asset_format: Literal["PNG", "SVG", "PDF_INDIVIDUAL"] = "PNG",
) -> tuple[bytes, list[dict[str, str]]]:
    """Build a ZIP archive of individual QR assets and track per-item failures safely."""
    buf = io.BytesIO()
    failed: list[dict[str, str]] = []
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for plant in plants:
            safe_code = re.sub(r"[^A-Za-z0-9_-]", "_", plant.permanent_code)
            try:
                if asset_format == "SVG":
                    data = generate_qr_svg(
                        plant.permanent_url, error_correction=opts.error_correction
                    )
                    zf.writestr(f"{safe_code}.svg", data)
                elif asset_format == "PDF_INDIVIDUAL":
                    data = generate_single_label_pdf(plant, opts)
                    zf.writestr(f"{safe_code}_label.pdf", data)
                else:
                    data = generate_qr_png(
                        plant.permanent_url,
                        error_correction=opts.error_correction,
                        box_size=12,
                        border=4,
                    )
                    zf.writestr(f"{safe_code}.png", data)
            except Exception as exc:
                failed.append({"code": plant.permanent_code, "error": str(exc)})
    return buf.getvalue(), failed
