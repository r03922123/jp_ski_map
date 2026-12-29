"""Journeys with changes, by RAPTOR: round k finds what k rides can reach (SPEC-bus-schedules).

Round-based Public Transit Optimized Router, Delling et al. 2012, with bags: every stop keeps each
arrival that no other beats on time and walking at once, so the answer is the whole frontier of
arrival × changes × walking. Pure: the timetables of the day and the footpaths come in, no I/O.

A stop whose time is neither printed nor estimated can't be timed, so no journey uses it. Such
direct buses stay in `query.bus_options`.
"""

from bisect import bisect_left
from collections.abc import Iterable, Mapping
from datetime import datetime, timedelta
from typing import NamedTuple

from hakuba_api.bus.models import BusStop, Direction, Timetable, Trip, seconds_of
from hakuba_api.bus.query import PAID_DAY_LINE, Run, TimeSource, may_pair, runs_of
from hakuba_api.common import ApiModel, Coord

MAX_RIDES = 4  # rounds: the valley has no trip that needs more
MANY_CHANGES = 3  # kept in the answer, but flagged
CHANGE_S = 3 * 60  # between getting off and the next bus, besides any walk

Walks = Mapping[str, int]  # stop id -> seconds on foot
Footpaths = Mapping[str, Walks]  # from stop -> to stop -> seconds


class Ride(ApiModel):
    line_id: str
    route_id: str
    route_name: str
    adult_jpy: int
    free_with_pass: bool
    direction_id: str
    trip: int
    walk_s: int  # to the boarding stop, from the start or the last bus
    board_stop_id: str
    board_stop_name: str
    board_stop_coord: Coord | None
    alight_stop_id: str
    alight_stop_name: str
    alight_stop_coord: Coord | None
    departs_at: datetime
    arrives_at: datetime
    departure_time_source: TimeSource
    arrival_time_source: TimeSource
    source_url: str | None


class Journey(ApiModel):
    leaves_at: datetime  # the latest start that catches the first bus
    arrives_at: datetime  # at the door: the last alighting and the walk from it
    changes: int
    many_changes: bool
    walk_s: int  # all of it
    walk_to_place_s: int  # the part after the last bus
    rides: list[Ride]


class _Hop(NamedTuple):
    """One ride, linked to the one before it."""

    pattern: "_Pattern"
    trip: int
    board: int
    alight: int
    walk_s: int  # to the boarding stop
    before: "_Hop | None"


class _Label(NamedTuple):
    """One way to stand at a stop."""

    at: int  # seconds of the day
    walked: int  # so far
    last_walk: int  # the part since the last bus, or the start
    hop: _Hop | None


class _OnBoard(NamedTuple):
    trip: int
    walked: int
    board: int
    label: _Label


class _Pattern:
    """Trips of one direction with the same timed stops, none overtaking another."""

    def __init__(self, first: Run, times: list[int | None], reach: list[int]) -> None:
        self.ids = first.ids
        self.runs = [first]
        self.times = [times]
        self.reach = reach

    def takes(self, times: list[int | None]) -> bool:
        return all(
            (a is None) == (b is None) and (a is None or b is None or a <= b)
            for a, b in zip(self.times[-1], times, strict=True)
        )

    def earliest(self, position: int, ready: int) -> int | None:
        n = bisect_left(self.times, ready, key=lambda t: t[position] or 0)
        return n if n < len(self.times) else None

    def beats(self, a: _OnBoard, b: _OnBoard, position: int) -> bool:
        """`a` is no later, no more walking, and may get off everywhere ahead that `b` may."""
        missing = (self.reach[b.board] & ~self.reach[a.board]) >> (position + 1)
        return a.trip <= b.trip and a.walked <= b.walked and not missing


def times_of(trip: Trip, offsets: dict[int, int]) -> list[int | None]:
    first = next((t for t in trip.times if t is not None), None)
    out: list[int | None] = []
    for i, printed in enumerate(trip.times):
        if i in trip.skips:
            out.append(None)
        elif printed is not None:
            out.append(seconds_of(printed))
        elif first is not None and i in offsets:
            out.append(seconds_of(first) + offsets[i])
        else:
            out.append(None)
    return out


