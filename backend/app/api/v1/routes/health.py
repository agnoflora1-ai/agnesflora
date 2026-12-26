from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter

from app.core.config import get_settings
from app.core.redis import get_cache_service
from app.core.responses import APIResponse
from app.core.supabase import check_supabase_readiness

router = APIRouter(prefix="/health", tags=["Health Monitoring"])

_PROCESS_START = time.monotonic()


@router.get("", response_model=APIResponse[dict[str, Any]], summary="Liveness probe")
@router.get("/live", response_model=APIResponse[dict[str, Any]], summary="Lightweight liveness")
async def liveness_check() -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    return APIResponse(
        data={
            "status": "ok",
            "service": settings.app_name,
            "version": settings.app_version,
            "environment": settings.environment,
            "uptime_seconds": round(time.monotonic() - _PROCESS_START, 2),
        }
    )


@router.get(
    "/ready",
    response_model=APIResponse[dict[str, Any]],
    summary="Readiness probe (honest dependency status)",
)
async def readiness_check() -> APIResponse[dict[str, Any]]:
    settings = get_settings()
    supabase_status = check_supabase_readiness()
    redis_status = get_cache_service().ping()

    overall = (
        "ready"
        if supabase_status.get("status") == "connected"
        and redis_status.get("status") in ("connected", "unconfigured")
        else "degraded"
    )
    if supabase_status.get("status") == "unconfigured":
        overall = "unconfigured"

    return APIResponse(
        data={
            "status": overall,
            "environment": settings.environment,
            "dependencies": {
                "supabase_postgresql": supabase_status,
                "upstash_redis": redis_status,
            },
        }
    )
