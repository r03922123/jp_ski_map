"""The service map: weekly pattern first, exceptions win, and what stops an ingest."""

from datetime import date
from typing import Any

import pytest
from pydantic import ValidationError

from hakuba_api.bus.models import load_timetables
from hakuba_api.bus.service_map import (
    Service,
    ServiceException,
    ServiceMap,
    build,
    coverage_gaps,
    errors_in,
    load_exceptions,
    service_of,
)

ALL_WEEK = {0, 1, 2, 3, 4, 5, 6}


def service(**overrides: Any) -> Service:
    base: dict[str, Any] = {
        "id": "2026-27/x1/a",
        "route_id": "x1",
        "valid_from": "2026-12-28",  # a Monday
        "valid_to": "2027-01-10",
        "weekdays": ALL_WEEK,
    }
    return Service.model_validate(base | overrides)


def exception(day: str, change: str, service_id: str = "2026-27/x1/a") -> ServiceException:
    return ServiceException.model_validate(
        {"serviceId": service_id, "date": day, "change": change, "source": "notice"}
    )


def test_the_pattern_is_laid_over_the_period_across_the_new_year() -> None:
    built = build([service(weekdays={5, 6})], [])
    assert list(built.days) == [date(2027, 1, d) for d in (2, 3, 9, 10)]


def test_exceptions_win_over_the_pattern() -> None:
    changes = [exception("2027-01-02", "remove"), exception("2027-01-01", "add")]
    weekends = service(weekdays={5, 6})
    built = build([weekends], changes)
    assert built.active_on(date(2027, 1, 2)) == frozenset()
    assert built.active_on(date(2027, 1, 1)) == {weekends.id}
    assert errors_in(built, [weekends], changes) == []


def test_a_day_without_service_is_empty_and_borrows_nothing() -> None:
    assert build([service()], []).active_on(date(2027, 1, 11)) == frozenset()


def test_a_date_must_be_a_real_one() -> None:
    with pytest.raises(ValidationError):
        exception("2027-02-29", "add")


@pytest.mark.parametrize(
    ("services", "changes", "error"),
    [
        ([service(weekdays=set())], [], "orphan service"),
        ([service(), service()], [], "duplicate service"),
        ([service()], [exception("2027-01-01", "remove", "gone")], "unknown service: gone"),
        ([service()], [exception("2027-01-01", "remove")] * 2, "duplicate exception"),
        ([service(), service(id="2026-27/x1/b")], [], "route x1 has 2 services on 2026-12-28"),
    ],
)
def test_what_stops_an_ingest(
    services: list[Service], changes: list[ServiceException], error: str
) -> None:
    assert any(error in e for e in errors_in(build(services, changes), services, changes))


def test_a_removed_date_still_on_the_map_is_caught() -> None:
    removed = [exception("2027-01-01", "remove")]
    wrong = ServiceMap(days={date(2027, 1, 1): frozenset({"2026-27/x1/a"})})
    assert any("removed but still active" in e for e in errors_in(wrong, [service()], removed))


def test_a_gap_between_two_periods_of_a_route_is_named() -> None:
    later = service(id="2026-27/x1/b", valid_from="2027-01-13", valid_to="2027-01-20")
    both = [service(), later]
    assert coverage_gaps(build(both, []), both) == ["2026-27 x1: no service 2027-01-11..2027-01-12"]


def test_this_seasons_40_timetables_are_37_routes_without_a_gap() -> None:
    services = [service_of(t) for t in load_timetables() if t.season == "2026-27"]
    built = build(services, load_exceptions())
    assert (len(services), len({s.route_id for s in services})) == (40, 37)
    assert errors_in(built, services, load_exceptions()) == []
    assert coverage_gaps(built, services) == []
    assert (min(built.days), max(built.days)) == (date(2026, 12, 12), date(2027, 3, 31))
