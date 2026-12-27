"""RAPTOR against two oracles: every possible journey, enumerated, and the direct-bus engine that
serves /api/bus/* today, which knows no changes."""

import random
from datetime import date, datetime, timedelta
from itertools import product
from typing import Any

import pytest

from hakuba_api.bus import query
from hakuba_api.bus.models import (
    BusStop,
    Timetable,
    load_timetables,
    stop_alias_map,
    stops_by_id,
)
from hakuba_api.bus.query import bus_options_to_place, runs_of
from hakuba_api.bus.raptor import (
    CHANGE_S,
    Footpaths,
    Journey,
    Network,
    journeys,
    reach_of,
    times_of,
)
from hakuba_api.common import JST
from hakuba_api.routing.walk_cost import load_footpaths, slow_seconds

DAY = date(2026, 12, 28)
Point = tuple[int, int, int]  # arrival, rides, walking


def at(hour: int, minute: int = 0) -> datetime:
    return datetime(DAY.year, DAY.month, DAY.day, hour, minute, tzinfo=JST)


def stop(stop_id: str, resort: str | None = None) -> BusStop:
    name = {"en": stop_id, "ja": None}
    return BusStop.model_validate(
        {
            "id": stop_id,
            "name": name,
            "coord": None,
            "servesResortId": resort,
            "aliases": [stop_id],
            "coordSource": "test",
        }
    )


def table(route: str, stops: list[str], trips: list[list[str | None]], **more: Any) -> Timetable:
    direction = {
        "id": "out",
        "stops": stops,
        "trips": [{"n": n, "times": t} for n, t in enumerate(trips, 1)],
        **more,
    }
    return Timetable.model_validate(
        {
            "lineId": "line-v",
            "routeId": route,
            "season": "2026-27",
            "kind": "day",
            "name": {"en": route, "ja": route},
            "validFrom": "2026-12-12",
            "validTo": "2027-03-31",
            "serviceDays": "daily",
            "fare": {"adultJpy": 0, "childJpy": 0, "hvPassFree": True},
            "source": {"file": "x.png"},
            "reviewed": True,
            "directions": [direction],
        }
    )


def network(*tables: Timetable, names: str = "ABCDEF") -> Network:
    return Network(list(tables), {n: stop(n) for n in names}, {n: n for n in names})


def points(found: list[Journey]) -> set[Point]:
    midnight = at(0)
    return {(int((j.arrives_at - midnight).total_seconds()), len(j.rides), j.walk_s) for j in found}


def frontier(all_points: set[Point]) -> set[Point]:
    return {
        p
        for p in all_points
        if not any(q != p and all(a <= b for a, b in zip(q, p, strict=True)) for q in all_points)
    }


def every_journey(
    tables: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
    walks_from: dict[str, int],
    walks_to: dict[str, int],
    start: datetime,
    footpaths: Footpaths,
    max_rides: int,
) -> set[Point]:
    """The oracle: follow every trip from every stop, with no pruning but exact repeats."""
    boards: dict[str, list[tuple[int, list[tuple[str, int]]]]] = {}
    for run in runs_of(tables, alias):
        times = times_of(run.trip, run.offsets)
        reach = reach_of(run.table, run.direction, run.ids, stops)
        for i, departs in enumerate(times):
            ahead = [
                (run.ids[j], arrives)
                for j, arrives in enumerate(times)
                if arrives is not None and reach[i] >> j & 1
            ]
            if departs is not None and ahead:
                boards.setdefault(run.ids[i], []).append((departs, ahead))
    first = int((start - start.replace(hour=0, minute=0)).total_seconds())
    states = {(s, first + walk, walk) for s, walk in walks_from.items()}
    out: set[Point] = set()
    for rides in range(1, max_rides + 1):
        slack = CHANGE_S if rides > 1 else 0
        off = {
            (to, arrives, walked)
            for s, ready, walked in states
            for departs, ahead in boards.get(s, [])
            if departs >= ready + slack
            for to, arrives in ahead
        }
        out |= {(t + walks_to[s], rides, w + walks_to[s]) for s, t, w in off if s in walks_to}
        states = off | {
            (to, t + walk, w + walk) for s, t, w in off for to, walk in footpaths.get(s, {}).items()
        }
    return frontier(out)


