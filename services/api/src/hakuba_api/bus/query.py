"""Pure bus queries: no I/O. See SPEC-bus-schedules.md (Query, Untimed routes, v1.2)."""

from collections.abc import Iterable, Iterator, Sequence
from datetime import date, datetime, timedelta
from typing import Any, Literal, NamedTuple

from hakuba_api.bus.models import BusStop, Direction, Timetable, Trip
from hakuba_api.bus.season import Basis
from hakuba_api.bus.service_map import ServiceException, build, service_of
from hakuba_api.common import ApiModel, Coord
from hakuba_api.contract import ErrorCode

MAX_OPTIONS_PER_RESORT = 3
MAX_OPTIONS_TO_PLACE = 5
PAID_DAY_LINE = "line-v"  # named here because `fare` in the data says ¥800 on free lines too

TimeSource = Literal["published", "estimated", "unknown"]
ServiceStatus = Literal["ok", "no_service", "awaiting_review"]


class RideStop(ApiModel):
    stop_id: str
    name: str
    coord: Coord | None
    time: str | None  # "HH:MM" as printed, None when the timetable doesn't publish it


class BusOption(ApiModel):
    resort_id: str | None  # None on a trip to a place (/to-place)
    line_id: str
    route_id: str
    route_name: str
    adult_jpy: int
    free_with_pass: bool
    trip: int
    board_stop_id: str
    board_stop_name: str
    board_stop_coord: Coord | None  # walkable stops are always located; None never served
    alight_stop_id: str
    walk_s: int
    departs_at: datetime  # at the boarding stop, or at first_stop_name when untimed
    arrives_at: datetime | None  # None when the timetable doesn't publish it
    ride_s: int | None
    wait_s: int
    timed: bool  # False: only the route's first departure is published
    first_stop_name: str
    source_file: str
    source_url: str | None  # the official timetable image or PDF
    ride_stops: list[RideStop] = []  # board → … → alight, in trip order
    departure_time_source: TimeSource = "published"
    arrival_time_source: TimeSource = "unknown"
    walk_to_place_s: int | None = None  # from the alighting stop (/to-place only)
    door_arrives_at: datetime | None = None  # alighting time + that walk; None when untimed


class ResortBusOptions(ApiModel):
    resort_id: str
    options: list[BusOption]


class BusResult(ApiModel):
    status: ServiceStatus
    next_service_date: date | None  # after this day; only without service
    resorts: list[ResortBusOptions]
    basis: Basis = "published"  # always, since only a published service day is answered
    based_on_season: str | None = None  # for the source link / tooltip only, never headline text
    newer_source_pending: bool = False  # the operator published a timetable not transcribed yet
    code: ErrorCode | None = None  # NO_DATA or SERVICE_ENDED (SPEC-api-contract)
    message: str | None = None  # the code in words, with its dates
    nearest_service_date: date | None = None  # without service: the closest day either way
    next_first_bus: BusOption | None = None  # after the last bus: the next service day's first


class PlaceBusResult(ApiModel):
    status: ServiceStatus
    next_service_date: date | None
    options: list[BusOption]
    basis: Basis = "published"
    based_on_season: str | None = None
    newer_source_pending: bool = False
    code: ErrorCode | None = None  # NO_DATA or SERVICE_ENDED (SPEC-api-contract)
    message: str | None = None  # the code in words, with its dates
    nearest_service_date: date | None = None  # without service: the closest day either way
    next_first_bus: BusOption | None = None  # after the last bus: the next service day's first


class NightDeparture(ApiModel):
    adult_jpy: int
    free_with_pass: bool
    route_id: str
    board_stop_id: str
    board_stop_name: str
    walk_s: int
    departs_at: datetime
    towards: str


class NightResult(ApiModel):
    basis: Basis
    based_on_season: str | None
    newer_source_pending: bool
    departures: list[NightDeparture]


def _at(day: date, hhmm: str, like: datetime) -> datetime:
    h, m = map(int, hhmm.split(":"))
    return datetime(day.year, day.month, day.day, h, m, tzinfo=like.tzinfo)


