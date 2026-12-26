from __future__ import annotations

import hashlib
import io
import zipfile
from dataclasses import dataclass, field
from typing import Any

APK_SIG_BLOCK_MAGIC = b"APK Sig Block 42"


@dataclass
class APKValidationReport:
    valid: bool
    filename: str
    file_size_bytes: int
    sha256_checksum: str
    has_manifest: bool = False
    has_dex: bool = False
    has_v1_signature: bool = False
    has_v2_sig_block: bool = False
    cert_pin_verified: bool = False
    expected_package_id: str = "in.edu.stagnes.agnesflora"
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "filename": self.filename,
            "file_size_bytes": self.file_size_bytes,
            "sha256_checksum": self.sha256_checksum,
            "has_manifest": self.has_manifest,
            "has_dex": self.has_dex,
            "has_v1_signature": self.has_v1_signature,
            "has_v2_sig_block": self.has_v2_sig_block,
            "cert_pin_verified": self.cert_pin_verified,
            "expected_package_id": self.expected_package_id,
            "errors": self.errors,
            "warnings": self.warnings,
        }


def validate_apk_artifact(
    content: bytes,
    filename: str,
    *,
    expected_package_id: str = "in.edu.stagnes.agnesflora",
    expected_cert_sha256: str | None = None,
    max_bytes: int = 250 * 1024 * 1024,
) -> APKValidationReport:
    """Validate real APK structure, signatures, and SHA-256 checksum without fabricating trust."""
    sha256_hex = hashlib.sha256(content).hexdigest()
    errors: list[str] = []
    warnings: list[str] = []

    if not filename.lower().endswith(".apk"):
        errors.append("File must use the .apk extension.")
    if len(content) == 0:
        errors.append("APK file is empty.")
    elif len(content) > max_bytes:
        errors.append(f"APK exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).")

    has_manifest = False
    has_dex = False
    has_v1_sig = False
    has_v2_block = APK_SIG_BLOCK_MAGIC in content

    if content:
        try:
            with zipfile.ZipFile(io.BytesIO(content), "r") as zf:
                names = set(zf.namelist())
                has_manifest = "AndroidManifest.xml" in names
                has_dex = any(n.endswith(".dex") for n in names)
                has_v1_sig = any(
                    n.startswith("META-INF/")
                    and n.upper().endswith((".RSA", ".DSA", ".EC"))
                    for n in names
                )
        except zipfile.BadZipFile:
            errors.append("Uploaded file is not a valid ZIP/APK archive.")

    if not errors:
        if not has_manifest:
            errors.append("Archive is missing required AndroidManifest.xml.")
        if not has_dex:
            errors.append("Archive contains no compiled DEX bytecode (classes.dex).")
        if not has_v1_sig and not has_v2_block:
            errors.append(
                "APK appears unsigned (neither META-INF signature nor APK Sig Block 42 found)."
            )

    if expected_cert_sha256:
        warnings.append(
            "Deep X.509 signing certificate fingerprint verification requires Android build-tools "
            "(apksigner) in CI/CD; verify fingerprint before promoting to production rollout."
        )
    else:
        warnings.append(
            "EXPECTED_APK_CERT_SHA256 is not set; verify release keystore fingerprint manually "
            "via EAS credentials before publishing."
        )

    return APKValidationReport(
        valid=len(errors) == 0,
        filename=filename,
        file_size_bytes=len(content),
        sha256_checksum=sha256_hex,
        has_manifest=has_manifest,
        has_dex=has_dex,
        has_v1_signature=has_v1_sig,
        has_v2_sig_block=has_v2_block,
        cert_pin_verified=False,
        expected_package_id=expected_package_id,
        errors=errors,
        warnings=warnings,
    )
