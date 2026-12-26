from __future__ import annotations

import logging
from functools import lru_cache
from typing import Any

from supabase import Client, create_client

from app.core.config import get_settings
from app.core.errors import ServiceUnconfiguredError

logger = logging.getLogger("agnesflora.supabase")


@lru_cache(maxsize=1)
def _build_public_client() -> Client | None:
    settings = get_settings()
    if not settings.is_supabase_configured:
        return None
    assert settings.supabase_url and settings.supabase_anon_key
    return create_client(settings.supabase_url, settings.supabase_anon_key)


@lru_cache(maxsize=1)
def _build_admin_client() -> Client | None:
    settings = get_settings()
    if not settings.is_supabase_admin_configured:
        return None
    assert settings.supabase_url and settings.supabase_service_role_key
    return create_client(settings.supabase_url, settings.supabase_service_role_key)


def get_supabase_public() -> Client:
    """Returns anon-key client subject to PostgreSQL RLS public policies."""
    client = _build_public_client()
    if client is None:
        raise ServiceUnconfiguredError(
            "database",
            "Supabase public credentials (SUPABASE_URL, SUPABASE_ANON_KEY) are not configured.",
        )
    return client


def get_supabase_admin() -> Client:
    """Returns service-role client strictly for trusted server-side operations."""
    client = _build_admin_client()
    if client is None:
        raise ServiceUnconfiguredError(
            "database",
            "Supabase service credentials (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) "
            "are not configured.",
        )
    return client


def check_supabase_readiness() -> dict[str, Any]:
    """Performs an honest connectivity check without faking healthy status."""
    settings = get_settings()
    if not settings.is_supabase_configured:
        return {
            "status": "unconfigured",
            "admin_configured": settings.is_supabase_admin_configured,
            "detail": "Set SUPABASE_URL and SUPABASE_ANON_KEY to enable database connectivity.",
        }
    try:
        client = get_supabase_public()
        client.table("app_settings").select("key").eq("is_public", True).limit(1).execute()
        return {
            "status": "connected",
            "admin_configured": settings.is_supabase_admin_configured,
        }
    except Exception as exc:
        logger.warning("Supabase readiness check failed: %s", exc)
        return {
            "status": "error",
            "admin_configured": settings.is_supabase_admin_configured,
            "detail": str(exc),
        }


def reset_supabase_clients() -> None:
    """Clears cached clients (used in test isolation)."""
    _build_public_client.cache_clear()
    _build_admin_client.cache_clear()
