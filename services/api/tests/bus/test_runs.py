"""Where the timetable puts each bus (SPEC-bus-schedules)."""

from datetime import date
from itertools import pairwise
from math import hypot

import pytest
from fastapi.testclient import TestClient

from hakuba_api.bus import shapes
from hakuba_api.bus.models import load_timetables, stop_alias_map, stops_by_id
from hakuba_api.bus.runs import BusRuns, RunStop, bus_runs, drivable, places_along
from hakuba_api.bus.service_map import load_exceptions
from hakuba_api.main import app

PEAK = date(2027, 1, 15)
OUT_AND_BACK = [(0.0, 0.0), (100.0, 0.0), (200.0, 0.0), (100.0, 0.0), (0.0, 0.0)]


@pytest.fixture(scope="module")
def peak() -> BusRuns:
    return bus_runs(PEAK, load_timetables(), load_exceptions(), stops_by_id(), stop_alias_map())


def test_a_loop_passes_a_stop_twice_and_ends_where_it_began() -> None:
    stops = [(0.0, 5.0), (100.0, 5.0), (200.0, 5.0), (100.0, 5.0), (0.0, 5.0)]
    assert places_along(OUT_AND_BACK, stops) == [0, 0.25, 0.5, 0.75, 1]


def test_a_stop_far_from_the_road_is_no_place_on_it() -> None:
    assert places_along(OUT_AND_BACK, [(0.0, 0.0), (200.0, 900.0)]) is None


def test_no_stops_or_no_road_is_no_place() -> None:
    assert places_along(OUT_AND_BACK, []) is None
    assert places_along([(0.0, 0.0)], [(0.0, 0.0)]) is None


def test_a_run_is_cut_where_no_bus_could_drive_the_road_in_time() -> None:
    def stop(minute: int, along: float) -> RunStop:
        return RunStop(stop_id="x", at_s=minute * 60, along=along, printed=True)

    # 10 km of road: 2 km in 5 minutes, 6 km in 1 (it left a stop out), 2 km in 5
    run = [stop(0, 0), stop(5, 0.2), stop(6, 0.8), stop(11, 1)]
    assert drivable(run, 10_000) == [run[:2], run[2:]]
    # its last stop alone is no part: it would never move
    assert drivable(run[:3], 10_000) == [run[:2]]


def test_every_run_goes_forward_along_a_road_on_the_map(peak: BusRuns) -> None:
    drawn = {f["properties"]["shapeId"] for f in (shapes.load("2026-27") or {})["features"]}
    assert len(peak.runs) > 100
    for run in peak.runs:
        assert run.shape_id in drawn
        for a, b in pairwise(run.stops):
            assert a.at_s <= b.at_s, run
            assert a.along <= b.along, run
        assert run.stops[-1].along > run.stops[0].along, run


def test_no_run_is_faster_than_a_bus(peak: BusRuns) -> None:
    """A stop put on the wrong pass of a road would show as a jump."""
    metres = {
        f["properties"]["shapeId"]: sum(
            hypot((b[0] - a[0]) * 89_250, (b[1] - a[1]) * 110_950)
            for a, b in pairwise(f["geometry"]["coordinates"])
        )
        for f in (shapes.load("2026-27") or {})["features"]
    }
    for run in peak.runs:
        for a, b in pairwise(run.stops):
            # printed times are whole minutes, so two stops can share one
            hours = (b.at_s - a.at_s + 60) / 3600
            km = (b.along - a.along) * metres[run.shape_id] / 1000
            assert km / hours < 81, (run.route_id, run.shape_id, a, b)


def test_a_v2_run_has_the_printed_times(peak: BusRuns) -> None:
    v2 = [r for r in peak.runs if r.route_id == "v2"]
    assert len(v2) > 50
    assert all(s.printed for r in v2 for s in r.stops)


def test_a_run_names_the_stop_its_first_time_is_for() -> None:
    """Minami-Otari has no coordinates: 20:46 is Cortina's time, 16 minutes after it left there."""
    day = date(2026, 12, 29)
    runs = bus_runs(day, load_timetables(), load_exceptions(), stops_by_id(), stop_alias_map()).runs
    at = (20 * 60 + 46) * 60
    (run,) = [r for r in runs if r.route_id == "konayuki" and r.stops[0].at_s == at]
    assert "Cortina" in run.start


def test_no_buses_out_of_season() -> None:
    summer = bus_runs(
        date(2026, 8, 1), load_timetables(), load_exceptions(), stops_by_id(), stop_alias_map()
    )
    assert summer.runs == []


def test_the_endpoint_answers_for_the_day_asked_for() -> None:
    got = TestClient(app).get("/api/bus/runs", params={"at": "2027-01-15T12:00:00+09:00"})
    assert got.status_code == 200
    body = got.json()
    assert body["day"] == "2027-01-15"
    assert {"routeId", "shapeId", "toward", "stops"} <= body["runs"][0].keys()
