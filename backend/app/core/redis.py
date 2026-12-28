from __future__ import annotations

import json
import logging
import time
import threading
from collections import defaultdict
from functools import lru_cache
from typing import Any

from fastapi import Request
from upstash_redis import Redis

from app.core.config import get_settings
from app.core.errors import RateLimitExceededError

logger = logging.getLogger("agnesflora.redis")

_LOCAL_FALLBACK_LOCK = threading.Lock()
_LOCAL_FALLBACK_WINDOWS: dict[str, tuple[int, int]] = {}
_LOCAL_FALLBACK_LIMIT = 4096


def get_trusted_client_ip(request: Request) -> str:
    settings = get_settings()
    peer_ip = request.client.host if request.client else "unknown"
    trusted = {
        value.strip()
        for value in settings.trusted_proxy_ips.split(",")
        if value.strip()
    }
    if peer_ip not in trusted:
        return peer_ip
    for header in ("x-real-ip", "cf-connecting-ip"):
        value = request.headers.get(header, "").strip()
        if value:
            return value.split(",", 1)[0].strip()[:45]
    return peer_ip


def _check_local_fallback(bucket: str, identifier: str, max_requests: int, window_seconds: int) -> tuple[bool, int]:
    now_window = int(time.time()) // window_seconds
    key = f"{bucket}:{identifier}:{now_window}"
    with _LOCAL_FALLBACK_LOCK:
        if len(_LOCAL_FALLBACK_WINDOWS) >= _LOCAL_FALLBACK_LIMIT:
            _LOCAL_FALLBACK_WINDOWS.clear()
        count, stored_window = _LOCAL_FALLBACK_WINDOWS.get(key, (0, now_window))
        if stored_window != now_window:
            count = 0
        count += 1
        _LOCAL_FALLBACK_WINDOWS[key] = (count, now_window)
    if count > max_requests:
        retry_after = window_seconds - (int(time.time()) % window_seconds)
        return False, max(1, retry_after)
    return True, 0


@lru_cache(maxsize=1)
def _build_redis_client() -> Redis | None:
    settings = get_settings()
    if not settings.is_redis_configured:
        return None
    assert settings.upstash_redis_rest_url and settings.upstash_redis_rest_token
    return Redis(
        url=settings.upstash_redis_rest_url,
        token=settings.upstash_redis_rest_token,
    )


