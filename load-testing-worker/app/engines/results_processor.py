from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def read_result_file(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise RuntimeError("Locust did not produce its result file.")
    result = json.loads(path.read_text(encoding="utf-8"))
    required = {
        "total_requests",
        "successful_requests",
        "failed_requests",
        "requests_per_second",
        "median_latency_ms",
        "p95_latency_ms",
        "p99_latency_ms",
        "error_rate",
        "duration_seconds",
        "recovery_time_seconds",
    }
    if not required.issubset(result):
        raise RuntimeError("Locust result file is missing required measurements.")
    return result
