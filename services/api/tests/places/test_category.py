"""Search relevance (2026-12-22 production checks): resorts first, one row per place, and
category intent ("coffee near Happo") answered with places of that category only."""

from collections.abc import Iterator
from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.common import Coord
from hakuba_api.main import app
from hakuba_api.places import cascade, photon
from hakuba_api.places import suggest as suggest_mod
from hakuba_api.places.index import asks_for_resort, normalize, tokenize
from hakuba_api.places.photon import PHOTON_REVERSE_URL, PHOTON_URL
from hakuba_api.places.query import parse_intent
from hakuba_api.places.suggest import Suggestion, dedupe, suggest

MEILI = "http://127.0.0.1:7799"
NEAR = Coord(lat=36.70, lng=137.86)
HAPPO_ONE = Coord(lat=36.70179, lng=137.83683)  # the index's Happo-One entry
# what production's Meilisearch page held for "Goryu" on 2026-12-22
GORYU_PAGE = [
    "stop-goryu-hon-dorinishi",
    "stop-goryu-no-7-parking",
    "stop-hakuba-goryu-bus-stop",
    "overture:4ec64468-d6e1-497e-a322-6e9b97abc4ca",
    "overture:ad2c350b-dbb4-45ae-966c-32b0b0299399",
]


def _feature(osm_id: int, name: str | None, value: str, lat: float, lng: float) -> dict[str, Any]:
    return {
        "type": "Feature",
        "properties": {
            "osm_type": "N",
            "osm_id": osm_id,
            "osm_key": "amenity",
            "osm_value": value,
            "name": name,
        },
        "geometry": {"type": "Point", "coordinates": [lng, lat]},
    }


CAFES = [_feature(1, "Lion Cafe", "cafe", 36.7016, 137.8467)]
FOOD = [
    _feature(2, "Aduka", "restaurant", 36.7014, 137.8431),
    _feature(1, "Lion Cafe", "cafe", 36.7016, 137.8467),  # also in the café answer
    _feature(3, None, "restaurant", 36.7021, 137.8374),  # unnamed: dropped
    _feature(4, "Far Away Diner", "restaurant", 35.68, 139.76),  # Tokyo: dropped
]


@pytest.fixture
def mock(monkeypatch: pytest.MonkeyPatch) -> Iterator[respx.MockRouter]:
    monkeypatch.delenv("HAKUBA_MEILI_URL", raising=False)
    suggest_mod.clear_cache()
    photon.clear_cache()
    with respx.mock(assert_all_called=False) as m:
        yield m


def _names(page: list[Suggestion]) -> list[str]:
    return [s.name for s in page]


# --- resorts first ------------------------------------------------------------------


def test_goryu_gives_the_resort_first_on_the_meilisearch_path(
    mock: respx.MockRouter, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HAKUBA_MEILI_URL", MEILI)
    hits = [{"id": i, "_rankingScore": 0.99} for i in GORYU_PAGE]
    mock.post(f"{MEILI}/indexes/{cascade.INDEX_UID}/search").respond(json={"hits": hits})

    page = suggest("Goryu", NEAR, 5, use_photon=False)

    assert page[0].id == "goryu" and page[0].kind == "resort"
    assert _names(page).count("Hotel Goryukan") == 1


def test_goryu_gives_the_resort_first_on_the_lexical_path(mock: respx.MockRouter) -> None:
    page = suggest("Goryu", NEAR, 5, use_photon=False)
    assert page[0].id == "goryu"
    assert len({s.id for s in page}) == len(page)


@pytest.mark.parametrize(
    ("query", "resort"),
    [
        ("cortin", "cortina"),
        ("gory", "goryu"),
        ("hakuba gor", "goryu"),
        ("hap", "happo-one"),
        ("tsugaik", "tsugaike"),
        ("sanosak", "sanosaka"),
        ("八方", "happo-one"),
        ("五竜", "goryu"),
        ("岩岳", "iwatake"),
        ("栂池", "tsugaike"),
        ("乗鞍", "norikura"),
        ("コルチ", "cortina"),
        ("白馬47", "hakuba47"),
    ],
)
@pytest.mark.parametrize("meili", [True, False])
def test_a_half_typed_or_japanese_resort_name_gives_the_resort_first(
    mock: respx.MockRouter, monkeypatch: pytest.MonkeyPatch, meili: bool, query: str, resort: str
) -> None:
    if meili:  # its page holds stops and a hotel, as production's did for "gory" (2026-12-29)
        monkeypatch.setenv("HAKUBA_MEILI_URL", MEILI)
        hits = [{"id": i, "_rankingScore": 0.99} for i in GORYU_PAGE]
        mock.post(f"{MEILI}/indexes/{cascade.INDEX_UID}/search").respond(json={"hits": hits})
    assert suggest(query, NEAR, 5, use_photon=False)[0].id == resort


@pytest.mark.parametrize("query", ["ha", "hak", "snow", "八", "八方池山荘", "Lion Cafe"])
def test_other_words_do_not_ask_for_a_resort(query: str) -> None:
    assert not asks_for_resort(tokenize(normalize(query)))


def test_dedupe_keeps_stop_twins_but_not_lodging_twins() -> None:
    def s(i: str, kind: Any, name: str) -> Suggestion:
        return Suggestion(
            id=i, kind=kind, name=name, name_ja=None, coord=NEAR, detail=None, match=None,
            source="index",
        )  # fmt: skip

    page = [
        s("a", "lodging", "Hotel X"),
        s("a", "lodging", "Hotel X"),
        s("b", "lodging", "hotel x"),
        s("c", "stop", "Sakka"),
        s("d", "stop", "Sakka"),
    ]
    assert [x.id for x in dedupe(page)] == ["a", "c", "d"]


# --- category intent ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("query", "category", "anchor"),
    [
        ("coffee near Happo", "food", "happo"),
        ("ramen in echoland", "food", "echoland"),
        ("coffee near Happo Onsen", "food", "happo onsen"),
        ("coffee shop near Happo", "food", "happo"),
        ("coffee near me", "food", None),
        ("best ramen near me", "food", None),
        ("food close to me", "food", None),
        ("hot spring near Happo Onsen", "onsen", "happo onsen"),
        ("hot spring", "onsen", None),
        ("onsen", "onsen", None),
    ],
)
def test_category_words_are_read(query: str, category: str, anchor: str | None) -> None:
    intent = parse_intent(query)
    assert intent is not None and (intent.category, intent.anchor) == (category, anchor)