def _stop_time(
    trip: Trip, position: int, offsets: dict[int, int], at: datetime
) -> tuple[datetime | None, TimeSource]:
    printed = trip.times[position]
    if printed is not None:
        return _at(at.date(), printed, at), "published"
    offset = offsets.get(position)
    anchor = next((time for time in trip.times if time is not None), None)
    if offset is not None and anchor is not None:
        return _at(at.date(), anchor, at) + timedelta(seconds=offset), "estimated"
    return None, "unknown"


def _ride_stops(
    ids: list[str],
    trip: Trip,
    stops: dict[str, BusStop],
    board: int,
    alight: int,
    blanks_served: bool = True,
) -> list[RideStop]:
    return [
        RideStop(
            stop_id=ids[k],
            name=stops[ids[k]].name.en,
            coord=stops[ids[k]].coord,
            time=trip.times[k],
        )
        for k in range(board, alight + 1)
        if _serves(trip, k, blanks_served)
    ]


def _serves(trip: Trip, position: int, blanks_served: bool) -> bool:
    return position not in trip.skips and (blanks_served or trip.times[position] is not None)


class _Day(NamedTuple):
    """What the service map says of one date, asked before any bus is looked up."""

    tables: list[Timetable]  # empty: no bus runs, and no other day's buses stand in
    status: ServiceStatus
    code: ErrorCode | None
    message: str | None
    next_date: date | None  # the first service day after this one
    nearest_date: date | None  # the closest service day either way; only without service
    meta: dict[str, Any]


def service_on(
    day: date,
    timetables: list[Timetable],
    exceptions: list[ServiceException],
    newer_source_pending: bool,
    kind: Literal["day", "night"] = "day",
    free_only: bool = False,
) -> _Day:
    of_kind = [t for t in timetables if t.kind == kind]
    by_id = {service_of(t).id: t for t in of_kind if t.reviewed}
    known = [e for e in exceptions if e.service_id in by_id]  # the rest are of the other kind
    running = build([service_of(t) for t in by_id.values()], known)
    active = [t for i, t in by_id.items() if i in running.active_on(day)]
    next_date = min((d for d in running.days if d > day), default=None)
    status: ServiceStatus = "ok"
    code = message = nearest = None
    if not active:
        drafts = (t for t in of_kind if not t.reviewed)
        if any(t.valid_from <= day <= t.valid_to for t in drafts):
            status = "awaiting_review"
        else:
            status = "no_service"
        code = ErrorCode.NO_DATA
        # on a tie the later day: nobody can ride a bus that has gone
        nearest = min(running.days, key=lambda d: (abs(d - day), d < day), default=None)
        message = f"no bus service on {day}"
        if nearest:
            message += f"; nearest service day is {nearest}"
    seasons = [t.season for t in active or by_id.values()]
    meta: dict[str, Any] = {
        "based_on_season": max(seasons, default=None),
        # once a day has a published timetable, a newer source doesn't matter for it
        "newer_source_pending": newer_source_pending and not active,
    }
    if free_only:  # here, before any cap on the list, or paid buses can hide a free one
        active = [t for t in active if t.line_id != PAID_DAY_LINE]
    return _Day(active, status, code, message, next_date, nearest, meta)


def midnight_of(day: date, like: datetime) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=like.tzinfo)


def _ended(day: date, first: BusOption | None) -> dict[str, Any]:
    """The day has service from here and its last bus has gone: not the same as no data."""
    message = f"service ended for {day}"
    if first:
        message += f"; next first bus is {first.departs_at:%Y-%m-%d %H:%M}"
    return {"code": ErrorCode.SERVICE_ENDED, "message": message, "next_first_bus": first}


class Run(NamedTuple):
    """One trip of one direction, with its stops as ids and its estimated times."""

    table: Timetable
    direction: Direction
    trip: Trip
    ids: list[str]
    offsets: dict[int, int]


def runs_of(tables: list[Timetable], alias: dict[str, str]) -> Iterator[Run]:
    for t in tables:
        for d in t.directions:
            ids = [alias[s] for s in d.stops]
            estimated = {} if d.variable_stop_order else t.estimated_offsets.get(d.id, {})
            for trip in d.trips:
                yield Run(t, d, trip, ids, estimated.get(trip.n, {}))


