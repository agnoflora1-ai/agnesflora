from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from urllib.parse import urlsplit


@dataclass(frozen=True)
class WorkerSettings:
    orchestrator_url: str
    worker_token: str
    redis_url: str
    redis_token: str
    worker_id: str
    staging_api_url: str
    staging_web_url: str
    cpu_limit_percent: float
    memory_limit_mb: int

    @classmethod
    def from_env(cls) -> WorkerSettings:
        settings = cls(
            orchestrator_url=os.environ.get("LOAD_TEST_ORCHESTRATOR_URL", "").rstrip("/"),
            worker_token=os.environ.get("LOAD_TEST_WORKER_TOKEN", ""),
            redis_url=os.environ.get("UPSTASH_REDIS_REST_URL", ""),
            redis_token=os.environ.get("UPSTASH_REDIS_REST_TOKEN", ""),
            worker_id=os.environ.get("LOAD_TEST_WORKER_ID", str(uuid.uuid4())),
            staging_api_url=os.environ.get("LOAD_TEST_STAGING_API_URL", "").rstrip("/"),
            staging_web_url=os.environ.get("LOAD_TEST_STAGING_WEB_URL", "").rstrip("/"),
            cpu_limit_percent=float(os.environ.get("LOAD_TEST_WORKER_CPU_LIMIT_PERCENT", "85")),
            memory_limit_mb=int(os.environ.get("LOAD_TEST_WORKER_MEMORY_LIMIT_MB", "384")),
        )
        settings.validate()
        return settings

    def validate(self) -> None:
        if not self.worker_token or len(self.worker_token) < 32:
            raise ValueError("LOAD_TEST_WORKER_TOKEN must be a dedicated secret of at least 32 characters.")
        redis = urlsplit(self.redis_url)
        if (
            redis.scheme != "https"
            or not redis.hostname
            or redis.username
            or redis.password
            or redis.query
            or redis.fragment
            or not self.redis_token
        ):
            raise ValueError("Upstash Redis must be configured; the worker fails closed without it.")
        orchestrator = urlsplit(self.orchestrator_url)
        if (
            orchestrator.scheme != "https"
            or not orchestrator.hostname
            or orchestrator.username
            or orchestrator.password
            or orchestrator.query
            or orchestrator.fragment
            or orchestrator.path not in ("", "/")
        ):
            raise ValueError("LOAD_TEST_ORCHESTRATOR_URL must use HTTPS.")
        if not (self.staging_api_url or self.staging_web_url):
            raise ValueError("Configure at least one approved staging target.")
        if self.cpu_limit_percent <= 0 or self.cpu_limit_percent > 100:
            raise ValueError("Worker CPU limit must be between 1 and 100 percent.")
        if self.memory_limit_mb < 128:
            raise ValueError("Worker memory limit must be at least 128 MB.")
        for label, target in (
            ("LOAD_TEST_STAGING_API_URL", self.staging_api_url),
            ("LOAD_TEST_STAGING_WEB_URL", self.staging_web_url),
        ):
            if target:
                parsed = urlsplit(target)
                if (
                    parsed.scheme != "https"
                    or not parsed.hostname
                    or "staging" not in parsed.hostname.lower()
                ):
                    raise ValueError(f"{label} must be an HTTPS URL on a staging hostname.")
                if parsed.username or parsed.password or parsed.query or parsed.fragment:
                    raise ValueError(f"{label} must not contain credentials, query strings, or fragments.")
                if parsed.path not in ("", "/"):
                    raise ValueError(f"{label} must be an origin URL without a path.")
