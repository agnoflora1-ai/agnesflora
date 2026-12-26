from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import httpx

from app.core.config import Settings, get_settings

ORGAN_MAP_PLANTNET = {
    "leaf": "leaf",
    "flower": "flower",
    "fruit": "fruit",
    "bark": "bark",
    "whole_plant": "auto",
    "auto": "auto",
}


@dataclass
class RawCandidate:
    scientific_name: str
    common_name: str | None = None
    family: str | None = None
    raw_score: float | None = None
    explanation: str | None = None


class IdentificationProvider(Protocol):
    name: str

    @property
    def is_configured(self) -> bool: ...

    async def identify(
        self, image_bytes: bytes, mime_type: str, organ: str
    ) -> list[RawCandidate]: ...


class UnconfiguredProvider:
    name = "none"

    @property
    def is_configured(self) -> bool:
        return False

    async def identify(
        self, _image_bytes: bytes, _mime_type: str, _organ: str
    ) -> list[RawCandidate]:
        return []


class PlantNetProvider:
    """Optional external Pl@ntNet API integration (only active if PLANTNET_API_KEY is set)."""

    name = "plantnet"

    def __init__(self, api_key: str, timeout_seconds: float) -> None:
        self._api_key = api_key
        self._timeout = timeout_seconds

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key and not self._api_key.startswith("YOUR_"))

    async def identify(
        self, image_bytes: bytes, mime_type: str, organ: str
    ) -> list[RawCandidate]:
        mapped_organ = ORGAN_MAP_PLANTNET.get(organ, "auto")
        url = "https://my-api.plantnet.org/v2/identify/all"
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            resp = await client.post(
                url,
                params={"api-key": self._api_key, "nb-results": 5},
                files=[("images", ("plant.jpg", image_bytes, mime_type))],
                data={"organs": mapped_organ},
            )
            resp.raise_for_status()
            payload = resp.json()

        out: list[RawCandidate] = []
        for item in payload.get("results") or []:
            sp = item.get("species") or {}
            sci = str(
                sp.get("scientificNameWithoutAuthor") or sp.get("scientificName") or ""
            ).strip()
            if not sci:
                continue
            commons = sp.get("commonNames") or []
            fam = (sp.get("family") or {}).get("scientificNameWithoutAuthor")
            score_raw = item.get("score")
            score = float(score_raw) if isinstance(score_raw, int | float) else None
            out.append(
                RawCandidate(
                    scientific_name=sci,
                    common_name=str(commons[0]) if commons else None,
                    family=str(fam) if fam else None,
                    raw_score=round(score, 4) if score is not None else None,
                    explanation=f"Visual match via Pl@ntNet ({mapped_organ} context).",
                )
            )
        return out[:5]


class CustomHTTPProvider:
    """Optional self-hosted open-source model server (e.g., ONNX/PyTorch FastAPI microservice)."""

    name = "http_custom"

    def __init__(self, endpoint_url: str, token: str | None, timeout_seconds: float) -> None:
        self._url = endpoint_url.rstrip("/")
        self._token = token
        self._timeout = timeout_seconds

    @property
    def is_configured(self) -> bool:
        return bool(self._url and self._url.startswith(("http://", "https://")))

    async def identify(
        self, image_bytes: bytes, mime_type: str, organ: str
    ) -> list[RawCandidate]:
        headers: dict[str, str] = {}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            resp = await client.post(
                self._url,
                headers=headers,
                files={"image": ("plant.jpg", image_bytes, mime_type)},
                data={"organ": organ},
            )
            resp.raise_for_status()
            payload = resp.json()

        out: list[RawCandidate] = []
        for item in payload.get("candidates") or []:
            sci = str(item.get("scientific_name") or "").strip()
            if not sci:
                continue
            raw_s = item.get("score")
            score = float(raw_s) if isinstance(raw_s, int | float) else None
            out.append(
                RawCandidate(
                    scientific_name=sci,
                    common_name=item.get("common_name"),
                    family=item.get("family"),
                    raw_score=round(score, 4) if score is not None else None,
                    explanation=item.get("explanation") or "Model similarity output.",
                )
            )
        return out[:5]


def get_identification_provider(settings: Settings | None = None) -> IdentificationProvider:
    cfg = settings or get_settings()
    if cfg.botanical_ai_provider == "plantnet" and cfg.plantnet_api_key:
        provider = PlantNetProvider(cfg.plantnet_api_key, cfg.botanical_ai_timeout_seconds)
        if provider.is_configured:
            return provider
    if cfg.botanical_ai_provider == "http_custom" and cfg.botanical_ai_custom_url:
        custom = CustomHTTPProvider(
            cfg.botanical_ai_custom_url,
            cfg.botanical_ai_custom_token,
            cfg.botanical_ai_timeout_seconds,
        )
        if custom.is_configured:
            return custom
    return UnconfiguredProvider()
