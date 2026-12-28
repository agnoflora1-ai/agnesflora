from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import psutil


def _cpu_capacity() -> float:
    for quota_path, period_path in (
        (Path("/sys/fs/cgroup/cpu.max"), None),
        (Path("/sys/fs/cgroup/cpu/cpu.cfs_quota_us"), Path("/sys/fs/cgroup/cpu/cpu.cfs_period_us")),
    ):
        try:
            values = quota_path.read_text(encoding="utf-8").split()
            if period_path is None:
                quota, period = values
                if quota != "max":
                    capacity = int(quota) / int(period)
                    if capacity > 0:
                        return capacity
            else:
                capacity = int(values[0]) / int(period_path.read_text(encoding="utf-8"))
                if capacity > 0:
                    return capacity
        except (OSError, ValueError, ZeroDivisionError):
            continue
    try:
        return float(len(os.sched_getaffinity(0)))
    except (AttributeError, OSError):
        return float(os.cpu_count() or 1)


def process_snapshot(process_id: int) -> dict[str, Any]:
    process = psutil.Process(process_id)
    rss = process.memory_info().rss
    cpu_capacity = _cpu_capacity()
    cpu = process.cpu_percent(interval=None) / cpu_capacity
    for child in process.children(recursive=True):
        try:
            rss += child.memory_info().rss
            cpu += child.cpu_percent(interval=None) / cpu_capacity
        except psutil.Error:
            continue
    return {
        "cpu_percent": round(cpu, 2),
        "memory_mb": round(rss / 1024 / 1024, 2),
    }
