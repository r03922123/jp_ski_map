"""One trip from door to door, by bus with changes and on foot (SPEC-routing, "Journeys").

Every time and every walk says what kind of number it is and where it comes from. Nothing is
rounded, widened or put into words here: that belongs to whoever shows it.
"""

from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from hakuba_api.bus import raptor
from hakuba_api.bus.models import (
    BusStop,
    Timetable,
    load_stops,
    load_timetables,
    stop_alias_map,
    stops_by_id,
)
from hakuba_api.bus.query import ServiceStatus, TimeSource, midnight_of, service_on
from hakuba_api.bus.router import FALLBACK_STOPS, MAX_WALK_S, stops_named, when
from hakuba_api.bus.service_map import ServiceException, load_exceptions
from hakuba_api.common import ApiModel, Coord, PlausibleDateTime, parse_lat_lng
from hakuba_api.contract import ErrorCode, Served
from hakuba_api.routing.client import ValhallaClient
from hakuba_api.routing.models import MatrixCell
from hakuba_api.routing.router import get_valhalla
from hakuba_api.routing.walk_cost import load_footpaths, load_pace, slow_seconds

router = APIRouter(prefix="/api/bus")

DOOR = "door"  # the destination's id among the stops, in one matrix call


class Scheduled(Served):
    """A bus's time. `road-estimate`: the timetable prints none there, so it is the last printed
    one plus the road time."""

    kind: Literal["scheduled"] = "scheduled"
    at: datetime
    source: Literal["timetable", "road-estimate"]


class Walk(Served):
    """A walk is a range, and the slow end is what the plan uses."""

    kind: Literal["walk-estimate"] = "walk-estimate"
    fast_s: int
    slow_s: int
    # what the route on the map says of this walk, and every other walk in the app; None between
    # buses, where only the range is known
    duration_s: int | None
    distance_m: int | None  # None: the stop is the place itself
    # `slope`: heights along the way. `flat`: only its length, so a climb takes longer
    source: Literal["slope", "flat", "same-place"]


class WalkEnd(Served):
    """A moment that hangs on a walk: a bus's time and a walk before or after it."""

    kind: Literal["walk-estimate"] = "walk-estimate"
    earliest: datetime
    latest: datetime


class JourneyStop(ApiModel):
    id: str
    name: str
    coord: Coord | None


class JourneyRide(ApiModel):
    line_id: str
    route_id: str
    route_name: str
    adult_jpy: int
    free_with_pass: bool
    direction_id: str  # as in /lines/{route_id}; a shape id of /map ends with it
    trip: int  # its number in that direction; another direction may repeat it
    walk: Walk  # to the boarding stop, from the start or the last bus
    board: JourneyStop
    alight: JourneyStop
    departs: Scheduled
    arrives: Scheduled
    source_url: str | None  # the official timetable


class DoorJourney(ApiModel):
    leaves: WalkEnd  # `earliest` catches the first bus at a slow walk, `latest` at a fast one
    rides: list[JourneyRide]
    walk_to_place: Walk
    arrives: WalkEnd
    changes: int
    many_changes: bool


class JourneyResult(ApiModel):
    status: ServiceStatus
    code: ErrorCode | None = None  # NO_DATA or SERVICE_ENDED (SPEC-api-contract)
    message: str | None = None
    next_service_date: date | None
    nearest_service_date: date | None = None
    walk: Walk | None  # all the way, without a bus
    journeys: list[DoorJourney]  # soonest first; none beats another on every count


Walks = dict[str, Walk]
_HERE = Walk(fast_s=0, slow_s=0, duration_s=0, distance_m=None, source="same-place")


def _flat(cell: MatrixCell) -> Walk:
    fast, slow = load_pace().at(0)
    km = (cell.distance_m or 0) / 1000
    return Walk(
        fast_s=round(fast * km),
        slow_s=round(slow * km),
        duration_s=cell.duration_s,
        distance_m=cell.distance_m,
        source="flat",
    )


def _to_stops(cells: list[MatrixCell], name: str | None, stops: list[BusStop]) -> Walks:
    """The stops within 20 minutes at a slow walk, else the three nearest."""
    walks = {c.id: _flat(c) for c in cells if c.distance_m is not None}
    order = sorted(walks, key=lambda i: walks[i].slow_s)
    near = [i for i in order if walks[i].slow_s <= MAX_WALK_S] or order[:FALLBACK_STOPS]
    return {i: walks[i] for i in near} | {i: _HERE for i in stops_named(name or "", stops)}


def _between(ride: raptor.Ride, last: raptor.Ride | None, walks_from: Walks) -> Walk:
    if last is None:
        return walks_from[ride.board_stop_id]
    if last.alight_stop_id == ride.board_stop_id:
        return _HERE
    path = load_footpaths().paths[last.alight_stop_id][ride.board_stop_id]
    return Walk(
        fast_s=path.fast_s,
        slow_s=path.slow_s,
        duration_s=None,
        distance_m=path.distance_m,
        source="slope",
    )


def _scheduled(at: datetime, source: TimeSource) -> Scheduled:
    return Scheduled(at=at, source="timetable" if source == "published" else "road-estimate")


