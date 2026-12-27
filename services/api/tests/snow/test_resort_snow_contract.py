"""ResortSnow's `reported` and `model` (SPEC-api-contract): never mixed, each value a quadruple."""

from datetime import datetime, timedelta

import pytest

from hakuba_api.catalog import load_resorts
from hakuba_api.common import JST
from hakuba_api.contract import Reported
from hakuba_api.ranking import build_brief
from hakuba_api.snow.hakubavalley import LiftReading
from hakuba_api.snow.models import ReportedValues, SnowReport
from hakuba_api.snow.openmeteo import HourlySeries
from hakuba_api.snow.report import ResortSnow, build_report, resort_snow, with_reported
from hakuba_api.snow.reported import (
    RESORT_REPORT,
    WEATHERNEWS_REPORT,
    ReportedDepth,
    ReportedNewSnow,
    ReportedSnow,
)

NOW = datetime(2026, 12, 27, 9, 10, tzinfo=JST)
AS_OF = datetime(2026, 12, 27, 8, 5, tzinfo=JST)
HAPPO = next(r for r in load_resorts() if r.id == "happo-one")


def model() -> SnowReport:
    hour = NOW.replace(minute=0)
    times = [hour + timedelta(hours=h) for h in range(-72, 73)]
    n = len(times)
    series = HourlySeries(times, [1.0] * n, [0.5] * n, [-5.0] * n)
    return build_report("happo-one", base=series, summit=series, now=NOW, fetched_at=NOW)


def served(reported: ReportedSnow | None, now: datetime = NOW) -> ResortSnow:
    return resort_snow(with_reported(model(), reported, now), HAPPO)


def depth(cm: int, provider: str = RESORT_REPORT) -> ReportedDepth:
    return ReportedDepth(cm, "黒菱", AS_OF, provider)


def lifts(running: int, as_of: datetime = AS_OF) -> LiftReading:
    return LiftReading(running, 19, as_of)


def test_nothing_reported_stays_unknown_however_much_the_model_knows() -> None:
    snow = served(None)
    assert snow.reported == ReportedValues()
    assert snow.model is not None
    assert snow.model.new_snow_past_day.value == 24.0
    assert snow.model.new_snow_past_day.source == "model"
    assert snow.model.new_snow_past_day.as_of == NOW.replace(minute=0)
    assert snow.model.new_snow_past_day.fetched_at == NOW


def test_a_report_is_a_full_quadruple_and_the_model_stays_beside_it() -> None:
    snow = served(
        ReportedSnow(
            depth=depth(110),
            lifts=lifts(12),
            new_snow=ReportedNewSnow(10, AS_OF, RESORT_REPORT),
            fetched_at=NOW,
        )
    )
    assert snow.reported.depth == Reported[int](
        value=110, source="hakubavalley", as_of=AS_OF, fetched_at=NOW
    )
    assert snow.reported.new_snow.value == 10
    assert snow.reported.status.value == "open"
    assert snow.model is not None and snow.model.summit_depth.value == 50


@pytest.mark.parametrize(("running", "value"), [(0, 0), (3, None)])
def test_no_snow_on_the_ground_is_believed_of_a_closed_resort_only(
    running: int, value: int | None
) -> None:
    snow = served(ReportedSnow(depth=depth(0), lifts=lifts(running), fetched_at=NOW))
    assert snow.reported.depth.value == value


def test_no_new_snow_is_a_report_at_an_open_resort() -> None:
    new = ReportedNewSnow(0, AS_OF, RESORT_REPORT)
    snow = served(ReportedSnow(new_snow=new, lifts=lifts(12), fetched_at=NOW))
    assert snow.reported.new_snow.value == 0


def test_yesterdays_lifts_and_snowfall_are_not_todays_but_the_depth_stands() -> None:
    reading = ReportedSnow(
        depth=depth(110),
        lifts=lifts(12),
        new_snow=ReportedNewSnow(10, AS_OF, RESORT_REPORT),
        fetched_at=AS_OF,
    )
    snow = served(reading, NOW + timedelta(days=1))
    assert (snow.reported.lifts.value, snow.reported.new_snow.value) == (None, None)
    assert snow.reported.depth.value == 110


def test_a_depth_without_a_time_of_its_own_is_not_served_as_reported() -> None:
    snow = served(ReportedSnow(depth=depth(70, WEATHERNEWS_REPORT), fetched_at=NOW))
    assert snow.reported.depth.value is None
    assert snow.reported_depth_cm == 70  # the older field still has it


def test_the_brief_carries_no_model_values() -> None:
    brief = build_brief(load_resorts(), [model()], NOW)
    assert brief.resorts[0].model is None


def test_the_fields_already_in_use_keep_their_wire_names() -> None:
    wire = served(None).model_dump(by_alias=True, mode="json")
    assert set(wire["reported"]) == {"depth", "newSnow", "lifts", "status"}
    assert set(wire["reported"]["depth"]) == {"value", "source", "asOf", "fetchedAt"}
    assert "newSnowPastDay" in wire["model"]
    assert {"resortId", "baseDepthCm", "newSnowCm", "source", "asOf"} <= set(wire)
