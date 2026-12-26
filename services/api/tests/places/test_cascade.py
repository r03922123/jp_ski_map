"""Meilisearch → BGE-M3 cascade (SPEC-place-search v1.13), config frozen on dev v5."""

import json
from collections.abc import Iterator
from dataclasses import replace

import httpx
import pytest
import respx

from hakuba_api.common.geo import Coord
from hakuba_api.places import cascade, photon
from hakuba_api.places import suggest as suggest_mod
from hakuba_api.places.cascade import cascade_page, documents
from hakuba_api.places.index import Entry
from hakuba_api.places.suggest import suggest

MEILI = "http://127.0.0.1:7799"
SEM = "http://127.0.0.1:9999"
NEAR = Coord(lat=36.70, lng=137.86)


def _entry(i: int, name: str) -> Entry:
    return Entry(
        id=f"lodging:{i}",
        kind="lodging",
        name=name,
        name_ja=None,
        aliases=[],
        coord=Coord(lat=36.70, lng=137.86),
        detail="Hotel",
    )


ENTRIES = [_entry(i, n) for i, n in enumerate(["Alpha Lodge", "Beta Inn", "Gamma Hotel"])]


@pytest.fixture
def mock(monkeypatch: pytest.MonkeyPatch) -> Iterator[respx.MockRouter]:
    monkeypatch.setenv("HAKUBA_MEILI_URL", MEILI)
    monkeypatch.setenv("HAKUBA_SEMANTIC_URL", SEM)
    monkeypatch.setattr(suggest_mod, "load_index", lambda: ENTRIES)
    suggest_mod.clear_cache()
    with respx.mock(assert_all_called=False) as m:
        yield m


def _meili(mock: respx.MockRouter, hits: list[tuple[str, float]]) -> respx.Route:
    body = {"hits": [{"id": i, "_rankingScore": s} for i, s in hits]}
    return mock.post(f"{MEILI}/indexes/{cascade.INDEX_UID}/search").respond(json=body)


def _bge(mock: respx.MockRouter, hits: list[tuple[str, float]]) -> respx.Route:
    return mock.get(f"{SEM}/search").respond(json=[{"id": i, "score": s} for i, s in hits])


def test_confident_meilisearch_answers_alone(mock: respx.MockRouter) -> None:
    _meili(mock, [("lodging:0", 0.99), ("lodging:1", 0.30)])
    bge = _bge(mock, [("lodging:2", 0.90)])
    assert cascade_page("alpha", 5) == ["lodging:0"]  # 0.30 is under the 0.35 cutoff
    assert not bge.calls


def test_unsure_meilisearch_adds_bge_after_its_own_hits(mock: respx.MockRouter) -> None:
    _meili(mock, [("lodging:0", 0.60)])
    _bge(mock, [("lodging:2", 0.80), ("lodging:0", 0.70)])
    assert cascade_page("alfa", 5) == ["lodging:0", "lodging:2"]


def test_bge_abstains_when_its_top_two_are_close(mock: respx.MockRouter) -> None:
    _meili(mock, [])
    _bge(mock, [("lodging:2", 0.80), ("lodging:1", 0.78)])
    assert cascade_page("somewhere", 5) == []


def test_bge_abstains_under_its_cutoff(mock: respx.MockRouter) -> None:
    _meili(mock, [])
    _bge(mock, [("lodging:2", 0.49)])
    assert cascade_page("somewhere", 5) == []


