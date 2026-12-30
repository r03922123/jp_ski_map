"""Reported-first snow (SPEC-snow-conditions): a resort's own figure wins, the model only fills
gaps and says so, and nothing known stays null. Pages recorded 2026-12-22, in season."""

import json
import re
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.catalog import load_resorts
from hakuba_api.common import JST, UpstreamError
from hakuba_api.main import app
from hakuba_api.ranking import RankInput, factors_for
from hakuba_api.routing.models import MatrixCell
from hakuba_api.snow import router as snow_router
from hakuba_api.snow.hakubavalley import DETAIL_URL, NEW_SNOW_HEADER, parse_detail, parse_new_snow
from hakuba_api.snow.openmeteo import HourlySeries, parse_hourly
from hakuba_api.snow.reported import (
    HAKUBA_SOURCES,
    RESORT_REPORT,
    WEATHERNEWS_REPORT,
    ReportedDepth,
    ReportedNewSnow,
    ReportedSnow,
    fetch_reported,
)
from hakuba_api.snow.router import get_hourly_fetcher, get_now
from hakuba_api.snow.weathernews import FCST_V2_URL, SPOTOBS_URL, fetch_spot_fcst, parse_spot_fcst

FIXTURES = Path(__file__).parents[1] / "fixtures"
RECORDED = datetime(2026, 12, 22, 15, 30, tzinfo=JST)
STORM = datetime(2026, 12, 26, 20, 0, tzinfo=JST)  # a heavy snow day, ten new pages
MODEL_NOW = datetime(2026, 1, 12, 7, 10, tzinfo=JST)  # inside the Open-Meteo fixture


def page(slug: str, day: int = 22) -> str:
    return (FIXTURES / "hakubavalley" / f"2026-12-{day}_{slug}.html").read_text()


# --- the page -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("slug", "depth", "at"),
    [
        ("happo", 70, "黒菱"),
        ("goryu", 65, "アルプス平"),
        ("hakuba47", 80, "Top(1450)"),
        ("tsugaike", 115, "栂の森"),
        ("jiigatake", 40, "山麓"),
        ("norikura", 15, None),  # the label is the resort's own name, not a place on it
        ("cortina", 0, None),  # a published 0 is a report, unlike a blank
        ("sanosaka", 0, None),
        ("kashimayari", 25, None),
    ],
)
def test_each_recorded_page_gives_its_depth_and_measuring_point(
    slug: str, depth: int, at: str | None
) -> None:
    reading = parse_detail(page(slug), RECORDED)
    assert reading is not None
    assert (reading.depth_cm, reading.at) == (depth, at)
    assert reading.as_of.date() == RECORDED.date()


def test_a_blank_page_is_no_report() -> None:
    assert parse_detail(page("iwatake"), RECORDED) is None


@pytest.mark.parametrize(
    "html",
    [
        "",
        "<html>maintenance</html>",
        page("happo").replace("Snow Depth(cm)", "Snow"),
        page("happo").replace("2026/12/22 08:05", ""),
        page("happo").replace("<td>70</td>", "<td>999</td>"),
        page("happo").replace("<td>70</td>", "<td>70-90</td>"),
        page("happo").replace("<td>Sunny</td>", ""),  # a column went missing
    ],
)
def test_a_changed_page_is_no_report_rather_than_a_guess(html: str) -> None:
    assert parse_detail(html, RECORDED) is None


def test_a_report_nobody_updates_any_more_is_dropped() -> None:
    assert parse_detail(page("happo"), RECORDED + timedelta(days=4)) is None


@pytest.mark.parametrize(
    ("slug", "cm"),
    [
        ("happo", 10),
        ("cortina", 35),
        ("goryu", 15),
        ("tsugaike", 5),
        ("hakuba47", 15),
        ("norikura", 20),
        ("sanosaka", 30),
        ("jiigatake", 0),  # a published 0 is a report, unlike a blank
        ("kashimayari", 0),
        ("iwatake", 0),
    ],
)
def test_each_page_of_a_snow_day_gives_the_new_snow_the_resort_reports(slug: str, cm: int) -> None:
    reading = parse_new_snow(page(slug, 26), STORM)
    assert reading is not None
    assert reading.new_snow_cm == cm
    assert reading.as_of.date() == STORM.date()


