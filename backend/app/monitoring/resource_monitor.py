from __future__ import annotations

import os
import platform
import time
from typing import Any


def collect_resource_snapshot() -> dict[str, Any]:
    """Return real process/runtime measurements exposed by this host."""
    snapshot: dict[str, Any] = {
        "collected_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "host-process",
        "platform": platform.system(),
        "cpu_percent": None,
        "ram_percent": None,
        "available_ram_mb": None,
        "process_ram_mb": None,
        "disk_percent": None,
        "active_connections": None,
    }

    try:
        import psutil

        process = psutil.Process(os.getpid())
        memory = psutil.virtual_memory()
        disk = psutil.disk_usage("/")
        snapshot.update(
            {
                "cpu_percent": round(psutil.cpu_percent(interval=None), 2),
                "ram_percent": round(memory.percent, 2),
                "available_ram_mb": round(memory.available / 1024 / 1024, 2),
                "process_ram_mb": round(process.memory_info().rss / 1024 / 1024, 2),
                "disk_percent": round(disk.percent, 2),
                "active_connections": sum(
                    1 for connection in process.connections(kind="inet")
                    if connection.status == psutil.CONN_ESTABLISHED
                ),
            }
        )
        return snapshot
    except ImportError:
        snapshot["source"] = "unavailable:psutil-not-installed"
    except Exception:
        snapshot["source"] = "unavailable"

    # Linux fallback for Render/container hosts when psutil is unavailable.
    try:
        with open("/proc/meminfo", encoding="utf-8") as meminfo:
            values = {}
            for line in meminfo:
                key, _, rest = line.partition(":")
                values[key] = rest.strip().split()[0] if rest.strip() else "0"
        total_kb = int(values.get("MemTotal", "0"))
        available_kb = int(values.get("MemAvailable", values.get("MemFree", "0")))
        if total_kb:
            snapshot["ram_percent"] = round((1 - available_kb / total_kb) * 100, 2)
            snapshot["available_ram_mb"] = round(available_kb / 1024, 2)
        snapshot["source"] = "linux-proc"
    except Exception:
        pass
    return snapshot
