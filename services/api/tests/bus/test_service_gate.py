"""The bus queries ask the service map first (SPEC-api-contract, "Service map")."""

from datetime import date, datetime
from typing import Literal

import pytest

from hakuba_api.bus.models import load_stops, load_timetables, stop_alias_map
from hakuba_api.bus.query import BusResult, bus_options, bus_options_to_place, night_departures
from hakuba_api.bus.service_map import ServiceException, service_of
from hakuba_api.common import JST

STOPS = {s.id: s for s in load_stops()}
ALIAS = stop_alias_map()
SEASON = [t for t in load_timetables() if t.season == "2026-27"]
TERMINAL = {"stop-happo-bus-terminal": 0}
DAY = date(2027, 1, 15)


def change(day: date, how: Literal["add", "remove"], line: str = "") -> list[ServiceException]:
    """Every service in force on DAY (or one line's), added or removed on `day`."""
    return [
        ServiceException(service_id=service_of(t).id, date=day, change=how, source="a test")
        for t in SEASON
        if t.valid_from <= DAY <= t.valid_to and t.route_id.startswith(line)
    ]


def ask(day: date, hour: int = 8, exceptions: list[ServiceException] | None = None) -> BusResult:
    at = datetime(day.year, day.month, day.day, hour, tzinfo=JST)
    return bus_options(TERMINAL, at, SEASON, STOPS, ALIAS, exceptions=exceptions or [])


def test_a_removed_day_has_no_bus_though_its_neighbours_do() -> None:
    off = ask(DAY, exceptions=change(DAY, "remove"))

    assert (off.status, off.code, off.resorts) == ("no_service", "NO_DATA", [])
    # as near before as after: the one still to come
    assert off.message == "no bus service on 2027-01-15; nearest service day is 2027-01-16"
    assert ask(DAY).resorts


def test_a_line_removed_for_a_day_leaves_the_others() -> None:
    def lines(r: BusResult) -> set[str]:
        return {o.route_id for x in r.resorts for o in x.options}

    without = lines(ask(DAY, exceptions=change(DAY, "remove", "v")))

    assert any(i.startswith("v") for i in lines(ask(DAY)))
    assert without and not any(i.startswith("v") for i in without)


def test_an_added_day_runs_outside_the_season() -> None:
    extra = date(2027, 4, 3)
    assert ask(extra).status == "no_service"

    added = ask(extra, exceptions=change(extra, "add"))

    assert added.status == "ok"
    assert {o.departs_at.date() for r in added.resorts for o in r.options} == {extra}


def test_after_the_last_bus_service_has_ended_and_tomorrows_first_is_named() -> None:
    late = ask(DAY, hour=23)

    assert (late.status, late.code, late.resorts) == ("ok", "SERVICE_ENDED", [])
    first = late.next_first_bus
    assert first and first.departs_at.date() == date(2027, 1, 16)
    morning = [o for r in ask(date(2027, 1, 16), hour=0).resorts for o in r.options]
    assert first.departs_at == min(o.departs_at for o in morning)
    assert (
        late.message
        == f"service ended for 2027-01-15; next first bus is {first.departs_at:%F %H:%M}"
    )


def test_the_seasons_last_evening_has_no_first_bus_to_name() -> None:
    last = ask(date(2027, 3, 31), hour=23)

    assert (last.code, last.next_first_bus) == ("SERVICE_ENDED", None)


def test_nowhere_near_a_stop_is_not_ended_service() -> None:
    at = datetime(2027, 1, 15, 23, tzinfo=JST)

    assert bus_options({}, at, SEASON, STOPS, ALIAS).code is None


@pytest.mark.parametrize(("hour", "code"), [(8, None), (23, "SERVICE_ENDED")])
def test_a_trip_to_a_place_says_the_same(hour: int, code: str | None) -> None:
    at = datetime(2027, 1, 15, hour, tzinfo=JST)
    home = {o.alight_stop_id: 60 for r in ask(DAY).resorts for o in r.options}

    got = bus_options_to_place(TERMINAL, home, at, SEASON, STOPS, ALIAS)

    assert (got.code, bool(got.options)) == (code, code is None)
    assert (got.next_first_bus is None) == (code is None)


def test_the_night_bus_obeys_a_removed_day() -> None:
    at = datetime(2027, 1, 15, 17, tzinfo=JST)
    off = change(DAY, "remove")

    assert night_departures(TERMINAL, at, SEASON, STOPS, ALIAS).departures
    assert night_departures(TERMINAL, at, SEASON, STOPS, ALIAS, exceptions=off).departures == []
