"""Meilisearch → BGE-M3 cascade (SPEC-place-search v1.13), config frozen on dev v5."""

import json
from collections.abc import Iterator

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
    assert len(suggest("hotel", NEAR, 8, use_photon=False)) == 5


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