def _facts(run: Run, stops: dict[str, BusStop], board: int, alight: int) -> dict[str, Any]:
    """What a BusOption says about the bus itself, whoever rides it."""
    boarding = stops[run.ids[board]]
    return {
        "line_id": run.table.line_id,
        "route_id": run.table.route_id,
        "route_name": run.table.name.en,
        "adult_jpy": run.table.fare.adult_jpy,
        "free_with_pass": run.table.fare.hv_pass_free,
        "trip": run.trip.n,
        "board_stop_id": boarding.id,
        "board_stop_name": boarding.name.en,
        "board_stop_coord": boarding.coord,
        "alight_stop_id": run.ids[alight],
        "source_file": run.table.source.file,
        "source_url": run.table.source.url,
    }


def bus_options(
    walks: dict[str, int],
    at: datetime,
    timetables: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
    newer_source_pending: bool = False,
    free_only: bool = False,
    exceptions: Sequence[ServiceException] = (),
) -> BusResult:
    def on(day: date) -> _Day:
        return service_on(
            day, timetables, list(exceptions), newer_source_pending, free_only=free_only
        )

    today = on(at.date())
    if today.status != "ok":
        return BusResult(
            status=today.status,
            code=today.code,
            message=today.message,
            next_service_date=today.next_date,
            nearest_service_date=today.nearest_date,
            resorts=[],
            **today.meta,
        )
    resorts = _to_resorts(walks, at, today.tables, stops, alias)
    ended: dict[str, Any] = {}
    if not resorts and _to_resorts(walks, midnight_of(at.date(), at), today.tables, stops, alias):
        first = None
        if today.next_date:
            start = midnight_of(today.next_date, at)
            ahead = _to_resorts(walks, start, on(today.next_date).tables, stops, alias)
            first = min((o for r in ahead for o in r.options), key=_leaves, default=None)
        ended = _ended(at.date(), first)
    return BusResult(status="ok", next_service_date=None, resorts=resorts, **today.meta, **ended)


def _leaves(o: BusOption) -> tuple[datetime, int]:
    return (o.departs_at, o.walk_s)


def _to_resorts(
    walks: dict[str, int],
    at: datetime,
    active: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
) -> list[ResortBusOptions]:
    day = at.date()
    best: dict[tuple[str, str, int, str], BusOption] = {}  # one entry per trip and resort
    for run in runs_of(active, alias):
        t, d, trip, ids, offsets = run
        for i, board in enumerate(ids):
            if board not in walks or i in d.alight_only or i in trip.skips:
                continue
            # reference departure: the boarding stop's own time, else the last
            # published time before it (untimed pickup routes)
            ref = next((k for k in range(i, -1, -1) if trip.times[k] is not None), None)
            if ref is None:
                continue
            board_at, board_source = _stop_time(trip, i, offsets, at)
            departs = board_at or _at(day, trip.times[ref], at)  # type: ignore[arg-type]
            ready = at + timedelta(seconds=walks[board])
            if departs < ready:
                continue
            for j in range(i + 1, len(ids)):
                if j in d.board_only or j in trip.skips or not may_pair(d, i, j):
                    continue
                resort = stops[ids[j]].serves_resort_id
                if resort is None:
                    continue
                arrives, arrival_source = _stop_time(trip, j, offsets, at)
                if board_at is None and not t.blank_times_are_served:
                    arrives, arrival_source = None, "unknown"
                timed = board_at is not None and arrives is not None
                option = BusOption(
                    **_facts(run, stops, i, j),
                    resort_id=resort,
                    walk_s=walks[board],
                    departs_at=departs,
                    arrives_at=arrives,
                    ride_s=int((arrives - departs).total_seconds()) if timed and arrives else None,
                    wait_s=int((departs - ready).total_seconds()),
                    timed=timed,
                    departure_time_source=board_source,
                    arrival_time_source=arrival_source,
                    first_stop_name=d.stops[i if board_at is not None else ref],
                    ride_stops=_ride_stops(ids, trip, stops, i, j),
                )
                key = (t.route_id, d.id, trip.n, resort)
                current = best.get(key)
                if current is None or _rank(option) < _rank(current):
                    best[key] = option

    by_resort: dict[str, list[BusOption]] = {}
    for (_, _, _, resort), option in best.items():
        by_resort.setdefault(resort, []).append(option)
    ranked = {resort: _own_stop_first(opts) for resort, opts in by_resort.items()}
    # the resort you can reach soonest first (Google Maps transit orders by arrival);
    # the id breaks ties so the order is stable
    return [
        ResortBusOptions(resort_id=resort, options=opts)
        for resort, opts in sorted(ranked.items(), key=lambda kv: (min(map(_rank, kv[1])), kv[0]))
    ]


