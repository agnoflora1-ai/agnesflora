from __future__ import annotations

import math
from typing import Any

NEARBY_ZONE_THRESHOLD_METERS = 15.0


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    r = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def find_nearby_location(
    rows: list[dict[str, Any]],
    latitude: float,
    longitude: float,
    *,
    exclude_id: str | None = None,
    max_meters: float = NEARBY_ZONE_THRESHOLD_METERS,
) -> tuple[dict[str, Any], float] | None:
    """Return the closest location row within max_meters, or None."""
    best: tuple[dict[str, Any], float] | None = None
    for row in rows:
        if exclude_id and str(row.get("id")) == exclude_id:
            continue
        r_lat = row.get("latitude")
        r_lng = row.get("longitude")
        if r_lat is None or r_lng is None:
            continue
        try:
            dist = haversine_meters(latitude, longitude, float(r_lat), float(r_lng))
        except (TypeError, ValueError):
            continue
        if dist <= max_meters and (best is None or dist < best[1]):
            best = (row, dist)
    return best
