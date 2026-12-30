"""Lift counts and the snow surface: what the resort says today, or nothing."""

from datetime import datetime, timedelta
from pathlib import Path

import pytest

from hakuba_api.common import JST
from hakuba_api.snow.hakubavalley import LiftReading, parse_lifts, parse_surface
from hakuba_api.snow.models import (
    NewSnow,
    SnowDepth,
    SnowReport,
    SummitTemps,
    SurfaceReport,
    surface_of,
)
from hakuba_api.snow.report import with_reported
from hakuba_api.snow.reported import RESORT_REPORT, ReportedSnow
from hakuba_api.snow.surfsnow import SURFSNOW_REPORT
from hakuba_api.snow.weather import ResortWeather, WeatherSnapshot, with_snow

PAGES = Path(__file__).parents[1] / "fixtures" / "hakubavalley"
EVENING = datetime(2026, 12, 22, 19, 9, tzinfo=JST)


def page(slug: str) -> str:
    return (PAGES / f"2026-12-22-lifts_{slug}.html").read_text()


def test_the_recorded_lift_tables() -> None:
    happo = parse_lifts(page("happo"), EVENING)
    assert happo == LiftReading(0, 19, datetime(2026, 12, 22, 16, 52, tzinfo=JST))
    # 14 rows: Sky Four is listed three times (day, sunrise, night), Tomi 2nd twice
    goryu = parse_lifts(page("goryu"), EVENING)
    assert goryu is not None and (goryu.open, goryu.total) == (1, 11)
    # EVE Gondola and its upper section are one lift
    tsugaike = parse_lifts(page("tsugaike"), EVENING)
    assert tsugaike is not None and (tsugaike.open, tsugaike.total) == (1, 16)


def test_a_lift_is_open_when_any_of_its_rows_is() -> None:
    night = page("goryu").replace(
        "<td>Toomi Sky Four Lift（Night Ski）</td><td>CLOSED</td>",
        "<td>Toomi Sky Four Lift（Night Ski）</td><td>OPEN</td>",
    )
    got = parse_lifts(night, EVENING)
    assert got is not None and (got.open, got.total) == (2, 11)


def test_no_update_time_is_no_count() -> None:
    assert parse_lifts(page("iwatake"), EVENING) is None


def test_yesterdays_lifts_say_nothing_today() -> None:
    assert parse_lifts(page("happo"), EVENING + timedelta(hours=5)) is None


@pytest.mark.parametrize(
    "html", ["", page("happo").replace("CLOSED", "WIND HOLD", 1), page("happo")[:-600]]
)
def test_a_changed_page_is_no_count_not_a_wrong_one(html: str) -> None:
    assert parse_lifts(html, EVENING) is None


def test_the_recorded_surfaces() -> None:
    assert surface_of(parse_surface(page("happo"), EVENING)) == "groomed"
    assert surface_of(parse_surface(page("goryu"), EVENING)) == "spring"  # "Corn Snow Snow"
    assert surface_of(parse_surface(page("hakuba47"), EVENING)) == "icy"
    assert parse_surface(page("tsugaike"), EVENING) is None


@pytest.mark.parametrize(
    ("reported", "surface"),
    [
        ("Powder", "powder"),
        ("Dry Snow", "powder"),
        ("GROOMED", "groomed"),
        ("Slush", "wet"),
        ("Granular", "spring"),
        ("Machine-Made", None),
        ("Firm", None),
        ("", None),
        (None, None),
    ],
)
def test_words_we_have_no_chip_for_give_none(reported: str | None, surface: str | None) -> None:
    assert surface_of(reported) == surface


def report() -> SnowReport:
    return SnowReport(
        resort_id="happo-one",
        as_of=EVENING,
        depth_cm=SnowDepth(base=1, summit=2, source="model"),
        new_snow_cm=NewSnow(past24h=None, past72h=None, next24h=None, next72h=None),
        temp_c=SummitTemps(summit_min=None, summit_max=None),
    )


def weather(quality: str | None) -> WeatherSnapshot:
    empty = dict.fromkeys(
        ("is_open", "status_text", "snow_depth_cm", "headline", "summit_temp_c", "base_temp_c")
        + ("wind_speed_ms", "wind_dir_deg", "snowfall_next24h_cm", "weather_code")
    )
    row = ResortWeather.model_validate(
        {"resort_id": "happo-one", "as_of": EVENING, "snow_quality": quality, **empty}
    )
    if quality:
        row.surface_report = SurfaceReport(
            text=quality, source=SURFSNOW_REPORT, as_of=None, fetched_at=EVENING
        )
    return WeatherSnapshot(as_of=EVENING, radar=None, resorts=[row])


def test_surfsnow_first_then_the_resort_and_each_is_named() -> None:
    lifts = LiftReading(3, 19, EVENING)
    resort = SurfaceReport(
        text="Icy", source=RESORT_REPORT, as_of=EVENING - timedelta(hours=1), fetched_at=EVENING
    )
    rep = with_reported(report(), ReportedSnow(lifts=lifts, surface=resort), EVENING)
    assert rep.lifts is not None
    assert (rep.lifts.open, rep.lifts.total, rep.lifts.source) == (3, 19, RESORT_REPORT)

    both = with_snow(weather("Powder"), {"happo-one": rep}).resorts[0]
    assert (both.surface, both.surface_source) == ("powder", SURFSNOW_REPORT)
    unmapped = with_snow(weather("硬め"), {"happo-one": rep}).resorts[0]
    assert unmapped.surface is None
    assert unmapped.surface_report and unmapped.surface_report.text == "硬め"
    resort_only = with_snow(weather(None), {"happo-one": rep}).resorts[0]
    assert resort_only.surface_report == resort
    assert (resort_only.surface, resort_only.surface_source) == ("icy", RESORT_REPORT)
    neither = with_snow(weather(None), {"happo-one": report()}).resorts[0]
    assert (neither.surface, neither.surface_source) == (None, None)
