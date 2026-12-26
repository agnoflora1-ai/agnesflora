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
FOREST_MID_HEX = "#165241"
EMERALD_HEX = "#1B6B4F"
SAGE_HEX = "#8FAA98"
SAGE_SOFT_HEX = "#EBF2ED"
SAGE_BORDER_HEX = "#C7D7CC"
GOLD_HEX = "#B8974E"
GOLD_SOFT_HEX = "#D8C597"
IVORY_HEX = "#FCFBF7"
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


def normalize_brand_title(raw: str | None) -> str:
    """Keep the short brand wordmark on QR labels without duplicating the college subtitle."""
    if not raw or not raw.strip():
        return "AgnesFlora"
    cleaned = raw.strip()
    # Strip duplicated institution suffix such as " — St. Agnes College (Autonomous)"
    parts = re.split(r"\s*[—–-]\s*St\.\s*Agnes\b", cleaned, maxsplit=1, flags=re.IGNORECASE)
    short = parts[0].strip() if parts else cleaned
    if not short:
        return "AgnesFlora"
    return short[:36]


def _draw_leaf_emblem(
    c: canvas.Canvas, cx: float, cy: float, size: float, fill_hex: str, vein_hex: str
) -> None:
    """Draw a minimal crisp vector botanical leaf mark centered at (cx, cy)."""
    c.saveState()
    s = size / 2.0
    p = c.beginPath()
    p.moveTo(cx - s * 0.55, cy - s * 0.72)
    p.curveTo(
        cx - s * 0.92,
        cy + s * 0.08,
        cx - s * 0.25,
        cy + s * 0.85,
        cx + s * 0.72,
        cy + s * 0.78,
    )
    p.curveTo(
        cx + s * 0.82,
        cy - s * 0.15,
        cx + s * 0.25,
        cy - s * 0.82,
        cx - s * 0.55,
        cy - s * 0.72,
    )
    p.close()
    c.setFillColor(colors.HexColor(fill_hex))
    c.drawPath(p, stroke=0, fill=1)

    c.setStrokeColor(colors.HexColor(vein_hex))
    c.setLineWidth(max(0.45, size * 0.07))
    c.setLineCap(1)
    c.line(cx - s * 0.45, cy - s * 0.6, cx + s * 0.42, cy + s * 0.46)
    c.restoreState()


def _draw_vector_qr(
    c: canvas.Canvas,
    url: str,
    x: float,
    y: float,
    size: float,
    *,
    error_correction: QRErrorCorrection = "H",
    fill_color: str = FOREST_HEX,
    quiet_modules: int = 3,
    show_corner_ticks: bool = True,
) -> None:
    """Draw a razor-sharp 100% vector QR code inside a white rounded pedestal.

    Uses ReportLab vector path rectangles so printed PDFs stay crisp at any DPI
    with zero raster blur, zero anti-aliasing seams, and guaranteed square modules.
    """
    qr = qrcode.QRCode(
        version=None,
        error_correction=_EC_MAP.get(error_correction, qrcode.constants.ERROR_CORRECT_H),
        box_size=1,
        border=0,
    )
    qr.add_data(url)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    n = len(matrix)
    quiet = max(2, quiet_modules)
    total_modules = n + 2 * quiet
    mod = size / float(total_modules)
    # Tiny overlap eliminates sub-pixel white hairlines between adjacent dark modules
    eps = mod * 0.035

    c.saveState()
    # White pedestal with delicate sage border
    radius = max(1.4 * mm, min(2.6 * mm, size * 0.075))
    c.setFillColor(colors.white)
    c.setStrokeColor(colors.HexColor(SAGE_BORDER_HEX))
    c.setLineWidth(0.65)
    c.roundRect(x, y, size, size, radius, stroke=1, fill=1)

    if show_corner_ticks:
        tick = max(1.6 * mm, size * 0.085)
        inset = 0.0
        c.setStrokeColor(colors.HexColor(GOLD_HEX))
        c.setLineWidth(0.95)
        c.setLineCap(1)
        # Subtle L-shaped framing accents outside the quiet zone
        # Top-left
        c.line(x + inset, y + size - tick, x + inset, y + size - radius * 0.65)
        c.line(x + radius * 0.65, y + size - inset, x + tick, y + size - inset)
        # Top-right
        c.line(x + size - inset, y + size - tick, x + size - inset, y + size - radius * 0.65)
        c.line(x + size - tick, y + size - inset, x + size - radius * 0.65, y + size - inset)
        # Bottom-left
        c.line(x + inset, y + radius * 0.65, x + inset, y + tick)
        c.line(x + radius * 0.65, y + inset, x + tick, y + inset)
        # Bottom-right
        c.line(x + size - inset, y + radius * 0.65, x + size - inset, y + tick)
        c.line(x + size - tick, y + inset, x + size - radius * 0.65, y + inset)

    # Draw dark QR modules as a single combined vector path (row runs merged for small PDFs)
    c.setFillColor(colors.HexColor(fill_color))
    path = c.beginPath()
    origin_x = x + quiet * mod
    top_y = y + size - quiet * mod
    for r_idx, row in enumerate(matrix):
        c_idx = 0
        row_y = top_y - (r_idx + 1) * mod
        while c_idx < n:
            if row[c_idx]:
                start = c_idx
                while c_idx < n and row[c_idx]:
                    c_idx += 1
                run_w = (c_idx - start) * mod
                path.rect(
                    origin_x + start * mod,
                    row_y,
                    run_w + (eps if c_idx < n else 0.0),
                    mod + (eps if r_idx + 1 < n else 0.0),
                )
            else:
                c_idx += 1
    c.drawPath(path, stroke=0, fill=1)
    c.restoreState()


