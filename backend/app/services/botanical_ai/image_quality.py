from __future__ import annotations

import io
from dataclasses import dataclass, field
from typing import Literal

from PIL import Image, ImageFilter, ImageOps, ImageStat

WarningSeverity = Literal["INFO", "WARNING"]


@dataclass
class QualityWarning:
    code: str
    severity: WarningSeverity
    message: str


@dataclass
class ImageQualityResult:
    ok: bool
    mime_type: str
    width: int
    height: int
    file_size_bytes: int
    sharpness_score: float
    brightness_mean: float
    dhash: str | None = None
    warnings: list[QualityWarning] = field(default_factory=list)

    def to_dict(self) -> dict[str, object]:
        return {
            "ok": self.ok,
            "mime_type": self.mime_type,
            "width": self.width,
            "height": self.height,
            "file_size_bytes": self.file_size_bytes,
            "sharpness_score": round(self.sharpness_score, 2),
            "brightness_mean": round(self.brightness_mean, 2),
            "dhash": self.dhash,
            "warnings": [
                {"code": w.code, "severity": w.severity, "message": w.message}
                for w in self.warnings
            ],
        }


def detect_real_mime(content: bytes) -> str | None:
    if len(content) >= 3 and content[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(content) >= 8 and content[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def compute_dhash(img: Image.Image, hash_size: int = 8) -> str:
    """Perceptual difference hash (dHash) for near-duplicate photo detection."""
    gray = img.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
    raw_px = (
        gray.get_flattened_data()
        if hasattr(gray, "get_flattened_data")
        else gray.getdata()
    )
    px = list(raw_px)
    bits: list[str] = []
    for row in range(hash_size):
        row_start = row * (hash_size + 1)
        for col in range(hash_size):
            bits.append("1" if px[row_start + col] > px[row_start + col + 1] else "0")
    return f"{int(''.join(bits), 2):0{hash_size * hash_size // 4}x}"


def inspect_image_quality(
    content: bytes,
    *,
    max_bytes: int = 10 * 1024 * 1024,
    existing_dhashes: set[str] | None = None,
) -> ImageQualityResult:
    """Validate real image magic bytes, dimensions, sharpness, brightness, and duplicates."""
    mime = detect_real_mime(content)
    if mime is None:
        return ImageQualityResult(
            ok=False,
            mime_type="application/octet-stream",
            width=0,
            height=0,
            file_size_bytes=len(content),
            sharpness_score=0.0,
            brightness_mean=0.0,
            warnings=[
                QualityWarning(
                    code="INVALID_FORMAT",
                    severity="WARNING",
                    message="Only valid JPEG, PNG, or WebP photographs are supported.",
                )
            ],
        )

    if len(content) > max_bytes:
        return ImageQualityResult(
            ok=False,
            mime_type=mime,
            width=0,
            height=0,
            file_size_bytes=len(content),
            sharpness_score=0.0,
            brightness_mean=0.0,
            warnings=[
                QualityWarning(
                    code="FILE_TOO_LARGE",
                    severity="WARNING",
                    message=f"Image exceeds the {max_bytes // (1024 * 1024)} MB upload limit.",
                )
            ],
        )

    try:
        with Image.open(io.BytesIO(content)) as raw:
            img = ImageOps.exif_transpose(raw).convert("RGB")
            width, height = img.size
            gray = img.convert("L")
            brightness_mean = float(ImageStat.Stat(gray).mean[0])
            # Estimate sharpness from edge-filter standard deviation on bounded thumbnail
            sample = gray.copy()
            sample.thumbnail((512, 512))
            edges = sample.filter(ImageFilter.FIND_EDGES)
            sharpness_score = float(ImageStat.Stat(edges).stddev[0])
            dhash = compute_dhash(img)
    except Exception:
        return ImageQualityResult(
            ok=False,
            mime_type=mime,
            width=0,
            height=0,
            file_size_bytes=len(content),
            sharpness_score=0.0,
            brightness_mean=0.0,
            warnings=[
                QualityWarning(
                    code="CORRUPTED_IMAGE",
                    severity="WARNING",
                    message="The uploaded file could not be decoded as a valid image.",
                )
            ],
        )

    warnings: list[QualityWarning] = []
    if min(width, height) < 320:
        warnings.append(
            QualityWarning(
                code="LOW_RESOLUTION",
                severity="WARNING",
                message=(
                    "Low resolution image. Capture a closer, higher-resolution photograph "
                    "for clearer leaf or flower detail."
                ),
            )
        )
    if sharpness_score < 12.0:
        warnings.append(
            QualityWarning(
                code="VERY_BLURRY",
                severity="WARNING",
                message=(
                    "The photograph appears blurry. Hold steady in good light so leaf veins "
                    "and flower structures stay sharp."
                ),
            )
        )
    if brightness_mean < 42.0:
        warnings.append(
            QualityWarning(
                code="TOO_DARK",
                severity="WARNING",
                message="The photograph appears underexposed. Move to brighter natural light.",
            )
        )
    elif brightness_mean > 228.0:
        warnings.append(
            QualityWarning(
                code="OVEREXPOSED",
                severity="WARNING",
                message="The photograph appears overexposed. Avoid harsh direct glare.",
            )
        )
    if existing_dhashes and dhash in existing_dhashes:
        warnings.append(
            QualityWarning(
                code="DUPLICATE_IMAGE",
                severity="INFO",
                message="This photograph looks nearly identical to an already attached image.",
            )
        )

    return ImageQualityResult(
        ok=True,
        mime_type=mime,
        width=width,
        height=height,
        file_size_bytes=len(content),
        sharpness_score=sharpness_score,
        brightness_mean=brightness_mean,
        dhash=dhash,
        warnings=warnings,
    )


def resize_for_inference(content: bytes, *, max_side: int = 1024) -> tuple[bytes, str]:
    """Resize oversized photographs prior to inference to protect memory and latency."""
    with Image.open(io.BytesIO(content)) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGB")
        img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=88, optimize=True)
        return buf.getvalue(), "image/jpeg"