@pytest.mark.parametrize(
    "html",
    [
        page("happo", 26).replace("<td>10</td>", "<td></td>"),  # blank is unknown, never 0
        page("happo", 26).replace("<td>10</td>", "<td>999</td>"),
        page("happo", 26).replace("<td>10</td>", "<td>10-15</td>"),
        page("happo", 26).replace(NEW_SNOW_HEADER, "snowfall this week(cm)"),
    ],
)
def test_no_new_snow_figure_is_no_report_and_leaves_the_depth(html: str) -> None:
    assert parse_new_snow(html, STORM) is None
    depth = parse_detail(html, STORM)
    assert depth is not None and depth.depth_cm == 110


def test_todays_snowfall_is_not_todays_any_more_after_midnight() -> None:
    next_morning = datetime(2026, 12, 27, 0, 10, tzinfo=JST)
    assert parse_new_snow(page("cortina", 26), next_morning) is None
    assert parse_detail(page("cortina", 26), next_morning) is not None  # the depth still stands


def morning_after(
    slug: str, minute_of_day: str, now: datetime, recorded: str | None = None
) -> ReportedSnow:
    """The page of the storm (or `recorded`), its every stamp moved to the 27th, read through
    `fetch_reported`."""
    html = re.sub(
        r"2026/12/2[26] \d{2}:\d{2}", f"2026/12/27 {minute_of_day}", recorded or page(slug, 26)
    )
    with respx.mock(assert_all_called=False) as mock:
        mock.get(DETAIL_URL.format(slug=slug)).respond(text=html)
        mock.route().respond(404)
        got = fetch_reported(now)
    return next(got[s.resort_id] for s in HAKUBA_SOURCES if s.hakubavalley_slug == slug)


def test_yesterdays_snowfall_restamped_after_midnight_is_logged_and_not_todays(
    caplog: pytest.LogCaptureFixture,
) -> None:
    got = morning_after("goryu", "00:08", datetime(2026, 12, 27, 0, 30, tzinfo=JST))

    assert got.new_snow is None  # null, not 0
    assert got.depth is not None  # a depth stands until the next one
    logged = [r.getMessage() for r in caplog.records if "before the cutoff" in r.getMessage()]
    assert len(logged) == 1
    assert "goryu 15 cm at 2026-12-27T00:08" in logged[0]


@pytest.mark.parametrize(
    ("slug", "stamp", "counts"),
    [
        # 28 December 2026: Goryu's page kept yesterday's figure until about 10:00, Norikura's
        # until 09:32, and Tsugaike's never showed when it was updated
        ("goryu", "06:08", False),
        ("goryu", "09:08", False),
        ("goryu", "10:08", True),
        ("norikura", "09:08", False),
        ("norikura", "10:08", True),
        ("tsugaike", "09:59", False),
        ("tsugaike", "10:00", True),
        # Cortina's was new at 06:45, Jigatake's at 07:14, Sanosaka's at 07:35
        ("cortina", "06:09", False),
        ("cortina", "07:59", False),
        ("cortina", "08:00", True),
        ("jiigatake", "08:08", True),
        ("sanosaka", "07:08", False),
        ("sanosaka", "08:08", True),
    ],
)
def test_a_restamping_resorts_snowfall_counts_from_its_cutoff(
    slug: str, stamp: str, counts: bool
) -> None:
    got = morning_after(slug, stamp, datetime(2026, 12, 27, 10, 30, tzinfo=JST))
    assert (got.new_snow is not None) == counts


@pytest.mark.parametrize(
    ("stamp", "counts"), [("00:08", False), ("06:08", False), ("07:59", False), ("08:00", True)]
)
def test_a_restamped_pages_lifts_count_from_eight(stamp: str, counts: bool) -> None:
    """At 06:08 on 28 December 2026 Jigatake's page still listed yesterday's two lifts as open.
    Tsugaike's own snowfall waits until 10:00; its lifts don't."""
    recorded = (FIXTURES / "hakubavalley" / "2026-12-22-lifts_tsugaike.html").read_text()
    got = morning_after("tsugaike", stamp, datetime(2026, 12, 27, 8, 5, tzinfo=JST), recorded)
    assert (got.lifts is not None) == counts


