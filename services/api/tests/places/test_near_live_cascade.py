"""`near` on the path production runs: HTTP route → suggest → Meilisearch → BGE-M3 (the MCP tool
search_place passes it through). Owned with the MCP contract (SPEC-agent-tools)."""

from collections.abc import Iterator
from dataclasses import replace

import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.common import Coord
from hakuba_api.main import app
from hakuba_api.places import cascade
from hakuba_api.places import suggest as suggest_mod
from hakuba_api.places.index import Entry

MEILI, SEM = "http://127.0.0.1:7799", "http://127.0.0.1:9999"
VILLAGE, TSUGAIKE = "36.6980,137.8600", "36.7580,137.8700"


def hotel(i: int, name: str, name_ja: str, at: str) -> Entry:
    lat, lng = map(float, at.split(","))
    return Entry(f"lodging:{i}", "lodging", name, name_ja, [], Coord(lat=lat, lng=lng), "Hotel")


BREEZE = hotel(0, "Hotel Soyokaze", "ホテルそよ風", "36.6800,137.8600")
VILLAGE_HOTEL = hotel(1, "Hotel Hakuba", "ホテル白馬", "36.6985,137.8600")
SOUTH = hotel(2, "Alpine Lodge", "アルパインロッジ", "36.6981,137.8601")
NORTH = replace(
    SOUTH, id="lodging:3", name="Alpine Lodge North", coord=Coord(lat=36.758, lng=137.87)
)


@pytest.fixture
def live(monkeypatch: pytest.MonkeyPatch) -> Iterator[respx.MockRouter]:
    """Both engines on, as in production; only their answers are canned."""
    monkeypatch.setenv("HAKUBA_MEILI_URL", MEILI)
    monkeypatch.setenv("HAKUBA_SEMANTIC_URL", SEM)
    everything = [BREEZE, VILLAGE_HOTEL, SOUTH, NORTH]
    monkeypatch.setattr(suggest_mod, "load_index", lambda: everything)
    suggest_mod.clear_cache()
    with respx.mock(assert_all_called=False) as m:
        m.get(f"{SEM}/search").respond(json=[])
        m.get(host="photon.komoot.io").respond(json={"features": []})
        yield m
    suggest_mod.clear_cache()


def meili(mock: respx.MockRouter, *hits: tuple[Entry, float]) -> respx.Route:
    body = {"hits": [{"id": e.id, "_rankingScore": score} for e, score in hits]}
    return mock.post(f"{MEILI}/indexes/{cascade.INDEX_UID}/search").respond(json=body)


def ids(q: str, near: str) -> list[str]:
    r = TestClient(app).get("/api/places/suggest", params={"q": q, "near": near, "limit": 5})
    assert r.status_code == 200
    return [p["id"] for p in r.json()]


@pytest.mark.xfail(
    strict=True, reason="the cascade ignores `near` until PR 286 orders equal matches by the walk"
)
def test_near_orders_equally_good_matches_in_the_cascade(live: respx.MockRouter) -> None:
    asked = meili(live, (SOUTH, 0.97), (NORTH, 0.97), (BREEZE, 0.40))
    assert ids("alpine lodge", TSUGAIKE)[:2] == [NORTH.id, SOUTH.id]
    assert ids("alpine lodge", VILLAGE)[:2] == [SOUTH.id, NORTH.id]
    assert asked.called  # the live path answered, not the local ranker


def test_a_better_match_stays_ahead_of_a_nearer_one(live: respx.MockRouter) -> None:
    meili(live, (SOUTH, 0.99), (NORTH, 0.60))
    assert ids("alpine lodge", TSUGAIKE)[0] == SOUTH.id


def test_a_japanese_hotel_query_gives_the_hotel_not_the_breeze_lookalike(
    live: respx.MockRouter,
) -> None:
    """Production, 2026-12-26: "ホテル" in the village gave ホテルそよ風 (Hotel Breeze), 1.9 km off,
    because Meilisearch scores it best and never hears where the user looks."""
    meili(live, (BREEZE, 0.99), (VILLAGE_HOTEL, 0.98))
    assert ids("ホテル", VILLAGE)[0] == VILLAGE_HOTEL.id