@pytest.mark.parametrize("query", ["Goryu", "Endless Bar", "Lion Cafe", "Hakuba Onsen Hotel"])
def test_names_with_category_words_stay_name_searches(query: str) -> None:
    assert parse_intent(query) is None


# What Photon's reverse lookup holds around Happo-One: cafés near and far, a restaurant nearer
AROUND_HAPPO = [
    _feature(20, "Uncle Steven's", "restaurant", 36.7025, 137.8395),
    _feature(21, "Penguin Cafe", "cafe", 36.7050, 137.8512),
    _feature(22, "Lion Cafe", "cafe", 36.7016, 137.8467),
    _feature(23, "The Pub", "pub", 36.7030, 137.8420),
]


def _photon(features: list[dict[str, Any]]) -> Any:
    """Photon as it answers: only what carries one of the tags asked for."""

    def answer(request: httpx.Request) -> httpx.Response:
        values = {t.split(":")[1] for t in request.url.params.get_list("osm_tag")}
        found = [f for f in features if f["properties"]["osm_value"] in values]
        return httpx.Response(200, json={"features": found})

    return answer


def test_coffee_near_happo_gives_cafes_alone_nearest_first(mock: respx.MockRouter) -> None:
    reverse = mock.get(PHOTON_REVERSE_URL).mock(side_effect=_photon(AROUND_HAPPO))

    page = suggest("coffee near Happo", NEAR, 8)

    # the restaurant is the nearest of all, and still no answer to "coffee"
    assert _names(page) == ["Lion Cafe", "Penguin Cafe"]
    assert all(s.category == "food" and s.kind == "place" for s in page)
    assert page[0].detail is not None and page[0].detail.startswith("Café · ")
    first = reverse.calls[0].request.url.params  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    # around Happo-One, the place the query names, not the map centre
    assert (float(first["lat"]), float(first["lon"])) == (HAPPO_ONE.lat, HAPPO_ONE.lng)  # pyright: ignore[reportUnknownArgumentType]


@pytest.mark.parametrize(
    ("query", "names"),
    [
        ("food near Happo", ["Uncle Steven's", "The Pub", "Lion Cafe", "Penguin Cafe"]),
        ("restaurant near Happo", ["Uncle Steven's", "The Pub", "Lion Cafe", "Penguin Cafe"]),
        ("bar near Happo", ["The Pub"]),
    ],
)
def test_each_intent_gets_its_own_kinds_by_distance(
    mock: respx.MockRouter, query: str, names: list[str]
) -> None:
    mock.get(PHOTON_REVERSE_URL).mock(side_effect=_photon(AROUND_HAPPO))
    assert _names(suggest(query, NEAR, 8)) == names


def test_no_cafe_close_by_looks_further_for_a_cafe(mock: respx.MockRouter) -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        near = float(request.url.params["radius"]) <= 3
        return (
            httpx.Response(200, json={"features": []}) if near else _photon(AROUND_HAPPO)(request)
        )

    mock.get(PHOTON_REVERSE_URL).mock(side_effect=answer)
    assert _names(suggest("coffee near Cortina", NEAR, 8)) == ["Penguin Cafe", "Lion Cafe"]