def test_an_early_zero_is_left_out_without_a_log_line(caplog: pytest.LogCaptureFixture) -> None:
    got = morning_after("jiigatake", "00:08", datetime(2026, 12, 27, 0, 30, tzinfo=JST))
    assert got.new_snow is None
    assert "before the cutoff" not in caplog.text


def test_a_resort_that_stamps_by_hand_has_no_cutoff() -> None:
    got = morning_after("happo", "05:10", datetime(2026, 12, 27, 5, 30, tzinfo=JST))
    assert got.new_snow is not None and got.new_snow.cm == 10


def test_the_forecast_is_read_by_hour_not_by_position() -> None:
    raw: Any = json.loads((FIXTURES / "weathernews" / "fcst_v2_happo.json").read_text())
    fcst = parse_spot_fcst(raw, RECORDED)
    assert fcst is not None
    assert fcst.summit_elevation_m == 1837
    assert fcst.summit_temps[datetime(2026, 12, 22, 15, tzinfo=JST)] == -2
    assert fcst.summit_temps[datetime(2026, 12, 22, 18, tzinfo=JST)] == -5
    assert fcst.base_temps[datetime(2026, 12, 22, 18, tzinfo=JST)] == 1


def test_a_forecast_their_cdn_kept_for_weeks_is_dropped_not_shown_as_now() -> None:
    raw: Any = json.loads((FIXTURES / "weathernews" / "fcst_v2_happo.json").read_text())
    assert parse_spot_fcst(raw, RECORDED + timedelta(days=20)) is None


def test_the_forecast_is_asked_for_by_half_hour_so_their_cdn_cannot_answer_with_an_old_one() -> (
    None
):
    body = (FIXTURES / "weathernews" / "fcst_v2_happo.json").read_text()
    url = FCST_V2_URL.format(spot_id="34810")
    with respx.mock() as mock:  # any other address fails the test
        mock.get(url, params={"t": "202612221530"}).respond(text=body)
        with httpx.Client() as client:
            for minute in (31, 59):
                assert fetch_spot_fcst("34810", client, RECORDED.replace(minute=minute))


# --- the order of the sources ---------------------------------------------------


def test_surface_keeps_the_table_time_when_depth_is_blank() -> None:
    html = page("happo").replace("<td>70</td>", "<td></td>")
    with respx.mock() as mock:
        mock.get(DETAIL_URL.format(slug="happo")).respond(text=html)
        mock.route().respond(503)
        got = fetch_reported(RECORDED)["happo-one"]
    assert got.depth is None
    assert got.surface and got.surface.text == "Groomed"
    assert got.surface.as_of == datetime(2026, 12, 22, 8, 5, tzinfo=JST)


def test_resort_page_first_then_weathernews_then_nothing() -> None:
    """Happo's own page has a depth; Goryu's is broken and Weathernews has one; the rest have
    neither, and one resort's failure never reaches another."""
    with respx.mock() as mock:
        for s in HAKUBA_SOURCES:
            html = page("happo") if s.resort_id == "happo-one" else "<html>changed</html>"
            mock.get(DETAIL_URL.format(slug=s.hakubavalley_slug)).respond(text=html)
            if s.resort_id != "happo-one":  # its page answered: Weathernews isn't asked
                depth = 62 if s.resort_id == "goryu" else 999
                mock.get(SPOTOBS_URL.format(spot_id=s.weathernews_spot_id)).respond(
                    json={"depth": depth}
                )
            mock.get(FCST_V2_URL.format(spot_id=s.weathernews_spot_id)).mock(
                side_effect=httpx.ConnectTimeout("slow")
            )
        got = fetch_reported(RECORDED)

    happo, goryu = got["happo-one"].depth, got["goryu"].depth
    assert happo is not None and goryu is not None
    surface = got["happo-one"].surface
    assert surface and surface.text == "Groomed"
    assert surface.as_of == datetime(2026, 12, 22, 8, 5, tzinfo=JST)
    assert got["goryu"].surface is None
    assert (happo.depth_cm, happo.at, happo.provider) == (70, "黒菱", RESORT_REPORT)
    assert (goryu.depth_cm, goryu.at, goryu.provider) == (62, None, WEATHERNEWS_REPORT)
    assert got["tsugaike"] == ReportedSnow(fetched_at=got["tsugaike"].fetched_at)
    assert got["tsugaike"].fetched_at is not None  # we did read it: it had nothing
    assert len(got) == 10


