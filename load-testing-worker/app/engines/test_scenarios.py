from __future__ import annotations

import json
import os
import time
from pathlib import Path

from gevent import sleep
from gevent.lock import Semaphore
from locust import HttpUser, constant_pacing, events, task

_request_limit = int(os.environ.get("LOAD_TEST_MAX_REQUEST_COUNT", "1"))
_request_rate = int(os.environ.get("LOAD_TEST_MAX_REQUEST_RATE", "1"))
_max_response_bytes = 1024 * 1024
_scenario = os.environ.get("LOAD_TEST_SCENARIO", "HEALTH")
_metrics_path = Path(os.environ.get("LOAD_TEST_METRICS_PATH", "/tmp/locust-metrics.json"))
_progress_path = Path(os.environ.get("LOAD_TEST_PROGRESS_PATH", "/tmp/locust-progress.json"))
_request_lock = Semaphore()
_total_requests = 0
_failed_requests = 0
_failure_details: list[dict[str, str | int]] = []
_next_request_at = 0.0
_runner = None
_max_failure_details = 10


def _reserve_request() -> bool:
    global _total_requests, _next_request_at
    with _request_lock:
        if _total_requests >= _request_limit:
            if _runner:
                _runner.quit()
            return False
        now = time.monotonic()
        delay = max(0.0, _next_request_at - now)
        if delay:
            sleep(delay)
        _next_request_at = time.monotonic() + 1 / max(1, _request_rate)
        _total_requests += 1
        _write_progress()
    return True


def _write_progress() -> None:
    temp_path = _progress_path.with_suffix(".tmp")
    temp_path.write_text(
        json.dumps({
            "requests": _total_requests,
            "failures": _failed_requests,
            "failure_details": _failure_details,
        }),
        encoding="utf-8",
    )
    temp_path.replace(_progress_path)


@events.init.add_listener
def capture_runner(environment, **_kwargs) -> None:
    global _runner
    _runner = environment.runner


@events.request.add_listener
def count_failures(
    request_type,
    name,
    response_time,
    response_length,
    exception,
    response=None,
    **_kwargs,
) -> None:
    global _failed_requests
    if exception:
        with _request_lock:
            _failed_requests += 1
            if len(_failure_details) < _max_failure_details:
                detail = {
                    "method": str(request_type)[:8],
                    "path": str(name)[:120],
                    "exception_type": type(exception).__name__[:80],
                }
                status_code = getattr(response, "status_code", None)
                if isinstance(status_code, int):
                    detail["status_code"] = status_code
                _failure_details.append(detail)
            _write_progress()


@events.test_stop.add_listener
def write_metrics(environment, **_kwargs) -> None:
    total = environment.stats.total
    end_time = total.last_request_timestamp
    duration = max(0.0, float(end_time - total.start_time)) if end_time and total.start_time else 0.0
    metrics = {
        "total_requests": int(total.num_requests),
        "successful_requests": int(total.num_requests - total.num_failures),
        "failed_requests": int(total.num_failures),
        "requests_per_second": round(float(total.total_rps), 3),
        "median_latency_ms": total.get_response_time_percentile(0.50),
        "p95_latency_ms": total.get_response_time_percentile(0.95),
        "p99_latency_ms": total.get_response_time_percentile(0.99),
        "error_rate": round(
            (total.num_failures / total.num_requests) * 100 if total.num_requests else 0,
            3,
        ),
        "duration_seconds": round(duration, 3),
        "recovery_time_seconds": None,
    }
    _metrics_path.write_text(json.dumps(metrics), encoding="utf-8")
    _write_progress()


class AgnesFloraPublicReadOnlyUser(HttpUser):
    host = os.environ.get("LOAD_TEST_BASE_URL", "")
    wait_time = constant_pacing(
        max(
            1.0,
            int(os.environ.get("LOAD_TEST_VIRTUAL_USERS", "1"))
            / max(1, _request_rate),
        )
    )

    @task
    def approved_read_only_endpoint(self) -> None:
        if not _reserve_request():
            return
        if _scenario == "PUBLIC_VISITOR":
            path = "/"
        elif _scenario == "PUBLIC_READ_ONLY":
            path = "/api/v1/public/families"
        else:
            path = "/api/v1/health"

        with self.client.get(
            path,
            name=path,
            allow_redirects=False,
            stream=True,
            catch_response=True,
        ) as response:
            if response.status_code >= 400 or response.is_redirect:
                response.failure(f"Unexpected target response status {response.status_code}")
            content_length = response.headers.get("content-length")
            if content_length and int(content_length) > _max_response_bytes:
                response.failure("Target response exceeds the 1 MiB safety limit.")
            response.close()
