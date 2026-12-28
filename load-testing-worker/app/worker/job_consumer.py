from __future__ import annotations

import json
import logging
import signal
import threading
import time
import uuid
from typing import Any

import os
from upstash_redis import Redis

from app.config import WorkerSettings
from app.monitoring.resource_monitor import process_snapshot
from app.storage.orchestrator import OrchestratorClient
from app.worker.job_executor import JobExecutor

logger = logging.getLogger("agnesflora.load_test_worker")

QUEUE_KEY = "agnesflora:load-tests:queue"
PROCESSING_KEY = "agnesflora:load-tests:processing"
WORKER_HEARTBEAT_KEY = "agnesflora:load-tests:worker"
WORKER_LOCK_KEY = "agnesflora:load-tests:worker-lock"


class JobConsumer:
    def __init__(self, settings: WorkerSettings) -> None:
        self._settings = settings
        self._redis = Redis(url=settings.redis_url, token=settings.redis_token)
        self._api = OrchestratorClient(settings.orchestrator_url, settings.worker_token, settings.worker_id)
        self._executor = JobExecutor(settings, self._api)
        self._stop = threading.Event()
        self._lease_lost = threading.Event()
        self._lock_value = f"{settings.worker_id}:{uuid.uuid4().hex}"

    def stop(self, *_args: Any) -> None:
        self._stop.set()

    def run(self) -> None:
        signal.signal(signal.SIGTERM, self.stop)
        signal.signal(signal.SIGINT, self.stop)
        if not self._redis.set(WORKER_LOCK_KEY, self._lock_value, nx=True, ex=30):
            raise RuntimeError("Another load-test worker holds the execution lease.")
        lease_thread = self._start_lease_thread()
        try:
            self._recover_interrupted_jobs()
            next_heartbeat = 0.0
            while not self._stop.is_set():
                now = time.monotonic()
                if now >= next_heartbeat:
                    self._publish_heartbeat(active_job_id=None)
                    next_heartbeat = now + 15
                job_id = self._redis.rpoplpush(QUEUE_KEY, PROCESSING_KEY)
                if job_id is None:
                    self._stop.wait(2)
                    continue
                self._publish_heartbeat(active_job_id=str(job_id))
                self._execute_job(str(job_id))
                self._publish_heartbeat(active_job_id=None)
        finally:
            self._stop.set()
            lease_thread.join(timeout=2)
            self._redis.eval(
                "if redis.call('GET', KEYS[1]) == ARGV[1] then "
                "local heartbeat = redis.call('GET', KEYS[2]); "
                "if heartbeat and cjson.decode(heartbeat).worker_id == ARGV[2] then "
                "redis.call('DEL', KEYS[2]); end; "
                "return redis.call('DEL', KEYS[1]); else return 0 end",
                [WORKER_LOCK_KEY, WORKER_HEARTBEAT_KEY],
                [self._lock_value, self._settings.worker_id],
            )
            self._api.close()

    def run_job_once(self, job_id: str, lease_wait_seconds: int = 600) -> None:
        signal.signal(signal.SIGTERM, self.stop)
        signal.signal(signal.SIGINT, self.stop)
        deadline = time.monotonic() + lease_wait_seconds
        while not self._stop.is_set():
            if self._redis.set(WORKER_LOCK_KEY, self._lock_value, nx=True, ex=30):
                break
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                try:
                    self._api.finish(
                        job_id,
                        "FAILED",
                        None,
                        "Worker could not acquire the execution lease before its deadline.",
                    )
                finally:
                    self._api.close()
                return
            self._stop.wait(min(5, remaining))
        else:
            self._api.close()
            return

        lease_thread = self._start_lease_thread()
        try:
            self._recover_interrupted_jobs()
            self._publish_heartbeat(active_job_id=job_id)
            moved = self._redis.eval(
                "if redis.call('LREM', KEYS[1], 1, ARGV[1]) == 1 then "
                "redis.call('LPUSH', KEYS[2], ARGV[1]); return 1 else return 0 end",
                [QUEUE_KEY, PROCESSING_KEY],
                [job_id],
            )
            if moved:
                self._execute_job(job_id)
            else:
                logger.info("Load-test job %s is no longer waiting in the queue", job_id)
        finally:
            self._stop.set()
            lease_thread.join(timeout=2)
            self._release_lease()
            self._api.close()

    def _start_lease_thread(self) -> threading.Thread:
        lease_thread = threading.Thread(target=self._keep_lease, name="worker-lease", daemon=True)
        lease_thread.start()
        return lease_thread

    def _release_lease(self) -> None:
        self._redis.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then "
            "local heartbeat = redis.call('GET', KEYS[2]); "
            "if heartbeat and cjson.decode(heartbeat).worker_id == ARGV[2] then "
            "redis.call('DEL', KEYS[2]); end; "
            "return redis.call('DEL', KEYS[1]); else return 0 end",
            [WORKER_LOCK_KEY, WORKER_HEARTBEAT_KEY],
            [self._lock_value, self._settings.worker_id],
        )

    def _refresh_lease(self) -> None:
        refreshed = self._redis.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('EXPIRE', KEYS[1], ARGV[2]) else return 0 end",
            [WORKER_LOCK_KEY],
            [self._lock_value, "30"],
        )
        if not refreshed:
            self._lease_lost.set()
            self._stop.set()
            raise RuntimeError("Worker execution lease was lost.")

    def _keep_lease(self) -> None:
        while not self._stop.wait(10):
            try:
                self._refresh_lease()
            except Exception:
                logger.exception("Load-test worker lost its execution lease")
                self._lease_lost.set()
                self._stop.set()
                return

    def _publish_heartbeat(self, active_job_id: str | None) -> None:
        targets = {
            environment_id: target
            for environment_id, target in (
                ("staging-api", self._settings.staging_api_url),
                ("staging-web", self._settings.staging_web_url),
            )
            if target
        }
        payload = {
            "worker_id": self._settings.worker_id,
            "active_job_id": active_job_id,
            "queue_size": int(self._redis.llen(QUEUE_KEY)),
            "timestamp": time.time(),
            "metrics": process_snapshot(os.getpid()),
            "environments": list(targets),
            "targets": targets,
        }
        self._redis.set(WORKER_HEARTBEAT_KEY, json.dumps(payload), ex=60)
        self._api.worker_heartbeat(payload)

    def _recover_interrupted_jobs(self) -> None:
        abandoned = self._redis.lrange(PROCESSING_KEY, 0, -1) or []
        for raw_id in abandoned:
            job_id = str(raw_id)
            try:
                self._api.finish(
                    job_id,
                    "FAILED",
                    None,
                    "Worker restarted while this job was running; it was not automatically retried.",
                    "Interrupted job recovered from worker processing queue.",
                )
            except Exception as exc:
                logger.exception("Could not reconcile interrupted load-test job")
                raise RuntimeError("Worker startup blocked until abandoned jobs are reconciled.") from exc
            self._redis.lrem(PROCESSING_KEY, 1, raw_id)

    def _execute_job(self, job_id: str) -> None:
        try:
            payload = self._api.claim(job_id)
            if payload is None:
                self._redis.lrem(PROCESSING_KEY, 1, job_id)
                return
            self._executor.execute(
                payload,
                should_stop=self._stop,
                lease_lost=self._lease_lost,
            )
        except Exception as exc:
            logger.exception("Load-test worker job failed")
            try:
                self._api.finish(job_id, "FAILED", None, exc.__class__.__name__)
            except Exception as report_error:
                logger.exception("Could not report failed load-test job")
                raise RuntimeError("Worker stopped because it could not reconcile the job state.") from report_error
            self._redis.lrem(PROCESSING_KEY, 1, job_id)
        else:
            self._redis.lrem(PROCESSING_KEY, 1, job_id)


def run_worker() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    JobConsumer(WorkerSettings.from_env()).run()


def run_job_once(job_id: str) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    normalized_id = str(uuid.UUID(job_id))
    JobConsumer(WorkerSettings.from_env()).run_job_once(normalized_id)
