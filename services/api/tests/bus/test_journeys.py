"""The door-to-door answer: what each number is, and when there is none to give."""

from datetime import datetime, timedelta
from itertools import pairwise
from typing import Any

import pytest
from fastapi.testclient import TestClient

from hakuba_api.bus import journeys as bus_journeys
from hakuba_api.common import Coord, km
from hakuba_api.main import app
from hakuba_api.routing.client import NoRouteError
from hakuba_api.routing.models import MatrixCell, Mode
from hakuba_api.routing.router import get_valhalla
from hakuba_api.routing.walk_cost import load_footpaths

HAPPO, GORYU = "36.7015,137.8456", "36.6646,137.8330"
GONDOLA, SANOSAKA = "36.70179,137.83683", "36.6282,137.84181"  # two changes, one on foot
CORTINA, JIGATAKE = "36.77721,137.88832", "36.55807,137.80286"  # no direct bus
JR_HAKUBA = "36.6956821,137.8632682"
MORNING = "2026-12-28T09:00:00+09:00"


class StraightLines:
    """Walks as the crow flies, so no route tiles are needed."""

    def matrix(
        self, mode: Mode, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]:
        far = [(i, round(km(origin, c) * 1000)) for i, c in targets]
        return [MatrixCell(id=i, duration_s=m, distance_m=m) for i, m in far]


class NoWalks:
    def matrix(self, *_: object) -> list[MatrixCell]:
        raise NoRouteError


@pytest.fixture
def api() -> Any:
    app.dependency_overrides[get_valhalla] = StraightLines
    yield TestClient(app)
    app.dependency_overrides.clear()


def ask(api: TestClient, start: str, end: str, at: str = MORNING, **more: str) -> Any:
    response = api.get("/api/bus/journeys", params={"from": start, "to": end, "at": at, **more})
    assert response.status_code == 200, response.text
    return response.json()


def test_every_number_says_what_it_is_and_where_it_comes_from(api: TestClient) -> None:
    body = ask(api, GONDOLA, SANOSAKA)

    assert body["journeys"]
    walks = [body["walk"]]
    for journey in body["journeys"]:
        assert journey["leaves"]["kind"] == journey["arrives"]["kind"] == "walk-estimate"
        walks += [journey["walkToPlace"], *(r["walk"] for r in journey["rides"])]
        for ride in journey["rides"]:
            for time in (ride["departs"], ride["arrives"]):
                assert time["kind"] == "scheduled"
                assert time["source"] in ("timetable", "road-estimate")
    for walk in walks:
        assert walk["kind"] == "walk-estimate"
        assert walk["source"] in ("slope", "flat", "same-place")
        assert walk["fastS"] <= walk["slowS"]


def test_a_slow_walker_catches_every_bus(api: TestClient) -> None:
    changes = 0
    for start, end in ((GONDOLA, SANOSAKA), (GORYU, SANOSAKA), (HAPPO, GORYU)):
        for journey in ask(api, start, end)["journeys"]:
            here = datetime.fromisoformat(MORNING)
            for ride in journey["rides"]:
                departs = datetime.fromisoformat(ride["departs"]["at"])
                assert here + timedelta(seconds=ride["walk"]["slowS"]) <= departs
                here = datetime.fromisoformat(ride["arrives"]["at"])
            end_walk = journey["walkToPlace"]
            earliest, latest = (here + timedelta(seconds=end_walk[k]) for k in ("fastS", "slowS"))
            assert datetime.fromisoformat(journey["arrives"]["earliest"]) == earliest
            assert datetime.fromisoformat(journey["arrives"]["latest"]) == latest
            changes = max(changes, journey["changes"])
    assert changes >= 1  # or this proves nothing about changing


def test_a_walk_between_buses_is_the_stored_one_with_its_slope(api: TestClient) -> None:
    paths = load_footpaths().paths
    between: list[tuple[str, str, Any]] = []
    for journey in ask(api, GONDOLA, SANOSAKA)["journeys"]:
        rides: list[Any] = journey["rides"]
        between += [
            (last["alight"]["id"], ride["board"]["id"], ride["walk"])
            for last, ride in pairwise(rides)
        ]

    on_foot = [(a, b, walk) for a, b, walk in between if a != b]
    assert on_foot
    for a, b, walk in on_foot:
        assert (walk["source"], walk["slowS"]) == ("slope", paths[a][b].slow_s)
    assert all(walk["source"] == "same-place" for a, b, walk in between if a == b)


