"""Which bus services run on a date: every timetable's weekly pattern laid over its period, then
the exceptions, which always win (SPEC-api-contract, "Service map"). Pure except for the loader.

The checks read only the finished map and its inputs, so they also catch a map built wrongly.
"""

from collections import Counter
from datetime import date, timedelta
from functools import cache
from itertools import pairwise
from typing import Literal

from pydantic import Field, TypeAdapter

from hakuba_api.bus.models import Timetable
from hakuba_api.common import ApiModel, data_dir

Weekday = Literal[0, 1, 2, 3, 4, 5, 6]  # Monday is 0, as in `date.weekday`
WEEKLY: dict[str, frozenset[Weekday]] = {"daily": frozenset({0, 1, 2, 3, 4, 5, 6})}


class Service(ApiModel):
    """One timetable's days: a route has several when its times change during the season."""

    id: str
    route_id: str
    valid_from: date
    valid_to: date  # included
    weekdays: frozenset[Weekday]


class ServiceException(ApiModel):
    """One day that differs from the weekly pattern, with where the operator says so."""

    service_id: str
    day: date = Field(alias="date")
    change: Literal["add", "remove"]
    source: str = Field(min_length=1)


class ServiceMap(ApiModel):
    days: dict[date, frozenset[str]]  # only days with a service; ids of `Service`

    def active_on(self, day: date) -> frozenset[str]:
        """Empty means no bus runs that day. Never answer it with another day's services."""
        return self.days.get(day, frozenset())


def service_of(table: Timetable) -> Service:
    return Service(
        id=f"{table.season}/{table.route_id}/{table.valid_from}",
        route_id=table.route_id,
        valid_from=table.valid_from,
        valid_to=table.valid_to,
        weekdays=WEEKLY[table.service_days],
    )


def build(services: list[Service], exceptions: list[ServiceException]) -> ServiceMap:
    days: dict[date, set[str]] = {}
    for s in services:
        for n in range((s.valid_to - s.valid_from).days + 1):
            day = s.valid_from + timedelta(days=n)
            if day.weekday() in s.weekdays:
                days.setdefault(day, set()).add(s.id)
    for e in exceptions:
        if e.change == "add":
            days.setdefault(e.day, set()).add(e.service_id)
        else:
            days.get(e.day, set()).discard(e.service_id)
    return ServiceMap(days={day: frozenset(ids) for day, ids in sorted(days.items()) if ids})


def errors_in(
    built: ServiceMap, services: list[Service], exceptions: list[ServiceException]
) -> list[str]:
    """What must stop an ingest."""
    routes = {s.id: s.route_id for s in services}
    active = {i for ids in built.days.values() for i in ids}
    errors = [
        f"duplicate service: {i}" for i, n in Counter(s.id for s in services).items() if n > 1
    ]
    errors += [f"orphan service: {i} never runs" for i in sorted(routes.keys() - active)]
    errors += [f"unknown service on the map: {i}" for i in sorted(active - routes.keys())]
    errors += [
        f"duplicate exception: {i} on {day}"
        for (i, day), n in Counter((e.service_id, e.day) for e in exceptions).items()
        if n > 1
    ]
    for e in exceptions:
        if e.service_id not in routes:
            errors.append(f"exception on {e.day} for unknown service: {e.service_id}")
        elif e.change == "remove" and e.service_id in built.active_on(e.day):
            errors.append(f"removed but still active: {e.service_id} on {e.day}")
        elif e.change == "add" and e.service_id not in built.active_on(e.day):
            errors.append(f"added but not active: {e.service_id} on {e.day}")
    for day, ids in built.days.items():
        twice = Counter(routes[i] for i in ids if i in routes)
        errors += [f"route {r} has {n} services on {day}" for r, n in twice.items() if n > 1]
    return errors


def coverage_gaps(built: ServiceMap, services: list[Service]) -> list[str]:
    """Days a route skips between two days it runs in one season. A warning: a route that
    runs at weekends only has them by design."""
    season_route = {s.id: (s.id.split("/")[0], s.route_id) for s in services}
    runs: dict[tuple[str, str], set[date]] = {}
    for day, ids in built.days.items():
        for i in ids & season_route.keys():
            runs.setdefault(season_route[i], set()).add(day)
    return [
        f"{season} {route}: no service {a + timedelta(days=1)}..{b - timedelta(days=1)}"
        for (season, route), days in sorted(runs.items())
        for a, b in pairwise(sorted(days))
        if b - a > timedelta(days=1)
    ]


_exceptions = TypeAdapter(list[ServiceException])


@cache
def load_exceptions() -> list[ServiceException]:
    return _exceptions.validate_json((data_dir() / "bus" / "service_exceptions.json").read_bytes())