class CacheService:
    """Reusable Upstash Redis cache helper with TTLs and namespace invalidation."""

    def __init__(self, client: Redis | None, key_prefix: str = "agnesflora"):
        self._client = client
        self._prefix = key_prefix

    @property
    def is_available(self) -> bool:
        return self._client is not None

    def _key(self, namespace: str, key: str) -> str:
        return f"{self._prefix}:{namespace}:{key}"

    def get_json(self, namespace: str, key: str) -> Any | None:
        if self._client is None:
            return None
        try:
            raw = self._client.get(self._key(namespace, key))
            if raw is None:
                return None
            if isinstance(raw, dict | list):
                return raw
            return json.loads(raw)
        except Exception as exc:
            logger.warning("Redis GET failed for %s:%s: %s", namespace, key, exc)
            return None

    def set_json(
        self, namespace: str, key: str, value: Any, ttl_seconds: int | None = None
    ) -> bool:
        if self._client is None:
            return False
        settings = get_settings()
        ttl = ttl_seconds if ttl_seconds is not None else settings.cache_default_ttl_seconds
        try:
            serialized = json.dumps(value, default=str)
            self._client.set(self._key(namespace, key), serialized, ex=ttl)
            return True
        except Exception as exc:
            logger.warning("Redis SET failed for %s:%s: %s", namespace, key, exc)
            return False

    def delete(self, namespace: str, key: str) -> bool:
        if self._client is None:
            return False
        try:
            self._client.delete(self._key(namespace, key))
            return True
        except Exception as exc:
            logger.warning("Redis DELETE failed for %s:%s: %s", namespace, key, exc)
            return False

    def invalidate_namespace(self, namespace: str) -> int:
        """Deletes keys matching prefix using SCAN so Redis is never blocked."""
        if self._client is None:
            return 0
        pattern = f"{self._prefix}:{namespace}:*"
        deleted = 0
        cursor: int = 0
        try:
            while True:
                next_cursor, keys = self._client.scan(cursor=cursor, match=pattern, count=100)
                if keys:
                    self._client.delete(*keys)
                    deleted += len(keys)
                cursor = int(next_cursor)
                if cursor == 0:
                    break
            return deleted
        except Exception as exc:
            logger.warning("Redis namespace invalidation failed for %s: %s", namespace, exc)
            return deleted

    def check_rate_limit(
        self, bucket: str, identifier: str, max_requests: int, window_seconds: int = 60
    ) -> tuple[bool, int]:
        """Fixed-window atomic counter rate limiter backed by Upstash Redis.

        Returns (allowed, retry_after_seconds). When Redis is unconfigured, returns
        (True, 0) so local development can operate without faking Redis connectivity.
        """
        if self._client is None:
            return _check_local_fallback(bucket, identifier, max_requests, window_seconds)
        now_window = int(time.time()) // window_seconds
        key = self._key("rl", f"{bucket}:{identifier}:{now_window}")
        try:
            count = self._client.incr(key)
            if count == 1:
                self._client.expire(key, window_seconds)
            if count > max_requests:
                retry_after = window_seconds - (int(time.time()) % window_seconds)
                return False, max(1, retry_after)
            return True, 0
        except Exception as exc:
            logger.warning("Redis rate limiter error on %s: %s", bucket, exc)
            return _check_local_fallback(bucket, identifier, max_requests, window_seconds)

    def ping(self) -> dict[str, Any]:
        if self._client is None:
            return {
                "status": "unconfigured",
                "write_ok": False,
                "detail": "Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.",
            }
        try:
            start = time.perf_counter()
            pong = self._client.ping()
            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            if not pong:
                return {"status": "error", "write_ok": False, "latency_ms": latency_ms}
            # Verify actual write/read capability (catches read-only tokens & quota limits)
            probe_key = self._key("health", "probe")
            try:
                self._client.set(probe_key, "ok", ex=30)
                val = self._client.get(probe_key)
                self._client.delete(probe_key)
                if val != "ok":
                    return {
                        "status": "error",
                        "write_ok": False,
                        "latency_ms": latency_ms,
                        "detail": "Redis PING succeeded but probe read-back did not match.",
                    }
            except Exception as write_exc:
                logger.warning("Redis write probe failed: %s", write_exc)
                return {
                    "status": "error",
                    "write_ok": False,
                    "latency_ms": latency_ms,
                    "detail": (
                        f"PING ok, but SET/GET failed: {write_exc}. "
                        "Check that Render uses UPSTASH_REDIS_REST_TOKEN (read-write), "
                        "not the read-only token, and quota is not exceeded."
                    ),
                }
            return {
                "status": "connected",
                "write_ok": True,
                "latency_ms": latency_ms,
            }
        except Exception as exc:
            logger.warning("Redis ping failed: %s", exc)
            return {"status": "error", "write_ok": False, "detail": str(exc)}

    @staticmethod
    def _load_test_key(suffix: str) -> str:
        return f"agnesflora:load-tests:{suffix}"

    def enqueue_load_test(self, job_id: str) -> None:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for load-test job queuing.")
        self._client.lpush(self._load_test_key("queue"), job_id)

    def claim_load_test(self) -> str | None:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for load-test job queuing.")
        value = self._client.rpoplpush(
            self._load_test_key("queue"),
            self._load_test_key("processing"),
        )
        return str(value) if value is not None else None

    def finish_load_test_queue_item(self, job_id: str) -> None:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for load-test job queuing.")
        self._client.lrem(self._load_test_key("processing"), 1, job_id)

    def remove_load_test_queue_item(self, job_id: str) -> None:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for load-test job queuing.")
        self._client.lrem(self._load_test_key("queue"), 1, job_id)

    def load_test_queue_size(self) -> int:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for load-test job queuing.")
        return int(self._client.llen(self._load_test_key("queue")))

    def set_load_test_cancellation(self, job_id: str, reason: str) -> None:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required to propagate cancellation.")
        self._client.set(
            self._load_test_key(f"cancel:{job_id}"),
            reason[:200],
            ex=3600,
        )

    def is_load_test_cancelled(self, job_id: str) -> bool:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required to check cancellation.")
        return self._client.get(self._load_test_key(f"cancel:{job_id}")) is not None

    def set_load_test_worker_heartbeat(self, payload: dict[str, Any]) -> None:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for worker heartbeats.")
        self._client.set(
            self._load_test_key("worker"),
            json.dumps(payload),
            ex=60,
        )

    def get_load_test_worker_heartbeat(self) -> dict[str, Any] | None:
        if self._client is None:
            return None
        try:
            value = self._client.get(self._load_test_key("worker"))
            if not value:
                return None
            return json.loads(value) if isinstance(value, str) else value
        except Exception as exc:
            logger.warning("Load-test worker heartbeat read failed: %s", exc)
            return None

    def acquire_load_test_worker_lease(self, owner: str, ttl_seconds: int = 30) -> bool:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for worker leases.")
        return bool(self._client.set(
            self._load_test_key("worker-lock"),
            owner,
            nx=True,
            ex=ttl_seconds,
        ))

    def refresh_load_test_worker_lease(self, owner: str, ttl_seconds: int = 30) -> bool:
        if self._client is None:
            raise RuntimeError("Upstash Redis is required for worker leases.")
        result = self._client.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('EXPIRE', KEYS[1], ARGV[2]) else return 0 end",
            [self._load_test_key("worker-lock")],
            [owner, str(ttl_seconds)],
        )
        return bool(result)

    def release_load_test_worker_lease(self, owner: str) -> None:
        if self._client is None:
            return
        self._client.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
            [self._load_test_key("worker-lock")],
            [owner],
        )


