"""ResortSnow's `reported` and `model` (SPEC-api-contract): never mixed, each value a quadruple."""

from datetime import datetime, timedelta

import pytest

from hakuba_api import contract
from hakuba_api.catalog import load_resorts
from hakuba_api.common import JST
from hakuba_api.snow.hakubavalley import LiftReading
from hakuba_api.snow.models import ReportedDepth as ReportedDepthValue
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
    return build_report("happo-one", base=series, summit=series, now=NOW)


def served(reported: ReportedSnow | None, now: datetime = NOW) -> ResortSnow:
    return resort_snow(with_reported(model(), reported, now), HAPPO)


def depth(cm: int, provider: str = RESORT_REPORT) -> ReportedDepth:
    return ReportedDepth(cm, "黒菱", AS_OF, provider)


def lifts(running: int, as_of: datetime = AS_OF) -> LiftReading:
    return LiftReading(running, 19, as_of)


@pytest.fixture
def activated(monkeypatch: pytest.MonkeyPatch) -> None:
    """What the Activate release will write."""
    monkeypatch.setattr(contract, "SNOW_FORMAT_WRITTEN", 2)


def full() -> ReportedSnow:
    return ReportedSnow(
        depth=depth(110),
        lifts=lifts(12),
        new_snow=ReportedNewSnow(10, AS_OF, RESORT_REPORT),
        fetched_at=NOW,
    )


def values(reported: ReportedSnow | None, now: datetime = NOW) -> ReportedValues:
    return with_reported(model(), reported, now).reported_values


def test_format_1_is_written_and_has_none_of_the_new_fields() -> None:
    wire = served(full()).model_dump(by_alias=True, mode="json")
    assert not {"reported", "model"} & set(wire)
    assert ResortSnow.model_validate(wire).reported is None


@pytest.mark.usefixtures("activated")
def test_what_activate_writes_reads_back_here_and_keeps_every_old_field() -> None:
    old = resort_snow(with_reported(model(), full(), NOW), HAPPO)
    wire = old.model_dump(by_alias=True, mode="json")
    assert set(wire["reported"]["reportedDepth"]) == {
        "value",
        "source",
        "asOf",
        "fetchedAt",
        "valueChangedAt",
        "measurementLocation",
    }
    assert {"resortId", "baseDepthCm", "newSnowCm", "source", "asOf"} <= set(wire)
    wire["model"] = {
        "newSnowPastDay": {
            "value": 12.0,
            "spread": 4,
            "asOf": NOW.isoformat(),
            "fetchedAt": NOW.isoformat(),
        }
    }
    back = ResortSnow.model_validate(wire)
    assert back.reported == values(full())
    assert back.model is not None and back.model.new_snow_past_day.spread == 4


def test_nothing_reported_stays_unknown_however_much_the_model_knows() -> None:
    assert values(None) == ReportedValues()


def test_a_report_is_a_full_quadruple() -> None:
    got = values(full())
    assert got.reported_depth == ReportedDepthValue(
        value=110,
        source="hakubavalley",
        as_of=AS_OF,
        fetched_at=NOW,
        measurement_location="黒菱",
    )
    assert (got.new_snow.value, got.status.value) == (10, "open")


@pytest.mark.parametrize(("running", "value"), [(0, 0), (3, None)])
def test_no_snow_on_the_ground_is_believed_of_a_closed_resort_only(
    running: int, value: int | None
) -> None:
    got = values(ReportedSnow(depth=depth(0), lifts=lifts(running), fetched_at=NOW))
    assert got.reported_depth.value == value


def test_no_new_snow_is_a_report_at_an_open_resort() -> None:
    new = ReportedNewSnow(0, AS_OF, RESORT_REPORT)
    got = values(ReportedSnow(new_snow=new, lifts=lifts(12), fetched_at=NOW))
    assert got.new_snow.value == 0


def test_overnight_the_depth_stands_and_todays_figures_go() -> None:
    got = values(full(), NOW + timedelta(days=1))
    assert (got.lifts.value, got.new_snow.value, got.status.value) == (None, None, None)
    assert got.lifts.as_of == AS_OF
    assert got.reported_depth.value == 110


def test_a_depth_without_a_time_of_its_own_is_not_served_as_reported() -> None:
    reading = ReportedSnow(depth=depth(70, WEATHERNEWS_REPORT), fetched_at=NOW)
    assert values(reading).reported_depth.value is None
    assert served(reading).reported_depth_cm == 70  # the older field still has it
