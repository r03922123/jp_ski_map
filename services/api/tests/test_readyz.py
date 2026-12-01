from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.common.geo import Coord
from hakuba_api.main import app
from hakuba_api.routing.client import RoutingUnavailableError
from hakuba_api.routing.models import MatrixCell
from hakuba_api.routing.router import get_valhalla


class _HealthyValhalla:
    def matrix(
        self, mode: str, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]:
        return [MatrixCell(id=t[0], duration_s=60, distance_m=100) for t in targets]


class _BrokenValhalla:
    def matrix(
        self, mode: str, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]:
        raise RoutingUnavailableError("down")


@pytest.fixture
def client() -> TestClient:
    app.dependency_overrides.clear()
    return TestClient(app)


def test_readyz_returns_200_when_index_and_valhalla_ok(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("HAKUBA_SEMANTIC_URL", raising=False)
    app.dependency_overrides[get_valhalla] = lambda: _HealthyValhalla()
    try:
        r = client.get("/api/readyz")
    finally:
        app.dependency_overrides.clear()

    assert r.status_code == 200
    body: dict[str, Any] = r.json()
    assert body["status"] == "ok"
    assert body["indexEntries"] > 0
    assert body["valhalla"] == "ok"
    assert body["semantic"] == "off"


def test_readyz_returns_503_when_valhalla_down(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("HAKUBA_SEMANTIC_URL", raising=False)
    app.dependency_overrides[get_valhalla] = lambda: _BrokenValhalla()
    try:
        r = client.get("/api/readyz")
    finally:
        app.dependency_overrides.clear()

    assert r.status_code == 503
    body: dict[str, Any] = r.json()
    assert body["status"] == "degraded"
    assert body["valhalla"] == "unavailable"


def test_readyz_stays_200_when_optional_semantic_is_down(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HAKUBA_SEMANTIC_URL", "http://127.0.0.1:9999")
    app.dependency_overrides[get_valhalla] = lambda: _HealthyValhalla()
    try:
        with respx.mock(assert_all_called=False) as m:
            m.get("http://127.0.0.1:9999/health").mock(side_effect=httpx.ConnectError("down"))
            r = client.get("/api/readyz")
    finally:
        app.dependency_overrides.clear()

    assert r.status_code == 200
    assert r.json()["semantic"] == "degraded"
