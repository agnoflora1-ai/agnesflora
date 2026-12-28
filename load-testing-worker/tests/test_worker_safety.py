from __future__ import annotations

import json
import socket
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.config import WorkerSettings
from app.engines.results_processor import read_result_file
from app.engines import test_scenarios
from app.security.execution_limits import LoadTestJob
from app.security.target_allowlist import resolve_staging_target
from app.storage import orchestrator
from app.worker import job_consumer


def worker_settings() -> WorkerSettings:
    return WorkerSettings(
        orchestrator_url="https://control.example.com",
        worker_token="x" * 40,
        redis_url="https://redis.example.com",
        redis_token="redis-token",
        worker_id="test-worker",
        staging_api_url="https://staging-api.example.com",
        staging_web_url="",
        cpu_limit_percent=85,
        memory_limit_mb=384,
    )


def recovery_job() -> LoadTestJob:
    return LoadTestJob(
        id="job-1",
        environment_id="staging-api",
        profile="RECOVERY",
        scenario="HEALTH",
        virtual_users=2,
        duration_seconds=30,
        ramp_up_seconds=5,
        request_rate=1,
        max_request_count=20,
    )


def test_job_rejects_profile_budget_overrun() -> None:
    job = LoadTestJob(
        id="job-1",
        environment_id="staging-api",
        profile="SMOKE",
        scenario="HEALTH",
        virtual_users=3,
        duration_seconds=10,
        ramp_up_seconds=2,
        request_rate=1,
        max_request_count=10,
    )
    with pytest.raises(ValueError, match="profile"):
        job.validate()


def test_recovery_requires_health_scenario_and_probe_budget() -> None:
    job = recovery_job()
    job.validate()
    invalid = LoadTestJob(
        **{**job.__dict__, "scenario": "PUBLIC_READ_ONLY"}
    )
    with pytest.raises(ValueError, match="Recovery"):
        invalid.validate()


def test_worker_rejects_non_staging_environment_without_dns(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail_dns(*_args: object, **_kwargs: object) -> list[object]:
        raise AssertionError("DNS must not be used for an unknown environment.")

    monkeypatch.setattr(socket, "getaddrinfo", fail_dns)
    with pytest.raises(ValueError, match="not configured"):
        resolve_staging_target("production", worker_settings())


def test_worker_rejects_private_staging_dns_address(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))],
    )
    with pytest.raises(ValueError, match="non-public"):
        resolve_staging_target("staging-api", worker_settings())


def test_worker_accepts_resolved_public_staging_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))],
    )
    assert resolve_staging_target("staging-api", worker_settings()) == "https://staging-api.example.com"


def test_worker_rejects_request_count_above_rate_duration_budget() -> None:
    job = LoadTestJob(
        id="job-1",
        environment_id="staging-api",
        profile="NORMAL",
        scenario="HEALTH",
        virtual_users=2,
        duration_seconds=10,
        ramp_up_seconds=2,
        request_rate=1,
        max_request_count=20,
    )
    with pytest.raises(ValueError, match="rate-duration"):
        job.validate()


def test_worker_rejects_malformed_orchestrator_url() -> None:
    settings = WorkerSettings(
        **{**worker_settings().__dict__, "orchestrator_url": "https://"}
    )
    with pytest.raises(ValueError, match="ORCHESTRATOR_URL"):
        settings.validate()


def test_orchestrator_client_uses_backend_worker_routes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paths: list[str] = []

    class FakeResponse:
        status_code = 200

        def raise_for_status(self) -> None:
            pass

        def json(self) -> dict[str, object]:
            return {"data": {"cancelled": False, "id": "job-1"}}

    class FakeClient:
        def __init__(self, **_kwargs: object) -> None:
            pass

        def post(self, path: str, **_kwargs: object) -> FakeResponse:
            paths.append(path)
            return FakeResponse()

        def get(self, path: str, **_kwargs: object) -> FakeResponse:
            paths.append(path)
            return FakeResponse()

        def close(self) -> None:
            pass

    monkeypatch.setattr(orchestrator.httpx, "Client", FakeClient)
    client = orchestrator.OrchestratorClient(
        "https://control.example.com",
        "x" * 40,
        "test-worker",
    )
    client.claim("job-1")
    client.heartbeat("job-1", {})
    client.is_cancelled("job-1")
    client.finish("job-1", "FAILED", None)
    client.worker_heartbeat({})

    assert paths == [
        "/api/v1/admin/security/worker/jobs/job-1/claim",
        "/api/v1/admin/security/worker/jobs/job-1/heartbeat",
        "/api/v1/admin/security/worker/jobs/job-1/cancellation",
        "/api/v1/admin/security/worker/jobs/job-1/finish",
        "/api/v1/admin/security/worker/heartbeat",
    ]


