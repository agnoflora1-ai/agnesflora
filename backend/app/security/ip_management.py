from __future__ import annotations

import ipaddress
import threading
import time
from dataclasses import dataclass


@dataclass(frozen=True)
class BlockEntry:
    ip_address: str
    expires_at: float
    reason: str
    incident_id: str | None


class BlockedIPRegistry:
    def __init__(self) -> None:
        self._blocks: dict[str, BlockEntry] = {}
        self._lock = threading.Lock()

    def block(self, ip_address: str, duration_seconds: int, reason: str, incident_id: str | None) -> BlockEntry:
        ipaddress.ip_address(ip_address)
        entry = BlockEntry(ip_address, time.monotonic() + duration_seconds, reason, incident_id)
        with self._lock:
            self._blocks[ip_address] = entry
        return entry

    def is_blocked(self, ip_address: str) -> BlockEntry | None:
        with self._lock:
            entry = self._blocks.get(ip_address)
            if entry is None:
                return None
            if entry.expires_at <= time.monotonic():
                del self._blocks[ip_address]
                return None
            return entry

    def unblock(self, ip_address: str) -> bool:
        with self._lock:
            return self._blocks.pop(ip_address, None) is not None


blocked_ip_registry = BlockedIPRegistry()