def _own_stop_first(options: list[BusOption]) -> list[BusOption]:
    """Earliest first, except the best bus from your own stop (walk 0, your hotel) leads.

    Without this a paid bus a 15-minute walk away that arrives 5 minutes sooner pushed
    the free shuttle from the hotel door out of the short list (spec v1.3)."""
    ranked = sorted(options, key=_rank)
    own = next((o for o in ranked if o.walk_s == 0), None)
    if own is not None:
        ranked = [own, *(o for o in ranked if o is not own)]
    return ranked[:MAX_OPTIONS_PER_RESORT]


def _rank(o: BusOption) -> tuple[bool, datetime, int]:
    """Timed before untimed, then earliest arrival (or departure), then shortest walk."""
    return (not o.timed, o.arrives_at or o.departs_at, o.walk_s)


def bus_options_to_place(
    walks_from: dict[str, int],
    walks_to: dict[str, int],
    at: datetime,
    timetables: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
    newer_source_pending: bool = False,
    free_only: bool = False,
    exceptions: Sequence[ServiceException] = (),
) -> PlaceBusResult:
    """The next direct shuttles to a place, such as back to the lodging (spec v1.2)."""

    def on(day: date) -> _Day:
        return service_on(
            day, timetables, list(exceptions), newer_source_pending, free_only=free_only
        )

    today = on(at.date())
    if today.status != "ok":
        return PlaceBusResult(
            status=today.status,
            code=today.code,
            message=today.message,
            next_service_date=today.next_date,
            nearest_service_date=today.nearest_date,
            options=[],
            **today.meta,
        )
    walk = (walks_from, walks_to)
    options = _to_place(*walk, at, today.tables, stops, alias)
    ended: dict[str, Any] = {}
    if not options and _to_place(*walk, midnight_of(at.date(), at), today.tables, stops, alias):
        first = None
        if today.next_date:
            start = midnight_of(today.next_date, at)
            ahead = _to_place(*walk, start, on(today.next_date).tables, stops, alias)
            first = min(ahead, key=_leaves, default=None)
        ended = _ended(at.date(), first)
    return PlaceBusResult(
        status="ok", next_service_date=None, options=options, **today.meta, **ended
    )


