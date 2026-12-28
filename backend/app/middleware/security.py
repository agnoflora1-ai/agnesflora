from __future__ import annotations

import time
from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings
from app.core.redis import get_trusted_client_ip
from app.security.ip_management import blocked_ip_registry
from app.security.threat_detection import threat_detector


class SecurityProtectionMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        settings = get_settings()
        ip_address = get_trusted_client_ip(request)
        block = blocked_ip_registry.is_blocked(ip_address)
        if block:
            return Response(
                content='{"error":{"code":"IP_TEMPORARILY_BLOCKED","message":"This IP address is temporarily blocked."}}',
                status_code=403,
                media_type="application/json",
                headers={"Retry-After": str(max(1, int(block.expires_at - time.monotonic())))},
            )

        if request.method in ("POST", "PUT", "PATCH"):
            content_length = request.headers.get("content-length")
            try:
                too_large = bool(content_length and int(content_length) > settings.max_request_body_bytes)
            except ValueError:
                too_large = True
            if too_large:
                return Response(
                    content='{"error":{"code":"REQUEST_TOO_LARGE","message":"Request body exceeds the configured limit."}}',
                    status_code=413,
                    media_type="application/json",
                )

        response = await call_next(request)
        detection = threat_detector.observe_request(ip_address, request.url.path, response.status_code)
        if response.status_code in (401, 403) and "/auth/" in request.url.path:
            detection = threat_detector.observe_auth_failure(ip_address, request.url.path) or detection
        if response.status_code == 429:
            response.headers["X-Security-Event"] = "RATE_LIMIT_VIOLATION"
        if detection:
            response.headers["X-Threat-Category"] = detection["category"]
        return response
