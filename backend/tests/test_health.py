from __future__ import annotations

from fastapi.testclient import TestClient


def test_liveness_probe(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "ok"
    assert body["data"]["service"] == "AgnesFlora API"
    assert "request_id" in body["meta"]
    assert response.headers.get("X-Request-ID")
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    assert response.headers.get("X-Frame-Options") == "DENY"


def test_readiness_probe_reports_unconfigured_honestly(client: TestClient) -> None:
    response = client.get("/api/v1/health/ready")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "unconfigured"
    deps = body["data"]["dependencies"]
    assert deps["supabase_postgresql"]["status"] == "unconfigured"
    assert deps["upstash_redis"]["status"] == "unconfigured"


def test_openapi_schema_lists_all_route_groups(client: TestClient) -> None:
    response = client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    paths = set(response.json()["paths"].keys())
    expected_prefixes = [
        "/api/v1/health",
        "/api/v1/auth/me",
        "/api/v1/users/me",
        "/api/v1/plants",
        "/api/v1/plants/{slug}",
        "/api/v1/teachers/context",
        "/api/v1/admin/roles",
        "/api/v1/admin/settings",
        "/api/v1/admin/audit-logs",
        "/api/v1/analytics/status",
        "/api/v1/qr/{code}",
        "/api/v1/notifications",
        "/api/v1/app-updates/check",
        "/api/v1/app-updates/releases",
    ]
    for path in expected_prefixes:
        assert path in paths, f"Missing OpenAPI route: {path}"
