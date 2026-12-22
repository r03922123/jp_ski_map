"""Which lines stop at a stop, and which stops a line serves (SPEC-bus-schedules v1.3).

Pure functions over the same day's timetables that /options uses, so a stop popup and a
trip answer never disagree. The official map lists these per stop; this is the data
behind the map's stop popup and the MCP tools stop_lines and line_stops.
"""

from datetime import date, datetime
from typing import Literal

from hakuba_api.bus.models import BusStop, Direction, Timetable
from hakuba_api.bus.season import Basis, effective_timetables
from hakuba_api.common.models import ApiModel

Rule = Literal["board_and_alight", "board_only", "alight_only"]
NEXT_TIMES = 3


class StopLine(ApiModel):
    route_id: str  # e.g. e2
    line_id: str  # badge colour group, e.g. line-e
    name: str
    kind: Literal["day", "night"]
    toward: str  # the direction's last stop
    rule: Rule
    # "HH:MM" at this stop, at most three, from `at` onward: departures, or arrivals when
    # the rule is alight_only (the return leg drops you here)
    next_times: list[str]
    last_time: str | None  # the day's last printed time at this stop
    service_from: date
    service_to: date
    free_with_pass: bool
    adult_jpy: int
    source_url: str | None


class StopLines(ApiModel):
    stop_id: str
    name: str
    basis: Basis
    lines: list[StopLine]


class LineStop(ApiModel):
    stop_id: str
    name: str
    rule: Rule
    first: str | None  # first and last printed time at this stop; None = not printed
    last: str | None


class LineDirection(ApiModel):
    id: str
    stops: list[LineStop]


class LineStops(ApiModel):
    route_id: str
    line_id: str
    name: str
    kind: Literal["day", "night"]
    basis: Basis
    service_from: date
    service_to: date
    free_with_pass: bool
    adult_jpy: int
    source_url: str | None
    directions: list[LineDirection]


def _rule(direction: Direction, index: int) -> Rule:
    if index in direction.board_only:
        return "board_only"
    if index in direction.alight_only:
        return "alight_only"
    return "board_and_alight"


def _times_at(direction: Direction, index: int) -> list[str]:
    return sorted(
        t
        for trip in direction.trips
        if index not in trip.skips and (t := trip.times[index]) is not None
    )


def stop_lines(
    stop: BusStop, at: datetime, timetables: list[Timetable], alias: dict[str, str]
) -> StopLines:
    tables, basis, _ = effective_timetables(at.date(), timetables)
    now = at.strftime("%H:%M")
    lines: list[StopLine] = []
    for table in tables:
        for direction in table.directions:
            ids = [alias.get(name) for name in direction.stops]
            # the last stop of a direction is where it ends: nobody boards there
            for index in (i for i, s in enumerate(ids) if s == stop.id and i < len(ids) - 1):
                times = _times_at(direction, index)
                lines.append(
                    StopLine(
                        route_id=table.route_id,
                        line_id=table.line_id,
                        name=table.name.en,
                        kind=table.kind,
                        toward=direction.stops[-1],
                        rule=_rule(direction, index),
                        next_times=[t for t in times if t >= now][:NEXT_TIMES],
                        last_time=times[-1] if times else None,
                        service_from=table.valid_from,
                        service_to=table.valid_to,
                        free_with_pass=table.fare.hv_pass_free,
                        adult_jpy=table.fare.adult_jpy,
                        source_url=table.source.url,
                    )
                )
    # lines you can board here first, soonest first; untimed and drop-off-only after
    lines.sort(
        key=lambda line: (
            line.rule == "alight_only",
            not line.next_times,
            line.next_times[:1],
            line.route_id,
        )
    )
    return StopLines(stop_id=stop.id, name=stop.name.en, basis=basis, lines=lines)


def line_stops(
    route_id: str,
    day: date,
    timetables: list[Timetable],
    stops: dict[str, BusStop],
    alias: dict[str, str],
) -> LineStops | None:
    tables, basis, _ = effective_timetables(day, timetables)
    table = next((t for t in tables if t.route_id == route_id), None)
    if table is None:
        return None
    directions: list[LineDirection] = []
    for direction in table.directions:
        rows: list[LineStop] = []
        for index, printed in enumerate(direction.stops):
            stop_id = alias.get(printed, printed)
            times = _times_at(direction, index)
            known = stops.get(stop_id)
            rows.append(
                LineStop(
                    stop_id=stop_id,
                    name=known.name.en if known else printed,
                    rule=_rule(direction, index),
                    first=times[0] if times else None,
                    last=times[-1] if times else None,
                )
            )
        directions.append(LineDirection(id=direction.id, stops=rows))
    return LineStops(
        route_id=table.route_id,
        line_id=table.line_id,
        name=table.name.en,
        kind=table.kind,
        basis=basis,
        service_from=table.valid_from,
        service_to=table.valid_to,
        free_with_pass=table.fare.hv_pass_free,
        adult_jpy=table.fare.adult_jpy,
        source_url=table.source.url,
        directions=directions,
    )