# --- what the API answers -------------------------------------------------------


class Reported:
    def __init__(self) -> None:
        self.calls: list[datetime] = []
        forecast = parse_spot_fcst(
            {
                "top_elev": 1837,
                "top_fcst": {
                    "srf": [
                        {"tm": int((MODEL_NOW + timedelta(hours=h)).timestamp()) // 3600 * 3600}
                        | {"AIRTMP": -10 - h}
                        for h in range(-1, 5)
                    ]
                },
                "bottom_fcst": {"srf": []},
            },
            MODEL_NOW,
        )
        depth = ReportedDepth(70, "黒菱", MODEL_NOW - timedelta(hours=1), RESORT_REPORT)
        new = ReportedNewSnow(10, MODEL_NOW - timedelta(hours=1), RESORT_REPORT)
        happo = ReportedSnow(depth, forecast, new_snow=new)
        self.answer = {"happo-one": happo, "goryu": ReportedSnow()}

    def __call__(self, now: datetime) -> dict[str, ReportedSnow]:
        self.calls.append(now)
        return self.answer


@pytest.fixture
def reported(monkeypatch: pytest.MonkeyPatch) -> Iterator[Reported]:
    fake = Reported()
    monkeypatch.setattr(snow_router, "fetch_reported", fake)
    series = parse_hourly(json.loads((FIXTURES / "openmeteo" / "winter_week.json").read_text()))

    def fetch(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        return series

    app.dependency_overrides[get_hourly_fetcher] = lambda: fetch
    app.dependency_overrides[get_now] = lambda: MODEL_NOW
    yield fake
    app.dependency_overrides.clear()


def at(moment: datetime) -> None:
    app.dependency_overrides[get_now] = lambda: moment


def by_id(path: str = "/api/snow/resorts") -> dict[str, dict[str, Any]]:
    return {r["resortId"]: r for r in TestClient(app).get(path).json()}


def test_a_reported_depth_wins_and_is_not_called_base_or_summit(reported: Reported) -> None:
    happo = by_id()["happo-one"]
    assert happo["reportedDepthCm"] == 70
    assert happo["reportedDepthAt"] == "黒菱"
    assert (happo["baseDepthCm"], happo["summitDepthCm"]) == (None, None)
    assert happo["depthSource"] == "reported"
    assert happo["source"] == RESORT_REPORT
    assert happo["asOf"] == "2026-01-12T06:10:00+09:00"  # the resort's update, not ours


def test_reported_new_snow_wins_with_the_time_of_the_same_report(reported: Reported) -> None:
    rows = by_id()
    happo, goryu = rows["happo-one"], rows["goryu"]
    assert (happo["newSnowCm"], happo["newSnowSource"]) == (10, RESORT_REPORT)
    assert happo["newSnowAsOf"] == happo["asOf"]  # one page, one time
    assert goryu["newSnowSource"] == "Open-Meteo model estimate"
    assert goryu["newSnowCm"] > 10  # the model's figure stays only where nobody reports

    full = by_id("/api/snow")["happo-one"]["newSnowCm"]
    assert (full["reported"], full["provider"]) == (10, RESORT_REPORT)
    assert full["asOf"] == happo["asOf"]
    assert full["past24h"] != 10  # the model's own window keeps its meaning


def test_without_a_report_the_model_answers_and_says_so(reported: Reported) -> None:
    goryu = by_id()["goryu"]
    assert goryu["reportedDepthCm"] is None
    assert isinstance(goryu["summitDepthCm"], int)
    assert goryu["depthSource"] == "model"
    assert goryu["source"] == "Open-Meteo model estimate"


def test_the_temperature_is_the_weathernews_forecast_for_this_hour(reported: Reported) -> None:
    happo = by_id()["happo-one"]
    assert (happo["temperatureC"], happo["elevationM"]) == (-10, 1837)
    assert happo["temperatureSource"] == "Weathernews forecast"
    assert happo["temperatureAsOf"] == "2026-01-12T07:00:00+09:00"
    assert by_id()["goryu"]["temperatureSource"] == "Open-Meteo forecast"


def test_nothing_known_anywhere_is_null_never_zero(reported: Reported) -> None:
    def down(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        raise UpstreamError("open-meteo", "timeout")

    app.dependency_overrides[get_hourly_fetcher] = lambda: down
    response = TestClient(app).get("/api/snow/resorts")
    rows = {r["resortId"]: r for r in response.json()}

    assert rows["happo-one"]["reportedDepthCm"] == 70  # a model outage doesn't hide a report
    goryu = rows["goryu"]
    for key in ("reportedDepthCm", "summitDepthCm", "baseDepthCm", "newSnowCm", "temperatureC"):
        assert goryu[key] is None, key
    assert goryu["depthSource"] is None
    assert goryu["source"] == "No depth data"
    assert response.headers["cache-control"].endswith("s-maxage=60")  # retried soon


def test_loads_inside_one_half_hour_are_identical_and_read_the_resorts_once(
    reported: Reported,
) -> None:
    loads: list[dict[str, dict[str, Any]]] = []
    for minute in (0, 4, 10, 29):
        at(MODEL_NOW.replace(minute=minute))
        loads.append(by_id())
    assert all(load == loads[0] for load in loads)
    assert reported.calls == [MODEL_NOW.replace(minute=0)]

    at(MODEL_NOW.replace(minute=31))
    by_id()
    assert reported.calls == [MODEL_NOW.replace(minute=0), MODEL_NOW.replace(minute=30)]


def test_ranking_compares_resorts_by_the_reported_numbers_the_card_shows(
    reported: Reported,
) -> None:
    fetch = app.dependency_overrides[get_hourly_fetcher]()
    reports = {r.resort_id: r for r in snow_router.get_snow(fetch, MODEL_NOW)}
    rows = by_id()
    for resort in load_resorts():
        cell = MatrixCell(id=resort.id, duration_s=None, distance_m=None)
        item = RankInput(resort=resort, walk=cell, snow=reports[resort.id])
        row = rows[resort.id]
        factors = factors_for(item, MODEL_NOW)
        # Weathernews gives its depth no time, so it is shown but not ranked
        dated = row["source"] == RESORT_REPORT
        assert factors.snow_depth == (row["reportedDepthCm"] if dated else None)
        reported_today = row["newSnowSource"] == RESORT_REPORT
        assert factors.new_snow == (row["newSnowCm"] if reported_today else None)


@pytest.mark.parametrize("path", ["/api/brief", "/api/snow", "/api/snow/resorts"])
def test_reports_down_with_working_model(
    path: str, reported: Reported, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    api = TestClient(app)
    # Warm the real model cache with the winter fixture, then start another report slot.
    assert api.get("/api/snow").status_code == 200
    at(MODEL_NOW.replace(minute=31))
    monkeypatch.setattr(snow_router, "fetch_reported", fetch_reported)
    with respx.mock() as mock:
        pages = mock.route().mock(side_effect=httpx.ConnectTimeout("down"))
        response = api.get(path)
        assert response.status_code == 502
        assert response.json()["code"] == "UPSTREAM_UNAVAILABLE"
        assert response.json()["source"] == "hakubavalley"
        assert response.headers["cache-control"] == "no-store"
        assert "No readable Hakuba Valley snow tables across 10 resorts" in caplog.text
        # Readable tables with old dates are a genuine lack of today's reports.
        pages.mock(
            side_effect=None,
            return_value=httpx.Response(200, text=page("happo").replace("2026/", "2025/")),
        )
        at(MODEL_NOW.replace(minute=32))
        assert api.get(path).status_code == 200
