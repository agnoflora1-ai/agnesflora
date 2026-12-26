from __future__ import annotations

import logging
from functools import lru_cache
from typing import Any

from app.core.config import get_settings
from app.core.errors import ServiceUnconfiguredError

logger = logging.getLogger("agnesflora.storage")

BUCKET_PLANT_IMAGES = "plant-images"
BUCKET_PLANT_DRAFTS = "plant-drafts"
BUCKET_APK_RELEASES = "apk-releases"
BUCKET_QR_ASSETS = "qr-assets"
BUCKET_QR_EXPORTS = "qr-exports"


class StorageService:
    """Thin wrapper over Supabase Storage. Never stores binaries in PostgreSQL."""

    def __init__(self, admin_client: Any):
        self._client = admin_client

    def get_public_image_url(self, storage_path: str, bucket: str = BUCKET_PLANT_IMAGES) -> str:
        clean = storage_path.lstrip("/")
        return self._client.storage.from_(bucket).get_public_url(clean)

    def create_signed_download_url(
        self, bucket: str, storage_path: str, expires_in_seconds: int = 900
    ) -> str:
        clean = storage_path.lstrip("/")
        response = self._client.storage.from_(bucket).create_signed_url(
            clean, expires_in=expires_in_seconds
        )
        signed = response.get("signedURL") or response.get("signedUrl")
        if not signed:
            raise RuntimeError(f"Failed to generate signed URL for {bucket}/{clean}")
        return str(signed)

    def create_signed_upload_url(self, bucket: str, storage_path: str) -> dict[str, Any]:
        clean = storage_path.lstrip("/")
        return self._client.storage.from_(bucket).create_signed_upload_url(clean)

    def upload_bytes(
        self,
        bucket: str,
        storage_path: str,
        content: bytes,
        content_type: str,
        upsert: bool = False,
    ) -> None:
        clean = storage_path.lstrip("/")
        self._client.storage.from_(bucket).upload(
            path=clean,
            file=content,
            file_options={"content-type": content_type, "upsert": "true" if upsert else "false"},
        )

    def download_bytes(self, bucket: str, storage_path: str) -> bytes:
        clean = storage_path.lstrip("/")
        return bytes(self._client.storage.from_(bucket).download(clean))

    def delete_object(self, bucket: str, storage_path: str) -> None:
        clean = storage_path.lstrip("/")
        self._client.storage.from_(bucket).remove([clean])


@lru_cache(maxsize=1)
def get_storage_service() -> StorageService:
    from app.core.supabase import get_supabase_admin

    settings = get_settings()
    if not settings.is_supabase_admin_configured:
        raise ServiceUnconfiguredError(
            "storage",
            "Supabase Storage requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
        )
    return StorageService(get_supabase_admin())