def get_cache_service() -> CacheService:
    return CacheService(_build_redis_client())


def reset_redis_client() -> None:
    _build_redis_client.cache_clear()


PUBLIC_CACHE_NAMESPACES: tuple[str, ...] = (
    "plants:homepage",
    "plants:site-config",
    "plants:list",
    "plants:detail",
    "plants:categories",
    "plants:stats",
    "plants:suggestions",
    "plants:filters",
    "plants:featured",
    "plants:daily",
    "plants:locations",
    "public:families",
    "public:collections",
    "public:glossary",
    "public:map",
    "public:system-status",
    "qr:resolve",
)


def invalidate_public_catalog_cache(cache: CacheService | None = None) -> dict[str, int]:
    """Purges all public botanical catalog cache namespaces in Upstash Redis."""
    svc = cache or get_cache_service()
    summary: dict[str, int] = {}
    for namespace in PUBLIC_CACHE_NAMESPACES:
        summary[namespace] = svc.invalidate_namespace(namespace)
    return summary


def rate_limit(bucket: str, max_requests_override: int | None = None, window_seconds: int = 60):
    """FastAPI dependency enforcing Upstash Redis rate limits per client IP."""

    async def _dependency(request: Request) -> None:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return
        max_req = max_requests_override
        if max_req is None:
            if bucket == "qr":
                max_req = settings.rate_limit_qr_per_minute
            elif bucket == "auth":
                max_req = settings.rate_limit_auth_per_minute
            else:
                max_req = settings.rate_limit_public_per_minute

        client_ip = get_trusted_client_ip(request)
        cache = get_cache_service()
        allowed, retry_after = cache.check_rate_limit(
            bucket=bucket,
            identifier=client_ip,
            max_requests=max_req,
            window_seconds=window_seconds,
        )
        if not allowed:
            raise RateLimitExceededError(retry_after_seconds=retry_after)

    return _dependency
