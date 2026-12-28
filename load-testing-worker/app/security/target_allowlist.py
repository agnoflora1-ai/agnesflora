from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

from app.config import WorkerSettings


def resolve_staging_target(environment_id: str, settings: WorkerSettings) -> str:
    targets = {
        "staging-api": settings.staging_api_url,
        "staging-web": settings.staging_web_url,
    }
    target = targets.get(environment_id, "")
    if not target:
        raise ValueError(f"Staging environment {environment_id!r} is not configured.")

    parsed = urlsplit(target)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("Only configured HTTPS staging origins are allowed.")
    if "production" in parsed.hostname.lower() or "staging" not in parsed.hostname.lower():
        raise ValueError("Only explicit staging hostnames are permitted.")

    try:
        resolved = socket.getaddrinfo(parsed.hostname, parsed.port or 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise ValueError("The configured staging host could not be resolved.") from exc
    if not resolved:
        raise ValueError("The configured staging host has no DNS addresses.")
    for result in resolved:
        address = ipaddress.ip_address(result[4][0])
        if not address.is_global:
            raise ValueError("Staging host resolved to a private, reserved, or non-public IP address.")
    return target