def reach_of(
    table: Timetable, d: Direction, ids: list[str], stops: Mapping[str, BusStop]
) -> list[int]:
    """For each boarding position, the positions one may get off at, as a bit mask."""
    at_resort = [stops[i].serves_resort_id is not None for i in ids]

    def may(i: int, j: int) -> bool:
        if i in d.alight_only or j in d.board_only or ids[i] == ids[j] or not may_pair(d, i, j):
            return False
        # a free shuttle runs between a resort and the lodgings, not from one lodging to another
        return table.line_id == PAID_DAY_LINE or at_resort[i] or at_resort[j]

    n = len(ids)
    return [sum(1 << j for j in range(i + 1, n) if may(i, j)) for i in range(n)]


class Network:
    """One service day, ready to scan. Build it from the tables the service map says run."""

    def __init__(
        self, tables: list[Timetable], stops: Mapping[str, BusStop], alias: dict[str, str]
    ) -> None:
        self.stops = stops
        self.patterns: list[_Pattern] = []
        self.at_stop: dict[str, list[tuple[int, int]]] = {}  # -> (pattern, position)
        mine: dict[tuple[str, str, str], list[_Pattern]] = {}
        timed = [(run, times_of(run.trip, run.offsets)) for run in runs_of(tables, alias)]
        for run, times in sorted(timed, key=lambda rt: [t or 0 for t in rt[1]]):
            key = (run.table.route_id, str(run.table.valid_from), run.direction.id)
            group = mine.setdefault(key, [])
            pattern = next((p for p in group if p.takes(times)), None)
            if pattern:
                pattern.runs.append(run)
                pattern.times.append(times)
                continue
            reach = reach_of(run.table, run.direction, run.ids, stops)
            group.append(_Pattern(run, times, reach))
        for group in mine.values():
            for p in group:
                for position, stop in enumerate(p.ids):
                    if p.times[0][position] is not None:
                        self.at_stop.setdefault(stop, []).append((len(self.patterns), position))
                self.patterns.append(p)


def _add(bag: list[_Label], new: _Label) -> bool:
    """Keep `new` unless a label is as good on both counts; drop those it beats."""
    if any(b.at <= new.at and b.walked <= new.walked for b in bag):
        return False
    bag[:] = [b for b in bag if not (new.at <= b.at and new.walked <= b.walked)]
    bag.append(new)
    return True


def journeys(
    network: Network,
    walks_from: Walks,
    walks_to: Walks,
    at: datetime,
    footpaths: Footpaths,
    max_rides: int = MAX_RIDES,
) -> list[Journey]:
    """Every journey from `at` that no other beats on arrival, changes and walking together."""
    midnight = at.replace(hour=0, minute=0, second=0, microsecond=0)
    start = int((at - midnight).total_seconds())
    # Two bags a stop, over all rounds so far, so fewer rides win a tie. Only who came by bus may
    # walk on, so an arrival on foot must not push one by bus out of its bag.
    came_by_bus: dict[str, list[_Label]] = {}
    here: dict[str, list[_Label]] = {}
    door: list[_Label] = []
    found: list[_Label] = []
    fresh: dict[str, list[_Label]] = {}  # who the last round added: they may board next
    for stop, walk in walks_from.items():
        label = _Label(start + walk, walk, walk, None)
        here[stop] = [label]
        fresh[stop] = [label]

    for rides in range(1, max_rides + 1):
        slack = CHANGE_S if rides > 1 else 0
        off: dict[str, list[_Label]] = {}  # got off a bus in this round
        for pattern, first in _marked(network, fresh).items():
            _scan(network.patterns[pattern], first, fresh, slack, came_by_bus, door, off)
        fresh = {}
        for stop, labels in off.items():
            for label in labels:
                if label not in came_by_bus[stop]:
                    continue  # beaten later in the same round
                if _add(here.setdefault(stop, []), label):
                    fresh.setdefault(stop, []).append(label)
                if (walk := walks_to.get(stop)) is not None:
                    end = _Label(label.at + walk, label.walked + walk, walk, label.hop)
                    if _add(door, end):
                        found.append(end)
                for to, walk in footpaths.get(stop, {}).items():
                    there = _Label(label.at + walk, label.walked + walk, walk, label.hop)
                    if to != stop and _add(here.setdefault(to, []), there):
                        fresh.setdefault(to, []).append(there)
        if not fresh:
            break

    # `door` drops what a later round beats on time and walking; with fewer changes it stays
    answers = [_journey(network, midnight, label) for label in found if _stands(label, found)]
    return sorted(answers, key=lambda j: (j.arrives_at, j.changes, j.walk_s))


