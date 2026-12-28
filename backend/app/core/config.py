from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment configuration for the AgnesFlora FastAPI backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Runtime
    app_name: str = "AgnesFlora API"
    app_version: str = "0.1.0"
    environment: Literal["development", "staging", "production", "test"] = "development"
    debug: bool = False
    log_level: str = "INFO"
    api_v1_prefix: str = "/api/v1"

    # CORS
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    public_web_url: str = "http://localhost:3000"

    # Supabase
    supabase_url: str | None = None
    supabase_anon_key: str | None = None
    supabase_service_role_key: str | None = None
    supabase_jwt_secret: str | None = None
    supabase_jwt_audience: str = "authenticated"

    # Upstash Redis
    upstash_redis_rest_url: str | None = None
    upstash_redis_rest_token: str | None = None

    # Isolated staging load-test worker (disabled until explicitly configured).
    load_testing_enabled: bool = False
    load_test_worker_token: str | None = None
    load_test_staging_api_url: str | None = None
    load_test_staging_web_url: str | None = None
    load_test_github_repository: str | None = None
    load_test_github_token: str | None = None
    load_test_github_workflow: str = "load-test-worker.yml"
    load_test_github_ref: str = "main"

    # Cache TTLs
    cache_default_ttl_seconds: int = Field(default=300, ge=1)
    cache_homepage_ttl_seconds: int = Field(default=300, ge=1)
    cache_plants_list_ttl_seconds: int = Field(default=180, ge=1)
    cache_plant_detail_ttl_seconds: int = Field(default=600, ge=1)
    cache_categories_ttl_seconds: int = Field(default=600, ge=1)
    cache_stats_ttl_seconds: int = Field(default=300, ge=1)
    cache_suggestions_ttl_seconds: int = Field(default=120, ge=1)
    cache_featured_ttl_seconds: int = Field(default=600, ge=1)
    cache_locations_ttl_seconds: int = Field(default=600, ge=1)
    cache_qr_ttl_seconds: int = Field(default=300, ge=1)

    # Rate limiting
    rate_limit_enabled: bool = True
    rate_limit_public_per_minute: int = Field(default=60, ge=1)
    rate_limit_qr_per_minute: int = Field(default=30, ge=1)
    rate_limit_auth_per_minute: int = Field(default=120, ge=1)
    trusted_proxy_ips: str = ""
    max_request_body_bytes: int = Field(default=16 * 1024 * 1024, ge=1024)

    # Telemetry privacy, QR & storage signed URLs
    qr_visitor_hash_salt: str = ""
    qr_scan_dedupe_window_seconds: int = Field(default=1800, ge=60, le=86400)
    qr_export_ttl_hours: int = Field(default=24, ge=1, le=168)
    qr_bulk_max_items: int = Field(default=100, ge=1, le=500)
    apk_signed_url_ttl_seconds: int = Field(default=900, ge=60, le=3600)

    # Optional Modular Botanical AI Providers (defaults disabled — zero paid dependency required)
    botanical_ai_provider: Literal["none", "plantnet", "http_custom"] = "none"
    plantnet_api_key: str | None = None
    botanical_ai_custom_url: str | None = None
    botanical_ai_custom_token: str | None = None
    botanical_ai_timeout_seconds: float = Field(default=12.0, ge=2.0, le=60.0)
    botanical_ai_min_confidence: float = Field(default=0.20, ge=0.05, le=0.95)
    botanical_ai_high_confidence: float = Field(default=0.70, ge=0.30, le=0.99)
    botanical_ai_max_image_bytes: int = Field(default=10 * 1024 * 1024, ge=100_000)

    # Phase 10 APK Release & Notifications configuration
    expected_apk_package_id: str = "in.edu.stagnes.agnesflora"
    expected_apk_cert_sha256: str | None = None
    apk_max_upload_bytes: int = Field(default=250 * 1024 * 1024, ge=1_000_000)
    expo_push_enabled: bool = False
    email_provider: Literal["none", "smtp", "resend"] = "none"

    @property
    def cors_origins(self) -> list[str]:
        origins = [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]
        return origins

    @property
    def is_supabase_configured(self) -> bool:
        return bool(
            self.supabase_url
            and not self.supabase_url.startswith("https://YOUR_")
            and (self.supabase_anon_key and not self.supabase_anon_key.startswith("YOUR_"))
        )

    @property
    def is_supabase_admin_configured(self) -> bool:
        return bool(
            self.supabase_url
            and not self.supabase_url.startswith("https://YOUR_")
            and self.supabase_service_role_key
            and not self.supabase_service_role_key.startswith("YOUR_")
        )

    @property
    def is_redis_configured(self) -> bool:
        return bool(
            self.upstash_redis_rest_url
            and not self.upstash_redis_rest_url.startswith("https://YOUR_")
            and self.upstash_redis_rest_token
            and not self.upstash_redis_rest_token.startswith("YOUR_")
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
