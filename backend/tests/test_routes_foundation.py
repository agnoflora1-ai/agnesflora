from __future__ import annotations

from fastapi.testclient import TestClient


def test_categories_endpoint_returns_canonical_list(client: TestClient) -> None:
    response = client.get("/api/v1/plants/meta/categories")
    assert response.status_code == 200
    data = response.json()["data"]
    assert "TREE" in data
    assert "MEDICINAL" in data
    assert "ORCHID" in data


def test_public_plants_returns_503_when_db_unconfigured(client: TestClient) -> None:
    response = client.get("/api/v1/plants")
    assert response.status_code == 503
    body = response.json()
    assert body["success"] is False
    assert body["error"]["code"] == "DATABASE_UNCONFIGURED"


def test_qr_resolution_returns_503_when_db_unconfigured(client: TestClient) -> None:
    response = client.get("/api/v1/qr/SAC-NEEM-001")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DATABASE_UNCONFIGURED"


def test_validation_error_uses_standard_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/plants?page=0")
    assert response.status_code == 422
    body = response.json()
    assert body["success"] is False
    assert body["error"]["code"] == "VALIDATION_ERROR"