def _ride(ride: raptor.Ride, walk: Walk) -> JourneyRide:
    return JourneyRide(
        line_id=ride.line_id,
        route_id=ride.route_id,
        route_name=ride.route_name,
        direction_id=ride.direction_id,
        trip=ride.trip,
        walk=walk,
        board=JourneyStop(
            id=ride.board_stop_id, name=ride.board_stop_name, coord=ride.board_stop_coord
        ),
        alight=JourneyStop(
            id=ride.alight_stop_id, name=ride.alight_stop_name, coord=ride.alight_stop_coord
        ),
        departs=_scheduled(ride.departs_at, ride.departure_time_source),
        arrives=_scheduled(ride.arrives_at, ride.arrival_time_source),
        source_url=ride.source_url,
        adult_jpy=ride.adult_jpy,
        free_with_pass=ride.free_with_pass,
    )


def _door(journey: raptor.Journey, walks_from: Walks, walks_to: Walks) -> DoorJourney:
    rides = [
        _ride(ride, _between(ride, last, walks_from))
        for last, ride in zip([None, *journey.rides], journey.rides, strict=False)
    ]
    first, last = rides[0], rides[-1]
    end = walks_to[last.alight.id]

    def after(at: datetime, seconds: int) -> datetime:
        return at + timedelta(seconds=seconds)

    return DoorJourney(
        leaves=WalkEnd(
            earliest=after(first.departs.at, -first.walk.slow_s),
            latest=after(first.departs.at, -first.walk.fast_s),
        ),
        rides=rides,
        walk_to_place=end,
        arrives=WalkEnd(
            earliest=after(last.arrives.at, end.fast_s), latest=after(last.arrives.at, end.slow_s)
        ),
        changes=journey.changes,
        many_changes=journey.many_changes,
    )


def _leaving_late(
    found: list[raptor.Journey], from_time: Callable[[datetime], list[raptor.Journey]]
) -> list[raptor.Journey]:
    """Each journey by its last buses that still arrive then. The search takes the first bus out,
    which can mean hours at a stop when the next line runs three times a day."""

    def as_good(new: raptor.Journey, old: raptor.Journey) -> bool:
        return (
            new.arrives_at <= old.arrives_at
            and new.changes <= old.changes
            and new.walk_s <= old.walk_s
        )

    late = list(found)
    waiting = set(range(len(found)))
    while waiting:
        start = min(late[i].leaves_at for i in waiting) + timedelta(seconds=1)
        again = from_time(start)
        for i in list(waiting):
            if late[i].leaves_at >= start:
                continue
            better = [j for j in again if as_good(j, late[i])]
            if better:
                late[i] = max(better, key=lambda j: j.leaves_at)
            else:
                waiting.remove(i)
    return [j for i, j in enumerate(late) if j not in late[:i]]


def door_to_door(
    walks_from: Walks,
    walks_to: Walks,
    walk: Walk | None,
    at: datetime,
    timetables: list[Timetable],
    exceptions: list[ServiceException],
    free_only: bool = False,
) -> JourneyResult:
    day = service_on(
        at.date(), timetables, exceptions, newer_source_pending=False, free_only=free_only
    )
    network = raptor.Network(day.tables, stops_by_id(), stop_alias_map())
    slow_from = {i: w.slow_s for i, w in walks_from.items()}
    slow_to = {i: w.slow_s for i, w in walks_to.items()}
    between = slow_seconds(load_footpaths())

    def from_time(start: datetime) -> list[raptor.Journey]:
        return raptor.journeys(network, slow_from, slow_to, start, between)

    journeys = [_door(j, walks_from, walks_to) for j in _leaving_late(from_time(at), from_time)]
    code, message = day.code, day.message
    if day.tables and not journeys and from_time(midnight_of(at.date(), at)):
        code = ErrorCode.SERVICE_ENDED
        message = f"the last bus on {at.date()} has gone"
    return JourneyResult(
        status=day.status,
        code=code,
        message=message,
        next_service_date=day.next_date,
        nearest_service_date=day.nearest_date,
        walk=walk,
        journeys=journeys,
    )


@router.get("/journeys", response_model=JourneyResult, response_model_by_alias=True)
def get_journeys(
    origin: Annotated[str, Query(alias="from")],
    to: str,
    valhalla: Annotated[ValhallaClient, Depends(get_valhalla)],
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    exceptions: Annotated[list[ServiceException], Depends(load_exceptions)],
    at: PlausibleDateTime | None = None,
    name: str | None = None,
    to_name: Annotated[str | None, Query(alias="toName")] = None,
    free_only: Annotated[bool, Query(alias="freeOnly")] = False,
) -> JourneyResult:
    start, end = parse_lat_lng(origin, "from"), parse_lat_lng(to, "to")
    stops = load_stops()
    located = [(s.id, s.coord) for s in stops if s.coord]
    *there, door = valhalla.matrix("walk", start, [*located, (DOOR, end)])
    back = valhalla.matrix("walk", end, located)
    return door_to_door(
        _to_stops(there, name, stops),
        _to_stops(back, to_name, stops),
        None if door.distance_m is None else _flat(door),
        when(at),
        timetables,
        exceptions,
        free_only=free_only,
    )
