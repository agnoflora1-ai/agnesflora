from __future__ import annotations

import logging
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.redis import get_cache_service

logger = logging.getLogger("agnesflora.maintenance")

_PUBLIC_DATA_PREFIXES = (
    "/api/v1/plants",
    "/api/v1/public/",
    "/api/v1/qr/public",
    "/api/v1/ai/public",
)

_PRIVATE_USER_PREFIXES = (
    "/api/v1/student",
    "/api/v1/teacher",
    "/api/v1/notifications",
    "/api/v1/users",
    "/api/v1/qr",
    "/api/v1/ai",
)

_ALWAYS_ALLOWED_PREFIXES = (
    "/api/v1/health",
    "/api/v1/public/system-status",
    "/api/v1/auth",
    "/api/v1/admin",
    "/api/v1/docs",
    "/api/v1/redoc",
    "/api/v1/openapi.json",
)


def _should_block_path(path: str, status_data: dict[str, Any]) -> bool:
    if not status_data.get("block_access"):
        return False
    if status_data.get("window_status") != "ACTIVE":
        return False
    if path == "/" or any(path.startswith(p) for p in _ALWAYS_ALLOWED_PREFIXES):
        return False
    if status_data.get("web_enabled") and any(
        path.startswith(p) for p in _PUBLIC_DATA_PREFIXES
    ):
        return True
    return bool(
        (status_data.get("portal_enabled") or status_data.get("mobile_enabled"))
        and any(path.startswith(p) for p in _PRIVATE_USER_PREFIXES)
    )


class MaintenanceLockoutMiddleware(BaseHTTPMiddleware):
    """Returns 503 Service Unavailable during an ACTIVE hard maintenance shutdown.

    Reads strictly from Upstash Redis (`public:system-status:v1`) so normal
    requests pay zero extra PostgreSQL queries. Always allows health, auth,
    system-status, and /api/v1/admin/* so Super Admin is never locked out.
    """

    async def dispatch(self, request: Request, call_next: Any) -> Any:
        if request.method == "OPTIONS":
            return await call_next(request)

        path = request.url.path
        if not path.startswith("/api/v1/"):
            return await call_next(request)
        if any(path.startswith(p) for p in _ALWAYS_ALLOWED_PREFIXES):
            return await call_next(request)

        try:
            cached = get_cache_service().get_json("public:system-status", "v1")
            if isinstance(cached, dict) and _should_block_path(path, cached):
                end_at = cached.get("scheduled_end_at") or cached.get("expected_completion_at")
                return JSONResponse(
                    status_code=503,
                    headers={"Retry-After": "300"},
                    content={
                        "success": False,
                        "error": {
                            "code": "MAINTENANCE_SHUTDOWN",
                            "message": cached.get("message")
                            or "AgnesFlora is temporarily offline for scheduled maintenance.",
                            "details": {
                                "window_status": cached.get("window_status"),
                                "scheduled_end_at": end_at,
                            },
                        },
                    },
                )
        except Exception as exc:
            logger.debug("Maintenance middleware skipped due to cache read error: %s", exc)

        return await call_next(request)