def test_a_change_is_found_and_told_ride_by_ride() -> None:
    net = network(
        table("one", ["A", "B"], [["09:00", "09:20"]]),
        table("two", ["C", "D"], [["09:25", "09:40"], ["10:00", "10:15"]]),
    )
    (got,) = journeys(net, {"A": 120}, {"D": 60}, at(8, 50), {"B": {"C": 180}})
    # 09:20 + 3 min walk + 3 min to change misses the 09:25
    assert [(r.route_id, r.trip, r.walk_s) for r in got.rides] == [("one", 1, 120), ("two", 2, 180)]
    assert (got.leaves_at, got.arrives_at) == (at(8, 58), at(10, 16))
    assert (got.changes, got.many_changes, got.walk_s, got.walk_to_place_s) == (1, False, 360, 60)


def test_faster_fewer_changes_and_less_walking_stand_side_by_side() -> None:
    net = network(
        table("slow", ["A", "D"], [["09:00", "10:30"]]),
        table("one", ["A", "B"], [["09:00", "09:20"]]),
        table("two", ["B", "D"], [["09:30", "09:50"]]),
        table("far", ["E", "D"], [["09:05", "09:15"]]),
    )
    got = journeys(net, {"A": 0, "E": 900}, {"D": 0}, at(8, 45), {})
    assert [(j.arrives_at, j.changes, j.walk_s) for j in got] == [
        (at(9, 15), 0, 900),
        (at(9, 50), 1, 0),
        (at(10, 30), 0, 0),
    ]


def test_three_changes_are_kept_and_flagged_and_four_are_not_looked_for() -> None:
    hops = [
        table(f"r{n}", [a, b], [[f"{9 + n:02}:00", f"{9 + n:02}:30"]])
        for n, (a, b) in enumerate(zip("ABCDE", "BCDEF", strict=True))
    ]
    (got,) = journeys(network(*hops), {"A": 0}, {"E": 0}, at(8), {})
    assert (got.changes, got.many_changes) == (3, True)
    assert journeys(network(*hops), {"A": 0}, {"F": 0}, at(8), {}) == []


def test_two_walks_are_never_joined_between_buses() -> None:
    net = network(
        table("one", ["A", "B"], [["09:00", "09:20"]]),
        table("two", ["D", "E"], [["11:00", "11:10"]]),
    )
    assert journeys(net, {"A": 0}, {"E": 0}, at(8), {"B": {"C": 60}, "C": {"D": 60}}) == []


def test_an_arrival_on_foot_does_not_hide_a_later_bus_that_may_walk_on() -> None:
    net = network(
        table("one", ["A", "B", "C"], [["09:00", "09:10", "09:30"]]),
        table("two", ["D", "E"], [["10:00", "10:10"]]),
    )
    # C is reached first on foot from B, but only who got off the bus there may walk to D
    paths = {"B": {"C": 60}, "C": {"D": 60}}
    (got,) = journeys(net, {"A": 0}, {"E": 0}, at(8), paths)
    assert got.rides[0].alight_stop_id == "C"


def test_a_bus_that_overtakes_is_not_missed() -> None:
    net = network(table("one", ["A", "B"], [["09:00", "10:00"], ["09:10", "09:30"]]))
    (got,) = journeys(net, {"A": 0}, {"B": 0}, at(8, 50), {})
    assert got.arrives_at == at(9, 30)


def test_where_one_may_get_on_and_off_is_kept() -> None:
    times: list[list[str | None]] = [["09:00", "09:10", "09:20", "09:30"]]
    stops = ["A", "B", "C", "D"]

    def reaches(origin: str, to: str, **rules: Any) -> bool:
        return bool(
            journeys(network(table("r", stops, times, **rules)), {origin: 0}, {to: 0}, at(8), {})
        )

    assert reaches("A", "C")
    assert not reaches("A", "C", board_only=[2])
    assert not reaches("B", "C", alight_only=[1])
    pair = [{"stop": 1, "onlyWith": 3}]
    assert not reaches("B", "C", restricted=pair)
    assert reaches("B", "D", restricted=pair)
    # the earlier boarding may not hide the one that is allowed further
    net = network(table("r", stops, times, restricted=[{"stop": 3, "onlyWith": 1}]))
    (got,) = journeys(net, {"A": 0, "B": 300}, {"D": 0}, at(8), {})
    assert got.rides[0].board_stop_id == "B"