def _rides(hop: _Hop | None) -> int:
    return 0 if hop is None else 1 + _rides(hop.before)


def _stands(label: _Label, found: list[_Label]) -> bool:
    mine = (_rides(label.hop), label.at, label.walked)
    others = ((_rides(x.hop), x.at, x.walked) for x in found if x is not label)
    return not any(o != mine and all(a <= b for a, b in zip(o, mine, strict=True)) for o in others)


def _marked(network: Network, fresh: Iterable[str]) -> dict[int, int]:
    """Each pattern to scan once, from its first stop that the last round reached."""
    first: dict[int, int] = {}
    for stop in fresh:
        for pattern, position in network.at_stop.get(stop, ()):
            first[pattern] = min(position, first.get(pattern, position))
    return dict(sorted(first.items()))


def _scan(
    p: _Pattern,
    first: int,
    fresh: Mapping[str, list[_Label]],
    slack: int,
    came_by_bus: dict[str, list[_Label]],
    door: list[_Label],
    off: dict[str, list[_Label]],
) -> None:
    riding: list[_OnBoard] = []
    for position in range(first, len(p.ids)):
        if p.times[0][position] is None:
            continue
        stop = p.ids[position]
        for r in riding:
            if not p.reach[r.board] >> position & 1:
                continue
            arrives = p.times[r.trip][position] or 0
            if any(d.at <= arrives and d.walked <= r.walked for d in door):
                continue  # already at the door by then
            hop = _Hop(p, r.trip, r.board, position, r.label.last_walk, r.label.hop)
            label = _Label(arrives, r.walked, 0, hop)
            if _add(came_by_bus.setdefault(stop, []), label):
                off.setdefault(stop, []).append(label)
        for label in fresh.get(stop, ()):
            trip = p.earliest(position, label.at + slack)
            if trip is None or not p.reach[position]:
                continue
            new = _OnBoard(trip, label.walked, position, label)
            if any(p.beats(r, new, position) for r in riding):
                continue
            riding = [r for r in riding if not p.beats(new, r, position)]
            riding.append(new)


def _journey(network: Network, midnight: datetime, end: _Label) -> Journey:
    def clock(seconds: int | None) -> datetime:
        return midnight + timedelta(seconds=seconds or 0)

    rides: list[Ride] = []
    hop = end.hop
    while hop is not None:
        run, times = hop.pattern.runs[hop.trip], hop.pattern.times[hop.trip]
        board, alight = (network.stops[run.ids[i]] for i in (hop.board, hop.alight))
        printed: list[TimeSource] = [
            "estimated" if run.trip.times[i] is None else "published"
            for i in (hop.board, hop.alight)
        ]
        rides.append(
            Ride(
                line_id=run.table.line_id,
                route_id=run.table.route_id,
                route_name=run.table.name.en,
                direction_id=run.direction.id,
                trip=run.trip.n,
                walk_s=hop.walk_s,
                board_stop_id=board.id,
                board_stop_name=board.name.en,
                board_stop_coord=board.coord,
                alight_stop_id=alight.id,
                alight_stop_name=alight.name.en,
                alight_stop_coord=alight.coord,
                departs_at=clock(times[hop.board]),
                arrives_at=clock(times[hop.alight]),
                departure_time_source=printed[0],
                arrival_time_source=printed[1],
                source_url=run.table.source.url,
                adult_jpy=run.table.fare.adult_jpy,
                free_with_pass=run.table.fare.hv_pass_free,
            )
        )
        hop = hop.before
    rides.reverse()
    changes = len(rides) - 1
    return Journey(
        leaves_at=rides[0].departs_at - timedelta(seconds=rides[0].walk_s),
        arrives_at=clock(end.at),
        changes=changes,
        many_changes=changes >= MANY_CHANGES,
        walk_s=end.walked,
        walk_to_place_s=end.last_walk,
        rides=rides,
    )
