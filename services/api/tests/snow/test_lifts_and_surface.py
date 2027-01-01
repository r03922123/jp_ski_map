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
    assert happo and (happo.open, happo.total, happo.as_of) == (
        0,
        19,
        datetime(2026, 12, 22, 16, 52, tzinfo=JST),
    )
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


@pytest.mark.parametrize("word", ["HOLD", "STAND BY"])
def test_a_lift_on_hold_keeps_the_report_and_is_not_running(word: str) -> None:
    """As on 2027-01-01: HOLD at Happo-One and Norikura, STAND BY at Cortina."""
    html = (
        page("happo")
        .replace("<td>Adam Gondola</td><td>CLOSED</td>", "<td>Adam Gondola</td><td>OPEN</td>")
        .replace("<td>Grat Quad</td><td>CLOSED</td>", f"<td>Grat Quad</td><td>{word}</td>")
    )
    assert html.count(word) == 1
    got = parse_lifts(html, EVENING)
    assert got is not None and (got.open, got.total) == (1, 19)
    lifts = with_reported(report(), ReportedSnow(lifts=got), EVENING).lifts
    assert lifts is not None
    said = {r.name: (r.reported_status, r.status) for r in lifts.records}
    assert said["Grat Quad"] == (word, "UNKNOWN")
    assert said["Adam Gondola"][0] == "OPEN" and said["Panorama"][0] == "CLOSED"


def test_a_lift_on_hold_lights_no_line(monkeypatch: pytest.MonkeyPatch) -> None:
    from hakuba_api.snow.lift_lines import CYCLES

    monkeypatch.setitem(CYCLES, "happo-one", timedelta(hours=12))
    html = page("happo").replace(
        "<td>Grat Quad</td><td>CLOSED</td>", "<td>Grat Quad</td><td>HOLD</td>"
    )
    lifts = with_reported(report(), ReportedSnow(lifts=parse_lifts(html, EVENING)), EVENING).lifts
    assert lifts is not None
    states = {r.name: r.status for r in lifts.records}
    assert (states["Grat Quad"], states["Adam Gondola"]) == ("UNKNOWN", "CLOSED")


def test_waiting_lifts_are_not_a_closed_resort() -> None:
    """Before the first lift runs, a resort that has them on STAND BY isn't closed."""
    shut, waiting = page("happo"), page("happo").replace("CLOSED", "STAND BY", 3)
    for html, status in ((shut, "closed"), (waiting, None)):
        reading = parse_lifts(html, EVENING)
        assert reading is not None and reading.open == 0
        got = with_reported(report(), ReportedSnow(lifts=reading, fetched_at=EVENING), EVENING)
        assert got.lifts is not None and got.lifts.closed == (status == "closed")
        assert got.reported_values.status.value == status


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
        ("Powder Snow", "powder"),
        ("New Snow", "powder"),
        ("パウダースノー", "powder"),
        ("パウダー スノー", "powder"),
        ("新雪", "powder"),
        ("粉雪", "powder"),
        ("GROOMED", "groomed"),
        ("Packed Powder", "groomed"),
        ("圧雪", "groomed"),
        ("Icy", "icy"),
        ("Ice Burn", "icy"),
        ("アイスバーン", "icy"),
        ("Slush", "wet"),
        ("Wet Snow", "wet"),
        ("湿雪", "wet"),
        ("重い雪", "wet"),
        ("シャーベット", "wet"),
        ("Granular", "spring"),
        ("Corn Snow Snow", "spring"),
        ("ザラメ", "spring"),
        ("春雪", "spring"),
        # Broad or ambiguous terms stand alone without a chip
        ("Dry Snow", None),
        ("乾雪", None),
        ("Hard Pack", None),
        ("Machine-Made", None),
        ("人工雪", None),
        ("Firm", None),
        ("硬め", None),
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


def test_named_lifts_share_the_fraction_but_need_a_verified_cycle() -> None:
    reading = parse_lifts(page("happo"), EVENING)
    got = with_reported(report(), ReportedSnow(lifts=reading), EVENING)
    lifts = got.model_dump(by_alias=True)["lifts"]
    rows = {row["name"]: row for row in lifts["records"]}
    assert len(rows) == lifts["total"] == 19
    assert rows["Adam Gondola"]["lineId"] == "7fe0715"
    assert rows["Kokusai 3"]["lineId"] is None
    for row in rows.values():
        assert row["reportedStatus"] == "CLOSED"
        assert row["status"] == "UNKNOWN" and lifts["validUntil"] is None
        assert row["source"] == lifts["source"] == RESORT_REPORT
        assert row["asOf"] == lifts["asOf"]


def test_cached_lifts_expire_without_a_new_fetch(monkeypatch: pytest.MonkeyPatch) -> None:
    from hakuba_api.snow.lift_lines import CYCLES

    monkeypatch.setitem(CYCLES, "happo-one", timedelta(minutes=30))
    reading = parse_lifts(page("happo").replace("CLOSED", "OPEN"), EVENING)
    assert reading
    cached = ReportedSnow(lifts=reading)
    start = reading.as_of
    assert with_reported(report(), cached, start - timedelta(seconds=1)).lifts is None
    live = with_reported(report(), cached, start).lifts
    assert live and live.valid_until and live.valid_until == start + timedelta(minutes=30)
    states = {r.name: r.status for r in live.records}
    assert states["Adam Gondola"] == "OPEN" and states["Kokusai 3"] == "UNKNOWN"
    assert with_reported(report(), cached, live.valid_until).lifts is None
    monkeypatch.setitem(CYCLES, "happo-one", timedelta(hours=12))
    assert with_reported(report(), cached, start + timedelta(hours=8)).lifts is None


def test_sessions_stay_separate_even_when_the_count_groups_them() -> None:
    reading = parse_lifts(page("goryu"), EVENING)
    base = report().model_copy(update={"resort_id": "goryu"})
    lifts = with_reported(base, ReportedSnow(lifts=reading), EVENING).lifts
    assert lifts and lifts.total == 11 and len(lifts.records) == 14
    assert sum(row.reported_status == "OPEN" for row in lifts.records) == 1
