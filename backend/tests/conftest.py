from __future__ import annotations

import os
import time
from collections.abc import Generator
from typing import Any

import jwt
import pytest
from fastapi.testclient import TestClient

# Ensure clean isolated test environment before importing app modules.
os.environ.setdefault("ENVIRONMENT", "test")
os.environ["SUPABASE_URL"] = ""
os.environ["SUPABASE_ANON_KEY"] = ""
os.environ["SUPABASE_SERVICE_ROLE_KEY"] = ""
os.environ["SUPABASE_JWT_SECRET"] = "test-secret-key-for-agnesflora-jwt-verification-only-32bytes"
os.environ["UPSTASH_REDIS_REST_URL"] = ""
os.environ["UPSTASH_REDIS_REST_TOKEN"] = ""
os.environ["RATE_LIMIT_ENABLED"] = "true"

from app.core.config import get_settings
from app.core.redis import reset_redis_client
from app.core.supabase import reset_supabase_clients
from app.main import create_app


@pytest.fixture(autouse=True)
def reset_caches() -> Generator[None, None, None]:
    get_settings.cache_clear()
    reset_redis_client()
    reset_supabase_clients()
    yield
    get_settings.cache_clear()
    reset_redis_client()
    reset_supabase_clients()


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


def make_hs256_token(
    sub: str = "11111111-1111-1111-1111-111111111111",
    secret: str = "test-secret-key-for-agnesflora-jwt-verification-only-32bytes",
    exp_offset_seconds: int = 3600,
    aud: str = "authenticated",
    extra_claims: dict[str, Any] | None = None,
) -> str:
    payload: dict[str, Any] = {
        "sub": sub,
        "aud": aud,
        "exp": int(time.time()) + exp_offset_seconds,
        "iat": int(time.time()),
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(payload, secret, algorithm="HS256")