def _format_display_url(url: str, max_chars: int = 42) -> str:
    short = url.replace("https://", "").replace("http://", "").rstrip("/")
    if len(short) > max_chars:
        return short[: max_chars - 3] + "..."
    return short


def _draw_label_card(
    c: canvas.Canvas,
    plant: LabelPlantData,
    opts: LabelOptions,
    x: float,
    y: float,
    w: float,
    h: float,
) -> None:
    """Render one aesthetic, vector-crisp botanical QR label strictly within (x, y, w, h)."""
    card_r = max(2.2 * mm, min(3.8 * mm, min(w, h) * 0.055))
    pad = max(3.0 * mm, min(w, h) * 0.058)
    c.saveState()

    # Outer warm-ivory card with sage border
    c.setFillColor(colors.HexColor(IVORY_HEX))
    c.setStrokeColor(colors.HexColor(SAGE_HEX))
    c.setLineWidth(0.95)
    c.roundRect(x, y, w, h, card_r, stroke=1, fill=1)

    # Delicate inner antique-gold hairline border
    inset = 1.05 * mm
    c.setStrokeColor(colors.HexColor(GOLD_SOFT_HEX))
    c.setLineWidth(0.45)
    c.roundRect(
        x + inset,
        y + inset,
        w - 2 * inset,
        h - 2 * inset,
        max(1.4 * mm, card_r - inset * 0.65),
        stroke=1,
        fill=0,
    )

    if opts.template == "QR_ONLY":
        top_space = pad * 1.1
        bottom_band = max(12.5 * mm, min(18 * mm, h * 0.24))
        max_qr = min(w - 2 * pad - 2 * mm, h - top_space - bottom_band)
        qr_size = max(16 * mm, max_qr)
        qr_x = x + (w - qr_size) / 2
        qr_y = y + bottom_band + (h - top_space - bottom_band - qr_size) / 2
        _draw_vector_qr(
            c,
            plant.permanent_url,
            qr_x,
            qr_y,
            qr_size,
            error_correction=opts.error_correction,
            fill_color="#000000",
            quiet_modules=4,
            show_corner_ticks=True,
        )

        # Pill-shaped plant ID badge centered beneath QR
        code_font = max(7.0, min(10.5, h * 0.082))
        c.setFont("Courier-Bold", code_font)
        code_w = c.stringWidth(plant.permanent_code, "Courier-Bold", code_font)
        pill_w = code_w + 5.5 * mm
        pill_h = code_font + 2.2 * mm
        pill_x = x + (w - pill_w) / 2
        pill_y = y + pad + 4.4 * mm
        c.setFillColor(colors.HexColor(FOREST_HEX))
        c.roundRect(pill_x, pill_y, pill_w, pill_h, pill_h / 2, stroke=0, fill=1)
        c.setFillColor(colors.HexColor(IVORY_HEX))
        c.drawCentredString(x + w / 2, pill_y + 1.55 * mm, plant.permanent_code)

        c.setFont("Helvetica", max(5.2, min(7.2, h * 0.05)))
        c.setFillColor(colors.HexColor(MUTED_TEXT_HEX))
        c.drawCentredString(
            x + w / 2,
            y + pad + 0.9 * mm,
            _format_display_url(plant.permanent_url, 38),
        )
        c.restoreState()
        return

    # Clipped forest-green header strip matching rounded top corners cleanly
    header_h = max(8.5 * mm, min(14.5 * mm, h * 0.19))
    c.saveState()
    clip = c.beginPath()
    clip.roundRect(x, y, w, h, card_r)
    c.clipPath(clip, stroke=0, fill=0)
    c.setFillColor(colors.HexColor(FOREST_HEX))
    c.rect(x, y + h - header_h, w, header_h, stroke=0, fill=1)
    # Subtle tonal emerald accent stripe on right edge of header
    c.setFillColor(colors.HexColor(FOREST_MID_HEX))
    c.rect(x + w * 0.62, y + h - header_h, w * 0.38, header_h, stroke=0, fill=1)
    # Antique-gold rule directly below header
    c.setFillColor(colors.HexColor(GOLD_HEX))
    c.rect(x, y + h - header_h - 0.55 * mm, w, 0.55 * mm, stroke=0, fill=1)
    c.restoreState()

    # Right-side pill ID badge measured first so branding never overlaps it
    id_font = max(6.0, min(8.8, header_h * 0.30))
    c.setFont("Courier-Bold", id_font)
    code_w = c.stringWidth(plant.permanent_code, "Courier-Bold", id_font)
    badge_w = code_w + 4.4 * mm
    badge_h = max(4.6 * mm, id_font + 2.0 * mm)
    badge_x = x + w - pad - badge_w
    badge_y = y + h - (header_h + badge_h) / 2
    c.setFillColor(colors.HexColor(FOREST_HEX))
    c.setStrokeColor(colors.HexColor(GOLD_HEX))
    c.setLineWidth(0.6)
    c.roundRect(badge_x, badge_y, badge_w, badge_h, badge_h / 2, stroke=1, fill=1)
    c.setFillColor(colors.HexColor(IVORY_HEX))
    c.drawCentredString(badge_x + badge_w / 2, badge_y + badge_h * 0.30, plant.permanent_code)

    # Header branding on left (logo or vector leaf mark)
    text_x = x + pad
    if opts.include_college_branding:
        icon_sz = min(header_h - 3.2 * mm, 7.6 * mm)
        logo_drawn = False
        if opts.logo_bytes:
            try:
                c.drawImage(
                    ImageReader(io.BytesIO(opts.logo_bytes)),
                    text_x,
                    y + h - (header_h + icon_sz) / 2,
                    width=icon_sz,
                    height=icon_sz,
                    preserveAspectRatio=True,
                    mask="auto",
                )
                logo_drawn = True
            except Exception:
                logo_drawn = False
        if not logo_drawn:
            _draw_leaf_emblem(
                c,
                text_x + icon_sz / 2,
                y + h - header_h / 2,
                icon_sz,
                GOLD_HEX,
                FOREST_HEX,
            )
        text_x += icon_sz + 2.0 * mm
        max_brand_w = max(14 * mm, badge_x - text_x - 2.5 * mm)
        brand_size = max(7.0, min(11.0, header_h * 0.38))
        _draw_wrapped_text(
            c,
            normalize_brand_title(opts.brand_title),
            text_x,
            y + h - header_h * 0.44,
            max_brand_w,
            "Times-Bold",
            brand_size,
            brand_size,
            1,
            IVORY_HEX,
        )
        sub_size = max(4.6, min(6.6, header_h * 0.21))
        _draw_wrapped_text(
            c,
            opts.institution_name,
            text_x,
            y + h - header_h * 0.77,
            max_brand_w,
            "Helvetica",
            sub_size,
            sub_size,
            1,
            "#CFE0D5",
        )

    # Footer bar geometry (clean permanent URL line)
    footer_h = max(4.6 * mm, min(6.4 * mm, h * 0.095))
    footer_y = y + inset + 0.4 * mm
    c.setStrokeColor(colors.HexColor(SAGE_BORDER_HEX))
    c.setLineWidth(0.45)
    c.line(x + pad, footer_y + footer_h, x + w - pad, footer_y + footer_h)

    footer_font = max(4.8, min(6.4, footer_h * 0.42))
    c.setFont("Helvetica", footer_font)
    c.setFillColor(colors.HexColor(MUTED_TEXT_HEX))
    c.drawString(x + pad, footer_y + footer_h * 0.30, _format_display_url(plant.permanent_url, 48))
    c.setFont("Helvetica-Bold", footer_font)
    c.setFillColor(colors.HexColor(EMERALD_HEX))
    c.drawRightString(x + w - pad, footer_y + footer_h * 0.30, "SCAN TO DISCOVER")

    # Body region strictly between gold rule and footer divider
    body_top = y + h - header_h - 0.55 * mm - pad * 0.72
    body_bottom = footer_y + footer_h + pad * 0.62
    body_h = max(14 * mm, body_top - body_bottom)

    # Square vector QR anchored cleanly on the right
    qr_ratio = 0.37 if opts.template == "COMPACT" else 0.355
    qr_size = max(16 * mm, min(body_h - 0.5 * mm, w * qr_ratio))
    qr_x = x + w - pad - qr_size
    qr_y = body_bottom + (body_h - qr_size) / 2
    _draw_vector_qr(
        c,
        plant.permanent_url,
        qr_x,
        qr_y,
        qr_size,
        error_correction=opts.error_correction,
        fill_color=FOREST_HEX,
        quiet_modules=3,
        show_corner_ticks=True,
    )

    # Left column botanical content (never touches QR or footer)
    left_x = x + pad
    left_w = max(20 * mm, qr_x - left_x - pad * 1.15)
    curr_y = body_top - 1.2 * mm

    # Family eyebrow pill/label (except compact)
    if opts.template != "COMPACT" and plant.family:
        fam_size = max(5.0, min(6.6, body_h * 0.088))
        c.setFont("Helvetica-Bold", fam_size)
        c.setFillColor(colors.HexColor(GOLD_HEX))
        fam_text = f"FAMILY  {plant.family.upper()}"
        fam_lines = simpleSplit(fam_text, "Helvetica-Bold", fam_size, left_w)
        c.drawString(left_x, curr_y, fam_lines[0] if fam_lines else fam_text)
        curr_y -= fam_size * 1.45

    name_size = max(8.5, min(14.5, body_h * (0.24 if opts.template == "COMPACT" else 0.215)))
    curr_y = _draw_wrapped_text(
        c,
        plant.common_name,
        left_x,
        curr_y,
        left_w,
        "Times-Bold",
        name_size,
        name_size * 1.14,
        2,
        DARK_TEXT_HEX,
    )

    sci_size = max(6.8, min(10.2, body_h * 0.145))
    curr_y = _draw_wrapped_text(
        c,
        plant.scientific_name,
        left_x,
        curr_y - 0.5 * mm,
        left_w,
        "Times-Italic",
        sci_size,
        sci_size * 1.18,
        2,
        EMERALD_HEX,
    )

    # Short botanical divider bar beneath scientific name
    bar_y = curr_y - 0.4 * mm
    if bar_y > body_bottom + 6 * mm:
        c.setStrokeColor(colors.HexColor(GOLD_SOFT_HEX))
        c.setLineWidth(0.7)
        c.line(left_x, bar_y, left_x + min(14 * mm, left_w * 0.35), bar_y)
        curr_y = bar_y - 2.2 * mm

    # Reserve bottom space for location line so photo/description never overlap it
    loc_reserve = (5.0 * mm) if (opts.include_location and plant.location_name) else 0.0
    content_floor = body_bottom + loc_reserve + (1.0 * mm if loc_reserve else 0.0)

    if (
        opts.template == "DETAILED"
        and opts.include_description
        and plant.description
        and curr_y - content_floor >= 8 * mm
    ):
        desc_size = max(5.4, min(6.9, body_h * 0.095))
        desc_leading = desc_size * 1.24
        max_desc_lines = max(1, min(4, int((curr_y - content_floor) / desc_leading)))
        curr_y = _draw_wrapped_text(
            c,
            plant.description,
            left_x,
            curr_y,
            left_w,
            "Helvetica",
            desc_size,
            desc_leading,
            max_desc_lines,
            DARK_TEXT_HEX,
        )

    if opts.include_photo and plant.photo_bytes and opts.template in ("STANDARD", "DETAILED"):
        avail_h = curr_y - content_floor - 1.0 * mm
        if avail_h >= 11 * mm:
            try:
                thumb = min(avail_h, left_w * 0.46, 20 * mm)
                ty = content_floor + 0.5 * mm
                c.saveState()
                tclip = c.beginPath()
                tclip.roundRect(left_x, ty, thumb, thumb, 1.6 * mm)
                c.clipPath(tclip, stroke=0, fill=0)
                c.drawImage(
                    ImageReader(io.BytesIO(plant.photo_bytes)),
                    left_x,
                    ty,
                    width=thumb,
                    height=thumb,
                    preserveAspectRatio=True,
                    anchor="c",
                )
                c.restoreState()
                c.setStrokeColor(colors.HexColor(SAGE_BORDER_HEX))
                c.setLineWidth(0.55)
                c.roundRect(left_x, ty, thumb, thumb, 1.6 * mm, stroke=1, fill=0)
            except Exception:
                pass

    if opts.include_location and plant.location_name:
        loc_size = max(5.2, min(6.8, body_h * 0.09))
        # Subtle emerald dot marker for campus location
        c.setFillColor(colors.HexColor(EMERALD_HEX))
        c.circle(left_x + 1.0 * mm, body_bottom + 1.9 * mm, 0.75 * mm, stroke=0, fill=1)
        _draw_wrapped_text(
            c,
            plant.location_name,
            left_x + 2.8 * mm,
            body_bottom + 1.0 * mm,
            max(12 * mm, left_w - 2.8 * mm),
            "Helvetica",
            loc_size,
            loc_size * 1.15,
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
    margin = max(6.0, min(25.0, cfg.margin_mm)) * mm
    top_margin = max(margin, 12.0 * mm)
    bottom_margin = max(margin, 11.0 * mm)
    h_gap = max(0.0, min(20.0, cfg.h_spacing_mm)) * mm
    v_gap = max(0.0, min(20.0, cfg.v_spacing_mm)) * mm

    usable_w = page_w - 2 * margin - (cols - 1) * h_gap
    usable_h = page_h - top_margin - bottom_margin - (rows - 1) * v_gap
    cell_w = (cfg.label_width_mm * mm) if cfg.label_width_mm else usable_w / cols
    cell_h = (cfg.label_height_mm * mm) if cfg.label_height_mm else usable_h / rows
    cell_w = min(cell_w, usable_w / cols)
    cell_h = min(cell_h, usable_h / rows)

    per_page = cols * rows
    total_pages = max(1, (len(plants) + per_page - 1) // per_page) if plants else 1
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setTitle("AgnesFlora Botanical QR Label Sheet (A4)")
    c.setAuthor("AgnesFlora - St. Agnes College (Autonomous)")

    def _draw_sheet_chrome(page_num: int) -> None:
        c.saveState()
        c.setFont("Times-Bold", 8.5)
        c.setFillColor(colors.HexColor(FOREST_HEX))
        c.drawString(
            margin,
            page_h - 8.2 * mm,
            f"{normalize_brand_title(opts.brand_title)} · Printable Label Sheet",
        )
        c.setFont("Helvetica", 6.8)
        c.setFillColor(colors.HexColor(MUTED_TEXT_HEX))
        c.drawRightString(
            page_w - margin,
            page_h - 8.2 * mm,
            f"{len(plants)} label(s) · {cols}×{rows} grid · {opts.template}",
        )
        c.setStrokeColor(colors.HexColor(GOLD_SOFT_HEX))
        c.setLineWidth(0.5)
        c.line(margin, page_h - 9.6 * mm, page_w - margin, page_h - 9.6 * mm)
        c.drawString(margin, 5.2 * mm, opts.institution_name)
        c.drawRightString(page_w - margin, 5.2 * mm, f"Page {page_num} of {total_pages}")
        c.restoreState()

    if not plants:
        _draw_sheet_chrome(1)
        c.setFont("Helvetica", 11)
        c.setFillColor(colors.HexColor(MUTED_TEXT_HEX))
        c.drawCentredString(page_w / 2, page_h / 2, "No approved plants selected.")
        c.showPage()
        c.save()
        return buf.getvalue()

    _draw_sheet_chrome(1)
    for idx, plant in enumerate(plants):
        if idx > 0 and idx % per_page == 0:
            c.showPage()
            _draw_sheet_chrome(idx // per_page + 1)
        slot = idx % per_page
        col = slot % cols
        row = slot // cols
        x = margin + col * (cell_w + h_gap)
        y = page_h - top_margin - (row + 1) * cell_h - row * v_gap
        # Subtle dashed trim guide for clean scissor cutting
        c.saveState()
        c.setStrokeColor(colors.HexColor("#CFDAD3"))
        c.setLineWidth(0.4)
        c.setDash(2.5, 2.5)
        pad_g = 1.0 * mm
        c.roundRect(
            x - pad_g,
            y - pad_g,
            cell_w + 2 * pad_g,
            cell_h + 2 * pad_g,
            3 * mm,
            stroke=1,
            fill=0,
        )
        c.restoreState()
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