@pytest.mark.parametrize("seed", range(150))
def test_the_frontier_is_the_one_from_trying_everything(seed: int) -> None:
    rng = random.Random(seed)
    names = "ABCDEFGH"
    tables: list[Timetable] = []
    for n in range(rng.randint(3, 7)):
        order = rng.sample(names, rng.randint(2, 5))
        if rng.random() < 0.3:
            order.append(order[0])  # a loop
        trips: list[list[str | None]] = []
        for _ in range(rng.randint(1, 4)):
            t, row = rng.randint(8 * 60, 11 * 60), list[str | None]()
            for _ in order:
                row.append(None if rng.random() < 0.1 else f"{t // 60:02}:{t % 60:02}")
                t += rng.randint(1, 25)
            trips.append(row)
        rules: dict[str, Any] = {}
        if rng.random() < 0.3:
            rules["restricted"] = [{"stop": 0, "onlyWith": len(order) - 1}]
        if rng.random() < 0.2:
            rules["board_only"] = [len(order) // 2]
        made = table(f"r{n}", order, trips, **rules)
        if rng.random() < 0.4:
            made.line_id = "line-free"
        tables.append(made)
    stops = {s: stop(s, "x" if rng.random() < 0.4 else None) for s in names}
    alias = {s: s for s in names}
    paths = {
        s: {t: rng.randint(1, 15) * 60 for t in names if t != s and rng.random() < 0.3}
        for s in names
    }
    walks_from = {s: rng.randint(0, 12) * 60 for s in rng.sample(names, 2)}
    walks_to = {s: rng.randint(0, 12) * 60 for s in rng.sample(names, 2)}
    for start in (at(8), at(9, 7)):
        got = journeys(Network(tables, stops, alias), walks_from, walks_to, start, paths)
        want = every_journey(tables, stops, alias, walks_from, walks_to, start, paths, 4)
        assert points(got) == want


RUNNING = [
    t
    for t in load_timetables()
    if t.kind == "day" and t.reviewed and t.valid_from <= DAY <= t.valid_to
]
STOPS, ALIAS = stops_by_id(), stop_alias_map()
RESORTS = sorted({s.serves_resort_id for s in STOPS.values() if s.serves_resort_id})


def of_resort(resort: str) -> dict[str, int]:
    return {s.id: 0 for s in STOPS.values() if s.serves_resort_id == resort}


@pytest.fixture(scope="module")
def valley() -> Network:
    return Network(RUNNING, STOPS, ALIAS)


@pytest.mark.parametrize("start", [at(7), at(12, 20), at(16)])
def test_direct_rides_arrive_when_the_serving_engine_says(
    valley: Network, start: datetime, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(query, "MAX_OPTIONS_TO_PLACE", 10_000)  # its short list hides some
    compared = 0
    for a, b in product(RESORTS, RESORTS):
        if a == b:
            continue
        direct = bus_options_to_place(
            of_resort(a), of_resort(b), start, RUNNING, STOPS, ALIAS
        ).options
        want = min((o.door_arrives_at for o in direct if o.door_arrives_at), default=None)
        got = journeys(valley, of_resort(a), of_resort(b), start, {}, max_rides=1)
        assert (got[0].arrives_at if got else None) == want, (a, b)
        compared += want is not None
    assert compared > 20


def test_one_change_on_the_real_timetables_misses_nothing(valley: Network) -> None:
    changed = 0
    for a, b in product(RESORTS[:5], RESORTS[5:]):
        walks = (of_resort(a), of_resort(b))
        got = journeys(valley, *walks, at(9), {}, max_rides=2)
        assert points(got) == every_journey(RUNNING, STOPS, ALIAS, *walks, at(9), {}, 2), (a, b)
        changed += any(j.changes for j in got)
    assert changed > 5


def test_walks_between_stops_open_more_changes_and_miss_nothing(valley: Network) -> None:
    paths = slow_seconds(load_footpaths())
    walked = 0
    for a, b in product(RESORTS[:3], RESORTS[6:]):
        walks = (of_resort(a), of_resort(b))
        got = journeys(valley, *walks, at(9), paths, max_rides=2)
        assert points(got) == every_journey(RUNNING, STOPS, ALIAS, *walks, at(9), paths, 2), (a, b)
        walked += any(j.rides[-1].walk_s for j in got)
    assert walked


def test_no_journey_leaves_before_the_start_or_misses_its_change(valley: Network) -> None:
    for a, b in product(RESORTS[:4], RESORTS[4:]):
        for j in journeys(valley, of_resort(a), of_resort(b), at(10), {}):
            assert j.leaves_at >= at(10)
            for one, two in zip(j.rides, j.rides[1:], strict=False):
                assert two.departs_at - one.arrives_at >= timedelta(seconds=CHANGE_S + two.walk_s)