def _to_place(
    walks_from: dict[str, int],
    walks_to: dict[str, int],
    at: datetime,
    active: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
) -> list[BusOption]:
    best: dict[tuple[str, str, int], BusOption] = {}  # one row per trip
    for run in runs_of(active, alias):
        t, d, trip, ids, offsets = run
        # one printed time: the blanks are "not published". With more, a blank
        # means this trip doesn't go there (V2 north trip 7 skips JR Hakuba).
        blanks_served = (
            t.blank_times_are_served or sum(time is not None for time in trip.times) == 1
        )
        for i, board in enumerate(ids):
            departs, board_source = _stop_time(trip, i, offsets, at)
            if board not in walks_from or departs is None or i in d.alight_only:
                continue
            if t.line_id != PAID_DAY_LINE and stops[board].serves_resort_id is None:
                continue  # free shuttles run between a resort and your lodging
            ready = at + timedelta(seconds=walks_from[board])
            if departs < ready:
                continue
            for j in range(i + 1, len(ids)):
                alight = ids[j]
                if alight not in walks_to or alight == board:
                    continue
                if j in d.board_only or j in trip.skips or not may_pair(d, i, j):
                    continue
                if not _serves(trip, j, blanks_served):
                    continue
                arrives, arrival_source = _stop_time(trip, j, offsets, at)
                walk_to = walks_to[alight]
                option = BusOption(
                    **_facts(run, stops, i, j),
                    resort_id=None,
                    walk_s=walks_from[board],
                    departs_at=departs,
                    arrives_at=arrives,
                    ride_s=int((arrives - departs).total_seconds()) if arrives else None,
                    wait_s=int((departs - ready).total_seconds()),
                    timed=arrives is not None,
                    departure_time_source=board_source,
                    arrival_time_source=arrival_source,
                    first_stop_name=d.stops[i],
                    ride_stops=_ride_stops(ids, trip, stops, i, j, blanks_served),
                    walk_to_place_s=walk_to,
                    door_arrives_at=arrives + timedelta(seconds=walk_to) if arrives else None,
                )
                key = (t.route_id, d.id, trip.n)
                current = best.get(key)
                if current is None or _stop_rank(option) < _stop_rank(current):
                    best[key] = option

    return sorted(_thinned(best.values()), key=_place_rank)[:MAX_OPTIONS_TO_PLACE]


def _thinned(options: Iterable[BusOption]) -> list[BusOption]:
    """One row for first-stop-only buses leaving a stop together: the shortest walk at the
    far end. They'd otherwise fill the list with near-identical rows (spec v1.2)."""
    timed: list[BusOption] = []
    untimed: dict[tuple[str, datetime], BusOption] = {}
    for o in options:
        if o.timed:
            timed.append(o)
            continue
        key = (o.board_stop_id, o.departs_at)
        current = untimed.get(key)
        if current is None or _stop_rank(o) < _stop_rank(current):
            untimed[key] = o
    return timed + list(untimed.values())


def may_pair(d: Direction, board: int, alight: int) -> bool:
    """False when either end of the ride is reserved for riders of some other stop."""
    return all(
        (r.stop != board or r.only_with == alight) and (r.stop != alight or r.only_with == board)
        for r in d.restricted
    )


def _stop_rank(o: BusOption) -> tuple[datetime, int, int]:
    """Which stops to use: soonest at the door, then the shorter walks. Untimed trips have
    a single boarding stop and no door time, so only the walk from the stop separates them."""
    return (o.door_arrives_at or o.departs_at, o.walk_to_place_s or 0, o.walk_s)


def _place_rank(o: BusOption) -> tuple[datetime, bool, datetime, int]:
    """Across trips: next to leave (the one time every trip has), timed first on a tie."""
    door = o.door_arrives_at
    return (o.departs_at, door is None, door or o.departs_at, o.walk_s + (o.walk_to_place_s or 0))


def night_departures(
    walks: dict[str, int],
    at: datetime,
    timetables: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
    limit: int = 6,
    newer_source_pending: bool = False,
    exceptions: Sequence[ServiceException] = (),
) -> NightResult:
    day = at.date()
    found: list[NightDeparture] = []
    tonight = service_on(day, timetables, list(exceptions), newer_source_pending, "night")
    for t, _, trip, ids, _ in runs_of(tonight.tables, alias):
        for i, board in enumerate(ids[:-1]):
            time = trip.times[i]
            if board not in walks or time is None:
                continue
            departs = _at(day, time, at)
            if departs >= at + timedelta(seconds=walks[board]):
                found.append(
                    NightDeparture(
                        adult_jpy=t.fare.adult_jpy,
                        free_with_pass=t.fare.hv_pass_free,
                        route_id=t.route_id,
                        board_stop_id=board,
                        board_stop_name=stops[board].name.en,
                        walk_s=walks[board],
                        departs_at=departs,
                        towards=stops[ids[-1]].name.en,
                    )
                )
    return NightResult(
        basis="published",
        **tonight.meta,
        departures=sorted(found, key=lambda n: n.departs_at)[:limit],
    )
