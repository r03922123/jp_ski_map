"""A source that failed never reads as "nothing found" (SPEC-agent-tools, "Errors").

Each case below still answers an outage with an empty or "unknown" result. The fix is in the
places and ranking code; `strict` makes the fixing PR drop the marker, so no gap closes unseen.
"""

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
def sources_down() -> Iterator[None]:
    photon.clear_cache()
    address.clear_cache()
    with respx.mock(assert_all_called=False) as mock:
        for url in (PHOTON_URL, PHOTON_REVERSE_URL, GSI_URL):
            mock.get(url).mock(side_effect=httpx.ReadTimeout("slow"))
        mock.head(SHORT_LINK).mock(side_effect=httpx.ConnectError("down"))
        yield


@pytest.mark.parametrize(
    ("path", "params"),
    [
        pytest.param("suggest", {"q": "coffee near Happo"}, id="category"),
        pytest.param("search", {"q": "Hotel Hakuba"}, id="photon search"),
        pytest.param(
            "suggest",
            {"q": "Zyxgrok Diner"},
            id="name only Photon could know",
            marks=pytest.mark.xfail(strict=True, reason="suggest._photon_extra returns []"),
        ),
        pytest.param(
            "suggest",
            {"q": "白馬村北城99999"},
            id="address",
            marks=pytest.mark.xfail(strict=True, reason="suggest._address_suggestions returns []"),
        ),
        pytest.param(
            "suggest",
            {"q": SHORT_LINK},
            id="Google Maps short link",
            marks=pytest.mark.xfail(strict=True, reason="query.resolve_short_link returns None"),
        ),
        pytest.param(
            "resolve",
            {"id": "osm:node/1", "at": "36.7016,137.8467"},
            id="place id",
            marks=pytest.mark.xfail(strict=True, reason="suggest.resolve_place returns None"),
        ),
    ],
)
def test_an_outage_is_an_error(path: str, params: dict[str, str]) -> None:
    response = TestClient(app).get(f"/api/places/{path}", params=params)
    assert response.status_code >= 500, response.text