# production, 2026-12-26 22:03: Photon took over 1.5 s and the page said "No matches"
@pytest.mark.parametrize("failure", [httpx.ReadTimeout("slow"), httpx.Response(503)])
def test_photon_down_is_an_error_and_never_no_cafes(
    mock: respx.MockRouter, failure: httpx.ReadTimeout | httpx.Response
) -> None:
    if isinstance(failure, httpx.Response):
        mock.get(PHOTON_REVERSE_URL).mock(return_value=failure)
    else:
        mock.get(PHOTON_REVERSE_URL).mock(side_effect=failure)
    r = TestClient(app).get("/api/places/suggest", params={"q": "coffee near Happo"})
    assert r.status_code == 502
    assert r.json() == {
        "error": "upstream_unavailable",
        "code": "UPSTREAM_UNAVAILABLE",
        "message": "The data source is unavailable. Try again shortly.",
        "source": "photon",
    }


def test_a_kind_of_place_waits_for_a_slow_photon(mock: respx.MockRouter) -> None:
    route = mock.get(PHOTON_REVERSE_URL).mock(side_effect=_photon(AROUND_HAPPO))
    suggest("coffee near Happo", NEAR, 5)
    assert route.calls.last.request.extensions["timeout"]["read"] >= 4  # it takes up to 1.5 s


def test_no_cafe_anywhere_near_is_an_empty_page(mock: respx.MockRouter) -> None:
    mock.get(PHOTON_REVERSE_URL).respond(json={"features": []})
    assert suggest("coffee near Happo", NEAR, 5) == []


def test_a_name_match_survives_a_failed_nearby_search(mock: respx.MockRouter) -> None:
    mock.get(PHOTON_URL).respond(json={"features": CAFES})
    mock.get(PHOTON_REVERSE_URL).respond(503)
    assert _names(suggest("lion", NEAR, 5, category="food")) == ["Lion Cafe"]


# --- the category parameter (UI chips) ------------------------------------------------


def test_category_param_filters_the_index(mock: respx.MockRouter) -> None:
    api = TestClient(app)

    stops: Any = api.get("/api/places/suggest", params={"q": "goryu", "category": "stops"}).json()
    resorts: Any = api.get("/api/places/suggest", params={"category": "resorts"}).json()

    assert stops and all(s["kind"] == "stop" and s["category"] == "stops" for s in stops)
    assert resorts and all(s["kind"] == "resort" for s in resorts)
    assert api.get("/api/places/suggest", params={"category": "nope"}).status_code == 422


def test_food_chip_with_a_name_searches_names_then_nearby(mock: respx.MockRouter) -> None:
    named = mock.get(PHOTON_URL).respond(json={"features": CAFES})
    mock.get(PHOTON_REVERSE_URL).respond(json={"features": FOOD})

    page = suggest("lion", NEAR, 5, category="food")

    assert named.call_count == 1
    assert _names(page) == ["Lion Cafe", "Aduka"]


def test_every_index_result_carries_its_category(mock: respx.MockRouter) -> None:
    page = suggest("happo", NEAR, 8, use_photon=False)
    assert all(s.category == {"resort": "resorts", "stop": "stops", "lodging": "stays"}[s.kind]
               for s in page)  # fmt: skip


# --- resolving a route link's place ids -------------------------------------------------


def test_resolve_names_an_index_place(mock: respx.MockRouter) -> None:
    body: Any = TestClient(app).get("/api/places/resolve", params={"id": "goryu"}).json()
    assert (body["name"], body["kind"], body["category"]) == (
        "ABLE Hakuba GORYU",
        "resort",
        "resorts",
    )


def test_resolve_names_an_osm_place_at_the_links_coordinate(mock: respx.MockRouter) -> None:
    reverse = mock.get(PHOTON_REVERSE_URL).respond(json={"features": FOOD})

    body: Any = (
        TestClient(app)
        .get("/api/places/resolve", params={"id": "osm:node/1", "at": "36.7016,137.8467"})
        .json()
    )

    assert (body["name"], body["category"], body["detail"]) == ("Lion Cafe", "food", "Café")
    assert reverse.call_count == 1


def test_unknown_or_unplaced_ids_are_404(mock: respx.MockRouter) -> None:
    mock.get(PHOTON_REVERSE_URL).respond(json={"features": FOOD})
    api = TestClient(app)
    assert api.get("/api/places/resolve", params={"id": "nope"}).status_code == 404
    assert api.get("/api/places/resolve", params={"id": "osm:node/1"}).status_code == 404
    unknown = {"id": "osm:node/999", "at": "36.70,137.84"}
    assert api.get("/api/places/resolve", params=unknown).status_code == 404