def test_off_without_meilisearch_url(
    mock: respx.MockRouter, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("HAKUBA_MEILI_URL")
    assert cascade_page("alpha", 5) is None
    assert not mock.calls


def test_meilisearch_down_falls_back_to_the_lexical_path(mock: respx.MockRouter) -> None:
    mock.post(f"{MEILI}/indexes/{cascade.INDEX_UID}/search").mock(
        side_effect=httpx.ConnectError("down")
    )
    _bge(mock, [])
    page = suggest("Gamma Hotel", NEAR, 5, use_photon=False)
    assert [s.id for s in page][:1] == ["lodging:2"]  # the lexical matcher found it


def test_suggest_returns_the_cascade_page_with_full_entries(mock: respx.MockRouter) -> None:
    _meili(mock, [("lodging:1", 0.97), ("lodging:9", 0.96)])  # unknown id is dropped
    page = suggest("beta", NEAR, 5, use_photon=False)
    assert [(s.id, s.name, s.source) for s in page] == [("lodging:1", "Beta Inn", "index")]


def test_query_is_normalized_like_the_documents(mock: respx.MockRouter) -> None:
    route = _meili(mock, [])
    _bge(mock, [])
    cascade_page("ホテル", 5)
    sent = json.loads(route.calls.last.request.content)
    assert sent["q"] == "ほてる"  # normalize(): katakana → hiragana, as in documents()
    assert sent["matchingStrategy"] == "last"
    assert sent["showRankingScore"] is True


def test_documents_carry_the_id_and_normalized_names() -> None:
    e = Entry(
        id="stop:x",
        kind="stop",
        name="Happo Bus Terminal",
        name_ja="八方バスターミナル",
        aliases=["Happo BT"],
        coord=NEAR,
        detail="Bus stop",
        readings=("happo basu taaminaru",),
    )
    (doc,) = documents([e])
    assert doc["pk"] == 0 and doc["id"] == "stop:x"
    assert doc["name"] == "happo bus terminal"
    assert doc["name_ja"] == "八方ばすたーみなる"
    assert doc["aliases"] == ["happo bt"]


def test_page_stops_at_five_like_the_scored_config(
    mock: respx.MockRouter, monkeypatch: pytest.MonkeyPatch
) -> None:
    many = [_entry(i, f"Hotel {i}") for i in range(8)]
    monkeypatch.setattr(suggest_mod, "load_index", lambda: many)
    _meili(mock, [(e.id, 0.99) for e in many])
    assert len(suggest("hotel 1", NEAR, 8, use_photon=False)) == 5


@pytest.mark.parametrize("query", ["ホテル", "hotel", "Hotels "])
def test_only_a_type_of_lodging_goes_by_distance(
    mock: respx.MockRouter, monkeypatch: pytest.MonkeyPatch, query: str
) -> None:
    """Production, 2026-12-26: "ホテル" from the village gave ホテルそよ風 first, 1.9 km away, and
    not Hotel Hakuba. Meilisearch never hears where the user looks."""

    def hotel(i: int, name: str, ja: str, lat: float) -> Entry:
        return replace(_entry(i, name), name_ja=ja, coord=Coord(lat=lat, lng=137.86))

    entries = [
        hotel(0, "Hotel Soyokaze", "ホテルそよ風", 36.68),
        hotel(1, "Hotel Hakuba", "ホテル白馬", 36.699),
        hotel(2, "Hotel La Blanche", "ホテル・ラ・ブランシュ", 36.75),
    ]
    monkeypatch.setattr(suggest_mod, "load_index", lambda: entries)
    _meili(mock, [("lodging:0", 0.99), ("lodging:2", 0.98)])
    _bge(mock, [])
    ids = [s.id for s in suggest(query, NEAR, 5, use_photon=False)]
    assert ids == ["lodging:1", "lodging:0", "lodging:2"]
    # from Tsugaike the other end of the valley comes first
    ids = [s.id for s in suggest(query, Coord(lat=36.76, lng=137.86), 5, use_photon=False)]
    assert ids == ["lodging:2", "lodging:1", "lodging:0"]


@pytest.mark.parametrize("query", ["ホテル", "hotel"])
def test_a_hotel_comes_before_the_bus_stop_named_after_it(
    monkeypatch: pytest.MonkeyPatch, query: str
) -> None:
    """Production, 2026-12-26: "ホテル" gave the "Hotel Hakuba" bus stop before any hotel."""
    door = Coord(lat=36.6971, lng=137.8539)
    hotel = replace(_entry(0, "Hotel Hakuba"), name_ja="ホテル白馬", coord=door)
    farther = replace(_entry(1, "Hotel Ogiya"), name_ja="ホテル扇屋")
    farther = replace(farther, coord=Coord(lat=36.72, lng=137.86))
    stop = replace(hotel, id="stop-hotel-hakuba", kind="stop", detail="Bus stop")
    monkeypatch.setattr(suggest_mod, "load_index", lambda: [stop, hotel, farther])
    ids = [s.id for s in suggest(query, door, 5, use_photon=False)]
    assert ids == ["lodging:0", "lodging:1", "stop-hotel-hakuba"]
    # asked for by its name, the stop is still beside the hotel
    named = [s.id for s in suggest("Hotel Hakuba", door, 5, [stop, hotel, farther], False)]
    assert "stop-hotel-hakuba" in named[:2]


def test_photon_still_fills_a_short_cascade_page(mock: respx.MockRouter) -> None:
    _meili(mock, [])
    _bge(mock, [])
    called = mock.get(photon.PHOTON_URL).respond(json={"features": []})
    suggest("Lawson Hakuba", NEAR, 5)
    assert called.call_count == 1


def test_an_address_skips_meilisearch(mock: respx.MockRouter) -> None:
    route = _meili(mock, [("lodging:0", 0.99)])
    suggest("長野県北安曇郡白馬村北城3020", NEAR, 5, use_photon=False)
    assert not route.calls
