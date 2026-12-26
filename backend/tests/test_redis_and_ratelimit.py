from __future__ import annotations

import fnmatch

from app.core.redis import CacheService


class _InMemoryRedisDouble:
    """Minimal in-memory test double for CacheService unit tests."""

    def __init__(self) -> None:
        self.store: dict[str, object] = {}
        self.ttls: dict[str, int] = {}

    def get(self, key: str):
        return self.store.get(key)

    def set(self, key: str, value: str, ex: int | None = None):
        self.store[key] = value
        if ex is not None:
            self.ttls[key] = ex
        return True

    def delete(self, *keys: str):
        count = 0
        for key in keys:
            if key in self.store:
                del self.store[key]
                count += 1
        return count

    def scan(self, cursor: int | str = 0, match: str = "*", count: int = 100):
        matched = [k for k in list(self.store.keys()) if fnmatch.fnmatch(k, match)]
        return 0, matched

    def incr(self, key: str) -> int:
        val = int(self.store.get(key, 0)) + 1
        self.store[key] = val
        return val

    def expire(self, key: str, seconds: int) -> bool:
        self.ttls[key] = seconds
        return True

    def ping(self) -> bool:
        return True


def test_cache_service_set_get_and_invalidate() -> None:
    fake = _InMemoryRedisDouble()
    cache = CacheService(fake)  # type: ignore[arg-type]

    assert cache.set_json("plants:list", "k1", {"items": [1, 2]}, ttl_seconds=120) is True
    assert cache.set_json("plants:list", "k2", {"items": [3]}, ttl_seconds=120) is True
    assert cache.set_json("plants:detail", "slug-1", {"name": "Neem"}, ttl_seconds=300) is True

    assert cache.get_json("plants:list", "k1") == {"items": [1, 2]}
    assert fake.ttls["agnesflora:plants:list:k1"] == 120

    removed = cache.invalidate_namespace("plants:list")
    assert removed == 2
    assert cache.get_json("plants:list", "k1") is None
    assert cache.get_json("plants:detail", "slug-1") == {"name": "Neem"}


def test_cache_service_rate_limiter_enforces_limit() -> None:
    fake = _InMemoryRedisDouble()
    cache = CacheService(fake)  # type: ignore[arg-type]

    allowed1, _ = cache.check_rate_limit("public", "127.0.0.1", max_requests=2, window_seconds=60)
    allowed2, _ = cache.check_rate_limit("public", "127.0.0.1", max_requests=2, window_seconds=60)
    allowed3, retry_after = cache.check_rate_limit(
        "public", "127.0.0.1", max_requests=2, window_seconds=60
    )

    assert allowed1 is True
    assert allowed2 is True
    assert allowed3 is False
    assert retry_after >= 1


def test_cache_service_unconfigured_degrades_gracefully() -> None:
    cache = CacheService(None)
    assert cache.is_available is False
    assert cache.get_json("ns", "k") is None
    assert cache.set_json("ns", "k", {"a": 1}) is False
    assert cache.invalidate_namespace("ns") == 0
    assert cache.ping()["status"] == "unconfigured"
    assert cache.check_rate_limit("public", "127.0.0.1", 10) == (True, 0)
