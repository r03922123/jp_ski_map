"""A source that failed never reads as "nothing found" (SPEC-agent-tools, "Errors")."""

from collections.abc import Iterator

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.main import app
from hakuba_api.places import address, photon
from hakuba_api.places.address import GSI_URL
from hakuba_api.places.photon import PHOTON_REVERSE_URL, PHOTON_URL

SHORT_LINK = "https://maps.app.goo.gl/AbCdEf123"


@pytest.fixture(autouse=True)
def sources_down() -> Iterator[respx.Route]:
    photon.clear_cache()
    address.clear_cache()
    with respx.mock(assert_all_called=False) as mock:
        for url in (PHOTON_URL, PHOTON_REVERSE_URL, GSI_URL):
            mock.get(url).mock(side_effect=httpx.ReadTimeout("slow"))
        yield mock.head(SHORT_LINK).mock(side_effect=httpx.ConnectError("down"))


@pytest.mark.parametrize(
    ("path", "params"),
    [
        pytest.param("suggest", {"q": "coffee near Happo"}, id="category"),
        pytest.param("search", {"q": "Hotel Hakuba"}, id="photon search"),
        pytest.param(
            "suggest",
            {"q": "Zyxgrok Diner"},
            id="name only Photon could know",
        ),
        pytest.param(
            "suggest",
            {"q": "白馬村北城99999"},
            id="address",
        ),
        pytest.param(
            "suggest",
            {"q": SHORT_LINK},
            id="Google Maps short link",
        ),
        pytest.param(
            "resolve",
            {"id": "osm:node/1", "at": "36.7016,137.8467"},
            id="place id",
        ),
    ],
)
def test_an_outage_is_an_error(path: str, params: dict[str, str]) -> None:
    response = TestClient(app).get(f"/api/places/{path}", params=params)
    assert response.status_code == 502, response.text
    assert response.json()["code"] == "UPSTREAM_UNAVAILABLE"
    assert response.headers["cache-control"] == "no-store"
    assert SHORT_LINK not in response.text


@pytest.mark.parametrize("status", [429, 503])
def test_short_link_outage_is_not_a_missing_link(status: int, sources_down: respx.Route) -> None:
    sources_down.mock(side_effect=[httpx.Response(status), httpx.Response(404)])
    client = TestClient(app)
    failed = client.get("/api/places/search", params={"q": SHORT_LINK})
    assert failed.status_code == 502
    assert failed.json()["source"] == "gmaps-link"
    assert client.get("/api/places/search", params={"q": SHORT_LINK}).json() == []
