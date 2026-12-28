from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from threading import Event
from typing import Any

import httpx
import psutil

from app.config import WorkerSettings
from app.engines.results_processor import read_result_file
from app.monitoring.resource_monitor import process_snapshot
from app.security.execution_limits import LoadTestJob
from app.security.target_allowlist import resolve_staging_target
from app.storage.orchestrator import OrchestratorClient

_LOCUSTFILE = Path(__file__).resolve().parents[1] / "engines" / "test_scenarios.py"


def _terminate_process(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    try:
        if os.name == "nt":
            process.send_signal(signal.CTRL_BREAK_EVENT)
        else:
            os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=3)
    except (OSError, subprocess.TimeoutExpired):
        if os.name == "nt":
            process.kill()
        else:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        process.wait(timeout=3)


class JobExecutor:
    def __init__(self, settings: WorkerSettings, api: OrchestratorClient) -> None:
        self._settings = settings
        self._api = api

    def execute(
        self,
        payload: dict[str, Any],
        should_stop: Event | None = None,
        lease_lost: Event | None = None,
    ) -> None:
        job = LoadTestJob.from_payload(payload)
        target = resolve_staging_target(job.environment_id, self._settings)
        recovery_probe_budget = min(6, max(0, job.max_request_count - 1)) if job.profile == "RECOVERY" else 0
        load_request_limit = max(1, job.max_request_count - recovery_probe_budget)
        with tempfile.TemporaryDirectory(prefix=f"agnesflora-{job.id[:8]}-") as temp_dir:
            work_dir = Path(temp_dir)
            metrics_path = work_dir / "metrics.json"
            progress_path = work_dir / "progress.json"
            log_path = work_dir / "worker.log"
            env = {
                **os.environ,
                "LOAD_TEST_BASE_URL": target,
                "LOAD_TEST_SCENARIO": job.scenario,
                "LOAD_TEST_MAX_REQUEST_COUNT": str(load_request_limit),
                "LOAD_TEST_MAX_REQUEST_RATE": str(job.request_rate),
                "LOAD_TEST_VIRTUAL_USERS": str(job.virtual_users),
                "LOAD_TEST_METRICS_PATH": str(metrics_path),
                "LOAD_TEST_PROGRESS_PATH": str(progress_path),
            }
            command = [
                sys.executable,
                "-m",
                "locust",
                "-f",
                str(_LOCUSTFILE),
                "--headless",
                "--host",
                target,
                "--users",
                str(job.virtual_users),
                "--spawn-rate",
                str(max(1, job.virtual_users / max(1, job.ramp_up_seconds))),
                "--run-time",
                f"{job.duration_seconds}s",
                "--stop-timeout",
                "2",
                "--loglevel",
                "WARNING",
            ]
            with log_path.open("wb") as log_file:
                process = subprocess.Popen(
                    command,
                    env=env,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    cwd=_LOCUSTFILE.parent,
                    start_new_session=(os.name != "nt"),
                    creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0,
                )
                final_status = "COMPLETED"
                reason = None
                peak_cpu = 0.0
                peak_memory = 0.0
                started = time.monotonic()
                next_heartbeat = 0.0

                while process.poll() is None:
                    now = time.monotonic()
                    elapsed = now - started
                    if should_stop and should_stop.is_set():
                        if lease_lost and lease_lost.is_set():
                            final_status, reason = "FAILED", "Worker lease lost; execution stopped safely."
                        else:
                            final_status, reason = "CANCELLED", "Worker is shutting down safely."
                    recovery_allowance = 30 if job.profile == "RECOVERY" else 0
                    if elapsed > job.duration_seconds + recovery_allowance + 5:
                        final_status, reason = "TIMED_OUT", "Worker execution exceeded the job deadline."
                    try:
                        if self._api.is_cancelled(job.id):
                            final_status, reason = "CANCELLED", "Cancelled by Super Admin."
                    except (httpx.HTTPError, OSError):
                        final_status, reason = "FAILED", "Orchestrator status unavailable; stopped fail-closed."

                    try:
                        snapshot = process_snapshot(os.getpid())
                        peak_cpu = max(peak_cpu, snapshot["cpu_percent"])
                        peak_memory = max(peak_memory, snapshot["memory_mb"])
                        if snapshot["cpu_percent"] >= self._settings.cpu_limit_percent:
                            final_status, reason = "STOPPED_BY_SAFETY_LIMIT", "Worker CPU safety threshold reached."
                        if snapshot["memory_mb"] >= self._settings.memory_limit_mb:
                            final_status, reason = "STOPPED_BY_SAFETY_LIMIT", "Worker memory safety threshold reached."
                    except psutil.NoSuchProcess:
                        continue
                    except psutil.Error as exc:
                        _terminate_process(process)
                        raise RuntimeError("Worker resource monitoring failed; test stopped.") from exc

                    try:
                        progress = json.loads(progress_path.read_text(encoding="utf-8"))
                    except (OSError, json.JSONDecodeError):
                        progress = {"requests": 0, "failures": 0}
                    requests = int(progress.get("requests", 0))
                    failures = int(progress.get("failures", 0))
                    if requests >= 20 and failures / requests >= 0.2:
                        final_status, reason = "STOPPED_BY_SAFETY_LIMIT", "Target error rate reached the 20% safety threshold."

                    if reason:
                        _terminate_process(process)
                        break
                    try:
                        if now >= next_heartbeat:
                            self._api.heartbeat(job.id, {
                                "elapsed_seconds": round(elapsed, 1),
                                "requests": requests,
                                "failures": failures,
                                **snapshot,
                            })
                            next_heartbeat = now + 5
                        time.sleep(1)
                    except Exception:
                        _terminate_process(process)
                        raise

            logs = log_path.read_text(encoding="utf-8", errors="replace")[-8000:]
            try:
                progress = json.loads(progress_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                progress = {}
            if not isinstance(progress, dict):
                progress = {}
            failure_details = progress.get("failure_details", [])
            if isinstance(failure_details, list) and failure_details:
                logs = (
                    f"{logs}\nRequest failure samples "
                    "(exception messages and response bodies omitted):\n"
                    f"{json.dumps(failure_details[:10], separators=(',', ':'))}"
                )[-8000:]
            result = None
            if final_status == "COMPLETED" and process.returncode != 0:
                final_status = "FAILED"
                reason = "Locust process exited unsuccessfully."
            if final_status == "COMPLETED":
                result = read_result_file(metrics_path)
            elif metrics_path.is_file():
                try:
                    result = read_result_file(metrics_path)
                except (OSError, RuntimeError, json.JSONDecodeError):
                    reason = f"{reason or 'Test stopped early.'} Partial measurements were unavailable."
            if result is not None:
                result.update({"peak_cpu_percent": peak_cpu, "peak_memory_mb": peak_memory})
                if job.profile == "RECOVERY" and final_status == "COMPLETED":
                    recovery_time, recovery_requests, recovery_successes, recovery_cancelled = self._measure_recovery(
                        target,
                        job.environment_id,
                        recovery_probe_budget,
                        job.id,
                    )
                    result.update({
                        "total_requests": result["total_requests"] + recovery_requests,
                        "successful_requests": result["successful_requests"] + recovery_successes,
                        "failed_requests": result["failed_requests"] + recovery_requests - recovery_successes,
                        "recovery_time_seconds": recovery_time,
                    })
                    if recovery_cancelled:
                        final_status, reason = "CANCELLED", "Cancelled by Super Admin during recovery checks."
                    elif recovery_time is None:
                        final_status, reason = (
                            "STOPPED_BY_SAFETY_LIMIT",
                            "Staging did not recover within the bounded recovery window.",
                        )
            self._api.finish(job.id, final_status, result, reason, logs)

    def _measure_recovery(
        self,
        target: str,
        environment_id: str,
        max_probes: int,
        job_id: str,
    ) -> tuple[float | None, int, int, bool]:
        path = "/api/v1/health/ready" if environment_id == "staging-api" else "/"
        started = time.monotonic()
        probes = 0
        with httpx.Client(timeout=httpx.Timeout(3), follow_redirects=False) as client:
            for attempt in range(max_probes):
                if self._api.is_cancelled(job_id):
                    return None, probes, 0, True
                healthy = False
                try:
                    with client.stream("GET", f"{target}{path}") as response:
                        probes += 1
                        body = bytearray()
                        for chunk in response.iter_bytes():
                            if len(body) + len(chunk) > 1024 * 1024:
                                break
                            body.extend(chunk)
                        if environment_id == "staging-api" and response.status_code == 200:
                            payload = json.loads(body.decode("utf-8"))
                            status_value = payload.get("data", {}).get("status")
                            healthy = status_value in {"ready", "ok"}
                        elif environment_id == "staging-web":
                            healthy = 200 <= response.status_code < 300
                except (httpx.HTTPError, json.JSONDecodeError, UnicodeDecodeError):
                    healthy = False
                if healthy:
                    return round(time.monotonic() - started, 3), probes, 1, False
                if attempt + 1 < max_probes:
                    time.sleep(2)
        return None, probes, 0, False