def test_on_demand_worker_claims_only_its_dispatched_job(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    job_id = "job-1"
    executed: list[str] = []
    redis_state: dict[str, object] = {"queue": [job_id], "processing": [], "lock": None}

    class FakeRedis:
        def __init__(self, **_kwargs: object) -> None:
            pass

        def set(self, key: str, value: str, **_kwargs: object) -> bool:
            if key == job_consumer.WORKER_LOCK_KEY:
                if redis_state["lock"] is not None:
                    return False
                redis_state["lock"] = value
            return True

        def lrange(self, key: str, _start: int, _end: int) -> list[str]:
            list_name = (
                "queue" if key == job_consumer.QUEUE_KEY else "processing"
            )
            return list(redis_state[list_name])

        def llen(self, _key: str) -> int:
            return len(redis_state["queue"])

        def eval(self, _script: str, keys: list[str], args: list[str]) -> int:
            if keys == [job_consumer.QUEUE_KEY, job_consumer.PROCESSING_KEY]:
                redis_state["queue"].remove(args[0])
                redis_state["processing"].append(args[0])
                return 1
            redis_state["lock"] = None
            redis_state["processing"].clear()
            return 1

        def lrem(self, key: str, _count: int, value: str) -> None:
            list_name = (
                "queue" if key == job_consumer.QUEUE_KEY else "processing"
            )
            redis_state[list_name].remove(value)

    class FakeApi:
        def __init__(self, *_args: object) -> None:
            self.closed = False

        def worker_heartbeat(self, _payload: dict[str, object]) -> None:
            pass

        def claim(self, requested_job_id: str) -> dict[str, str]:
            assert requested_job_id == job_id
            return {"id": requested_job_id}

        def finish(self, *_args: object) -> None:
            raise AssertionError("A valid queued job should not be failed.")

        def close(self) -> None:
            self.closed = True

    class FakeExecutor:
        def __init__(self, *_args: object) -> None:
            pass

        def execute(
            self,
            payload: dict[str, str],
            *,
            should_stop: object,
            lease_lost: object,
        ) -> None:
            executed.append(payload["id"])

    monkeypatch.setattr(job_consumer, "Redis", FakeRedis)
    monkeypatch.setattr(job_consumer, "OrchestratorClient", FakeApi)
    monkeypatch.setattr(job_consumer, "JobExecutor", FakeExecutor)

    job_consumer.JobConsumer(worker_settings()).run_job_once(job_id)

    assert executed == [job_id]
    assert redis_state["queue"] == []
    assert redis_state["processing"] == []
    assert redis_state["lock"] is None


def test_result_processor_requires_measured_fields(tmp_path: Path) -> None:
    result_path = tmp_path / "metrics.json"
    result_path.write_text('{"total_requests": 1}', encoding="utf-8")
    with pytest.raises(RuntimeError, match="missing required measurements"):
        read_result_file(result_path)


def test_locust_request_counter_stops_at_authorized_cap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(test_scenarios, "_request_limit", 2)
    monkeypatch.setattr(test_scenarios, "_request_rate", 1000000)
    monkeypatch.setattr(test_scenarios, "_total_requests", 0)
    monkeypatch.setattr(test_scenarios, "_next_request_at", 0.0)
    monkeypatch.setattr(test_scenarios, "_runner", None)
    monkeypatch.setattr(test_scenarios, "_progress_path", tmp_path / "progress.json")
    assert test_scenarios._reserve_request() is True
    assert test_scenarios._reserve_request() is True
    assert test_scenarios._reserve_request() is False
    assert test_scenarios._total_requests == 2


def test_locust_failure_details_include_status_and_exception_type_only(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    progress_path = tmp_path / "progress.json"
    monkeypatch.setattr(test_scenarios, "_progress_path", progress_path)
    monkeypatch.setattr(test_scenarios, "_failed_requests", 0)
    monkeypatch.setattr(test_scenarios, "_failure_details", [])

    test_scenarios.count_failures(
        "GET",
        "/api/v1/health",
        47,
        0,
        RuntimeError("sensitive response content"),
        response=SimpleNamespace(status_code=503),
    )

    progress = json.loads(progress_path.read_text(encoding="utf-8"))
    assert progress["failures"] == 1
    assert progress["failure_details"] == [{
        "method": "GET",
        "path": "/api/v1/health",
        "exception_type": "RuntimeError",
        "status_code": 503,
    }]
    assert "sensitive response content" not in progress_path.read_text(encoding="utf-8")


def test_locust_failure_details_are_bounded(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    progress_path = tmp_path / "progress.json"
    monkeypatch.setattr(test_scenarios, "_progress_path", progress_path)
    monkeypatch.setattr(test_scenarios, "_failed_requests", 0)
    monkeypatch.setattr(test_scenarios, "_failure_details", [])

    for _ in range(test_scenarios._max_failure_details + 2):
        test_scenarios.count_failures(
            "GET",
            "/api/v1/health",
            47,
            0,
            RuntimeError("connection refused"),
        )

    progress = json.loads(progress_path.read_text(encoding="utf-8"))
    assert progress["failures"] == test_scenarios._max_failure_details + 2
    assert len(progress["failure_details"]) == test_scenarios._max_failure_details


def test_locust_results_match_backend_measurement_contract(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    metrics_path = tmp_path / "metrics.json"
    monkeypatch.setattr(test_scenarios, "_metrics_path", metrics_path)
    monkeypatch.setattr(test_scenarios, "_progress_path", tmp_path / "progress.json")
    monkeypatch.setattr(test_scenarios, "_total_requests", 4)
    monkeypatch.setattr(test_scenarios, "_failed_requests", 1)
    total = SimpleNamespace(
        last_request_timestamp=12.0,
        start_time=10.0,
        num_requests=4,
        num_failures=1,
        total_rps=1.5,
        get_response_time_percentile=lambda _percentile: 25.0,
    )
    test_scenarios.write_metrics(SimpleNamespace(stats=SimpleNamespace(total=total)))
    result = read_result_file(metrics_path)
    assert result["total_requests"] == 4
    assert result["duration_seconds"] == 2.0
    assert result["recovery_time_seconds"] is None
