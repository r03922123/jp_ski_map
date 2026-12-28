"""Every bus run of a day, and how far along its road it is at each stop, so that the 3D
table can show where the timetable puts each shuttle (SPEC-bus-schedules).

The operators publish no positions. A run's place between two stops is worked out by the
reader from these times, and is only as right as the timetable.
"""

from datetime import date
from functools import cache
from itertools import accumulate, pairwise
from math import cos, hypot, radians

from hakuba_api.bus import shapes
from hakuba_api.bus.models import BusStop, Timetable
from hakuba_api.bus.query import Run, runs_of, service_on
from hakuba_api.bus.raptor import times_of
from hakuba_api.bus.service_map import ServiceException
from hakuba_api.common import ApiModel

Point = tuple[float, float]  # metres east and north
OFF_ROAD_M = 400.0  # a stop further than this from its road is not on it
MAX_KMH = 80.0
ROUNDED_S = 60  # printed times are whole minutes: two stops can share one


class RunStop(ApiModel):
    stop_id: str
    at_s: int  # seconds of the day, in Hakuba
    along: float  # 0 at the start of the shape, 1 at its end
    printed: bool  # False: worked out from the road, not in the timetable


class BusRun(ApiModel):
    route_id: str
    line_id: str
    shape_id: str  # a line of /api/bus/map
    toward: str
    toward_ja: str | None
    start: str  # the stop of the first time below: not the line's first, if that isn't located
    start_ja: str | None
    stops: list[RunStop]  # two or more, in time order


class BusRuns(ApiModel):
    day: date
    # by first time; a run is in two parts where its road between two stops isn't known.
    # Empty when no bus runs that day
    runs: list[BusRun]


def _flat(lng: float, lat: float) -> Point:
    return (lng * 111_320 * cos(radians(36.7)), lat * 110_950)


def places_along(road: list[Point], stops: list[Point]) -> list[float] | None:
    """Each stop's place on the road, 0 to 1, never behind the stop before it. A loop passes
    one place twice, so the nearest point alone would do for no stop: the least total distance
    decides. None when a stop is not on this road."""
    cost = [0.0] * len(road)
    came: list[list[int]] = []
    for sx, sy in stops:
        # the best way to have placed the stops so far at or before each road point
        best: list[int] = []
        for i, c in enumerate(cost):
            best.append(i if not best or c < cost[best[-1]] else best[-1])
        came.append(best)
        cost = [cost[b] + hypot(x - sx, y - sy) ** 2 for b, (x, y) in zip(best, road, strict=True)]
    if not stops or len(road) < 2:
        return None
    at = min(range(len(road)), key=cost.__getitem__)
    placed: list[int] = []
    for best in reversed(came):
        placed.append(at)
        at = best[at]
    placed.reverse()
    if any(
        hypot(road[i][0] - x, road[i][1] - y) > OFF_ROAD_M
        for i, (x, y) in zip(placed, stops, strict=True)
    ):
        return None
    done = [0.0, *accumulate(hypot(b[0] - a[0], b[1] - a[1]) for a, b in pairwise(road))]
    return [round(done[i] / done[-1], 4) for i in placed] if done[-1] else None


def _length(road: list[Point]) -> float:
    return sum(hypot(b[0] - a[0], b[1] - a[1]) for a, b in pairwise(road))


def drivable(stops: list[RunStop], metres: float) -> list[list[RunStop]]:
    """The run's parts in which a bus can be on this road at these times. The road goes by every
    stop of the line; a run that leaves one out takes a shorter one, which isn't drawn, and
    would have to race along this one."""
    parts = [stops[:1]]
    for a, b in pairwise(stops):
        km = (b.along - a.along) * metres / 1000
        if km / ((b.at_s - a.at_s + ROUNDED_S) / 3600) <= MAX_KMH:
            parts[-1].append(b)
        else:
            parts.append([b])
    return [p for p in parts if len(p) > 1]


@cache
def _roads(season: str) -> dict[tuple[str, date, str], tuple[str, list[Point]]]:
    """A timetable's direction -> its shape: a route has one for each of its periods."""
    drawn = {
        f["properties"]["shapeId"]: [_flat(*p[:2]) for p in f["geometry"]["coordinates"]]
        for f in (shapes.load(season) or {"features": []})["features"]
    }
    return {
        (t.route_id, t.valid_from, d.id): (sid, drawn[sid])
        for path, t in shapes.season_tables(season)
        for d in t.directions
        if (sid := shapes.shape_id(path.stem, d.id)) in drawn
    }


def _parts(run: Run, stops: dict[str, BusStop]) -> list[BusRun]:
    table, direction, trip, ids, offsets = run
    road = _roads(table.season).get((table.route_id, table.valid_from, direction.id))
    # with no fixed order, the road between two stops isn't known
    if road is None or direction.variable_stop_order:
        return []
    located = [(i, c) for i, s in enumerate(ids) if (c := stops[s].coord) is not None]
    places = places_along(road[1], [_flat(c.lng, c.lat) for _, c in located])
    if places is None:
        return []
    along = {i: place for (i, _), place in zip(located, places, strict=True)}
    timed = [
        RunStop(stop_id=ids[i], at_s=at, along=along[i], printed=trip.times[i] is not None)
        for i, at in enumerate(times_of(trip, offsets))
        if at is not None and i in along
    ]
    if any(b.at_s < a.at_s for a, b in pairwise(timed)):
        return []
    end = stops[ids[-1]].name
    return [
        BusRun(
            route_id=table.route_id,
            line_id=table.line_id,
            shape_id=road[0],
            toward=end.en,
            toward_ja=end.ja,
            start=stops[part[0].stop_id].name.en,
            start_ja=stops[part[0].stop_id].name.ja,
            stops=part,
        )
        for part in drivable(timed, _length(road[1]))
    ]


def bus_runs(
    day: date,
    timetables: list[Timetable],
    exceptions: list[ServiceException],
    stops: dict[str, BusStop],
    alias: dict[str, str],
) -> BusRuns:
    """The day's runs, of the services the trip planner answers with."""
    tables = [
        t
        for kind in ("day", "night")
        for t in service_on(day, timetables, exceptions, False, kind).tables
    ]
    runs = [part for run in runs_of(tables, alias) for part in _parts(run, stops)]
    return BusRuns(day=day, runs=sorted(runs, key=lambda r: (r.stops[0].at_s, r.route_id)))