def test_the_searched_hotel_is_its_own_stop(api: TestClient) -> None:
    far = "36.72,137.90"  # its own coordinates are off, the name still finds the stop
    rides = [j["rides"][0] for j in ask(api, far, GORYU, name="Hakuba Tokyu Hotel")["journeys"]]
    assert any(r["walk"]["source"] == "same-place" for r in rides)


def test_after_the_last_bus_only_the_walk_is_left(api: TestClient) -> None:
    body = ask(api, HAPPO, GORYU, "2026-12-28T23:30:00+09:00")
    assert (body["status"], body["code"], body["journeys"]) == ("ok", "SERVICE_ENDED", [])
    assert body["walk"]["slowS"] > 0


def test_a_day_without_service_names_the_nearest_one(api: TestClient) -> None:
    body = ask(api, HAPPO, GORYU, "2026-11-01T09:00:00+09:00")
    assert (body["status"], body["code"]) == ("no_service", "NO_DATA")
    assert body["nearestServiceDate"] == "2026-12-12"
    assert body["journeys"] == []


def test_a_trip_leaves_as_late_as_it_can_for_the_same_arrival(api: TestClient) -> None:
    # the 08:10 from Cortina catches the same 11:20 at Happo, two hours later
    journeys = ask(api, CORTINA, JIGATAKE, "2026-12-29T08:00:00+09:00")["journeys"]
    trip = next(j for j in journeys if [r["routeId"] for r in j["rides"]] == ["v2", "v1"])
    times = [(r["departs"]["at"][11:16], r["arrives"]["at"][11:16]) for r in trip["rides"]]
    assert [(r["adultJpy"], r["freeWithPass"]) for r in trip["rides"]] == [(1000, True)] * 2
    assert times == [("10:10", "10:50"), ("11:20", "12:28")]


def test_a_ride_names_its_direction(api: TestClient) -> None:
    # V2 goes south two ways, and a trip's number repeats between directions
    def directions(at: str) -> list[list[tuple[str, str]]]:
        found = ask(api, CORTINA, JIGATAKE, at)["journeys"]
        return [[(r["routeId"], r["directionId"]) for r in j["rides"]] for j in found]

    assert directions("2026-12-29T09:40:00+09:00") == [[("v2", "south"), ("v1", "south")]]

    early = ask(api, JR_HAKUBA, GORYU, "2026-12-29T07:00:00+09:00")["journeys"]
    first = {(j["rides"][0]["routeId"], j["rides"][0]["directionId"]) for j in early}
    assert ("v2", "south-via-jr") in first


def test_leaving_late_never_arrives_later_or_changes_more(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def best(start: str, end: str, at: str) -> list[tuple[str, int]]:
        found = ask(api, start, end, at)["journeys"]
        return sorted((j["rides"][-1]["arrives"]["at"], j["changes"]) for j in found)

    trips = [
        (start, end, f"2026-12-29T{hour:02}:00:00+09:00")
        for start, end in ((CORTINA, JIGATAKE), (GONDOLA, SANOSAKA), (GORYU, CORTINA))
        for hour in (7, 10, 13)
    ]
    late = [best(*trip) for trip in trips]
    monkeypatch.setattr(bus_journeys, "_leaving_late", lambda found, _: found)  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]
    first_bus = [best(*trip) for trip in trips]
    assert any(first_bus)
    assert [set(a) for a in late] == [set(a) for a in first_bus]


def test_free_only_leaves_out_the_paid_line(api: TestClient) -> None:
    def lines(**more: str) -> set[str]:
        found = ask(api, GONDOLA, CORTINA, **more)["journeys"]
        return {r["lineId"] for j in found for r in j["rides"]}

    assert "line-v" in lines()
    assert "line-v" not in lines(freeOnly="true")


def test_an_address_walk_says_the_time_the_route_shows(api: TestClient) -> None:
    journey = ask(api, HAPPO, GORYU)["journeys"][0]
    walk = journey["rides"][0]["walk"]
    assert walk["durationS"] == walk["distanceM"]  # as StraightLines answers


def test_no_walking_network_is_an_error_and_not_an_empty_answer() -> None:
    app.dependency_overrides[get_valhalla] = NoWalks
    try:
        response = TestClient(app).get("/api/bus/journeys", params={"from": HAPPO, "to": GORYU})
        assert response.status_code == 404
    finally:
        app.dependency_overrides.clear()
