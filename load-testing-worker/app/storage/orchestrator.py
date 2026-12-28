from __future__ import annotations

from typing import Any

import httpx


class OrchestratorClient:
    def __init__(self, base_url: str, token: str, worker_id: str) -> None:
        self._client = httpx.Client(
            base_url=base_url,
            headers={
                "Authorization": f"Bearer {token}",
                "X-Worker-ID": worker_id,
            },
            timeout=httpx.Timeout(5.0, connect=3.0),
            follow_redirects=False,
        )

    def claim(self, job_id: str) -> dict[str, Any] | None:
        response = self._client.post(f"/api/v1/admin/security/load-tests/worker/jobs/{job_id}/claim")
        if response.status_code == 409:
            return None
        response.raise_for_status()
        return response.json()["data"]

    def heartbeat(self, job_id: str, metrics: dict[str, Any]) -> None:
        response = self._client.post(
            f"/api/v1/admin/security/load-tests/worker/jobs/{job_id}/heartbeat",
            json={"metrics": metrics},
        )
        response.raise_for_status()

    def is_cancelled(self, job_id: str) -> bool:
        response = self._client.get(
            f"/api/v1/admin/security/load-tests/worker/jobs/{job_id}/cancellation"
        )
        response.raise_for_status()
        return bool(response.json()["data"]["cancelled"])

    def finish(
        self,
        job_id: str,
        status: str,
        result: dict[str, Any] | None,
        reason: str | None = None,
        logs: str = "",
    ) -> None:
        response = self._client.post(
            f"/api/v1/admin/security/load-tests/worker/jobs/{job_id}/finish",
            json={
                "status": status,
                "result": result,
                "reason": reason,
                "logs": logs[-8000:],
            },
        )
        response.raise_for_status()

    def worker_heartbeat(self, payload: dict[str, Any]) -> None:
        response = self._client.post(
            "/api/v1/admin/security/load-tests/worker/heartbeat",
            json=payload,
        )
        response.raise_for_status()

    def close(self) -> None:
        self._client.close()
