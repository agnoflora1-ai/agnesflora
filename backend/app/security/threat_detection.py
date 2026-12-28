from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from typing import Any


class ThreatDetector:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ip_requests: dict[str, deque[float]] = defaultdict(deque)
        self._auth_failures: dict[str, deque[float]] = defaultdict(deque)
        self._not_found: dict[str, deque[float]] = defaultdict(deque)

    @staticmethod
    def _prune(values: deque[float], now: float, window_seconds: int) -> None:
        cutoff = now - window_seconds
        while values and values[0] < cutoff:
            values.popleft()

    def observe_request(self, ip_address: str, path: str, status_code: int) -> dict[str, Any] | None:
        now = time.monotonic()
        with self._lock:
            requests = self._ip_requests[ip_address]
            requests.append(now)
            self._prune(requests, now, 60)
            if len(requests) >= 300:
                return {
                    "category": "EXCESSIVE_REQUESTS",
                    "severity": "HIGH",
                    "reason": "More than 300 requests in 60 seconds",
                    "endpoint": path,
                }

            if status_code == 404:
                missing = self._not_found[ip_address]
                missing.append(now)
                self._prune(missing, now, 60)
                if len(missing) >= 20:
                    return {
                        "category": "SCANNING",
                        "severity": "MEDIUM",
                        "reason": "Repeated requests to nonexistent endpoints",
                        "endpoint": path,
                    }
        return None

    def observe_auth_failure(self, ip_address: str, path: str) -> dict[str, Any] | None:
        now = time.monotonic()
        with self._lock:
            failures = self._auth_failures[ip_address]
            failures.append(now)
            self._prune(failures, now, 900)
            if len(failures) >= 10:
                return {
                    "category": "AUTHENTICATION_FAILURES",
                    "severity": "HIGH",
                    "reason": "10 failed authentication attempts within 15 minutes",
                    "endpoint": path,
                }
        return None


threat_detector = ThreatDetector()
