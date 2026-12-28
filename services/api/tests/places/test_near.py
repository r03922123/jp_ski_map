"""Nearest means on foot (SPEC-place-search v1.18)."""

import logging

import pytest
from fake_walks import Walks

from hakuba_api.common import Coord
from hakuba_api.places import cascade
from hakuba_api.places import suggest as suggest_mod
from hakuba_api.places.index import Entry, Kind
from hakuba_api.places.near import SHORTLIST, distances
from hakuba_api.places.suggest import suggest
from hakuba_api.routing.client import NoRouteError, RoutingUnavailableError

HERE = Coord(lat=36.70, lng=137.86)


def entry(id: str, north_m: int, name: str = "Hotel Snow", kind: Kind = "lodging") -> Entry:
    coord = Coord(lat=HERE.lat + north_m / 111_195, lng=HERE.lng)
    return Entry(id, kind, name, None, [], coord, "Hotel")


ACROSS_THE_RIVER = entry("river", 200, "Hotel Alpha")
DOWN_THE_ROAD = entry("road", 400, "Hotel Beta")
NO_WAY = entry("island", 100, "Hotel Gamma")
PLACES = [ACROSS_THE_RIVER, DOWN_THE_ROAD, NO_WAY]


@pytest.fixture
def valley(walks: Walks) -> Walks:
    walks.metres = {"river": 2400, "road": 450, "island": None}
    return walks


def test_a_chip_lists_the_shortest_walk_first_and_says_how_far(valley: Walks) -> None:
    page = suggest("", HERE, 8, entries=PLACES, category="stays", routing=valley)
    assert [(s.id, s.distance_m, s.distance_kind) for s in page] == [
        ("road", 450, "walk"),
        ("river", 2400, "walk"),
        ("island", 100, "straight-line"),  # not reachable on foot: last, and labelled
    ]


def test_equal_names_go_by_the_walk_and_a_better_name_stays_first(valley: Walks) -> None:
    alike = [
        entry("river", 200, "Snow Inn"),
        entry("road", 400, "Snow Bar"),
        entry("far", 3000, "Snow"),
    ]
    page = suggest("snow", HERE, 8, entries=alike, use_photon=False, routing=valley)
    assert [s.id for s in page] == ["far", "road", "river"]
    # and the walk decides who makes a short page
    page = suggest("snow", HERE, 2, entries=alike, use_photon=False, routing=valley)
    assert [s.id for s in page] == ["far", "road"]


@pytest.mark.parametrize("error", [RoutingUnavailableError("busy"), NoRouteError("no")])
def test_without_routing_the_straight_line_is_used_named_and_logged(
    valley: Walks, error: Exception, caplog: pytest.LogCaptureFixture
) -> None:
    valley.error = error
    with caplog.at_level(logging.ERROR):
        page = suggest("", HERE, 8, entries=PLACES, category="stays", routing=valley)
    assert [s.id for s in page] == ["island", "river", "road"]
    assert {s.distance_kind for s in page} == {"straight-line"}
    assert "fell back to straight lines" in caplog.text


def test_only_the_shortlist_is_measured_and_only_inside_the_valley(walks: Walks) -> None:
    many = [(f"p{i}", Coord(lat=36.70 + i / 10_000, lng=137.86)) for i in range(SHORTLIST + 50)]
    found = distances(HERE, many, walks)
    assert walks.asked == [SHORTLIST]
    assert set(found.walk) == {f"p{i}" for i in range(SHORTLIST)}
    tokyo = distances(Coord(lat=35.68, lng=139.76), many, walks)
    assert walks.asked == [SHORTLIST] and tokyo.walk == {}


def test_the_live_search_orders_equal_scores_by_the_walk_and_nothing_else(
    valley: Walks, monkeypatch: pytest.MonkeyPatch
) -> None:
    best = entry("best", 5000, "Snow Peak")
    monkeypatch.setattr(suggest_mod, "load_index", lambda: [best, *PLACES])
    scores = [("best", 0.99), ("river", 0.8), ("road", 0.8), ("island", 0.5)]
    monkeypatch.setattr(cascade, "meili_hits", lambda *_: scores)  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]
    suggest_mod.clear_cache()
    try:
        page = suggest("snow peak", HERE, 5, use_photon=False, routing=valley)
        assert [s.id for s in page] == ["best", "road", "river", "island"]
        # without routing: Meilisearch's own order would be a coin toss, the straight line isn't
        assert [s.id for s in suggest("snow peak", HERE, 5, use_photon=False)][0] == "best"
    finally:
        suggest_mod.clear_cache()
    assert cascade.cascade_page("snow peak", 3) == ["best", "river", "road"]  # the frozen config
