"""The ski day: night before (16:00-06:00) and daytime (06:00-16:00), counted apart."""

import json
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from hakuba_api.common import JST, UpstreamError
from hakuba_api.main import app
from hakuba_api.snow import router as snow_router
from hakuba_api.snow.openmeteo import HourlySeries, parse_hourly
from hakuba_api.snow.reported import ReportedSnow
from hakuba_api.snow.router import get_hourly_fetcher, get_now
from hakuba_api.snow.ski_day import (
    OPEN_METEO,
    VALLEY,
    WEATHERNEWS,
    Hours,
    build_ski_days,
    from_open_meteo,
    from_weathernews,
    ski_day_of,
    sun_at,
)
from hakuba_api.snow.weathernews import parse_spot_fcst

FIXTURES = Path(__file__).parents[1] / "fixtures"
HOUR = timedelta(hours=1)
D = datetime(2027, 1, 20, tzinfo=JST)  # midnight; its ski day began at 16:00 the day before
SEVEN = D + 7 * HOUR


def hours(
    source: str = OPEN_METEO,
    start: datetime = D - 48 * HOUR,
    n: int = 144,
    snow: float = 0.0,
    base: float = -5.0,
    as_of: datetime = SEVEN,
) -> Hours:
    at = [start + HOUR * i for i in range(n)]
    return Hours(
        source=source,
        as_of=as_of,
        snow_cm=dict.fromkeys(at, snow),
        summit_c=dict.fromkeys(at, -10.0),
        base_c=dict.fromkeys(at, base),
        wind_ms=dict.fromkeys(at, 3.0),
    )


@pytest.mark.parametrize(("hour", "day"), [(0, 20), (6, 20), (15, 20), (16, 21), (23, 21)])
def test_from_four_in_the_afternoon_it_is_the_next_ski_day(hour: int, day: int) -> None:
    assert ski_day_of(D + hour * HOUR) == date(2027, 1, day)


def test_snow_overnight_and_by_day_are_summed_apart_at_the_exact_hours() -> None:
    h = hours()
    # one centimetre in the last hour before each border and two in the first after it
    for border, before, after in ((-8, 100.0, 1.0), (6, 2.0, 4.0), (16, 8.0, 100.0)):
        h.snow_cm[D + border * HOUR - HOUR] = before
        h.snow_cm[D + border * HOUR] = after
    today = build_ski_days("happo-one", [h], SEVEN).days[0]
    assert today.date == date(2027, 1, 20)
    assert (today.overnight.start, today.overnight.end) == (D - 8 * HOUR, D + 6 * HOUR)
    assert today.overnight.snow_cm == 3.0  # 1 + 2, not the 100 before 16:00
    assert today.daytime.snow_cm == 12.0  # 4 + 8


def test_a_missing_hour_makes_the_sum_unknown_not_smaller() -> None:
    h = hours(snow=1)
    del h.snow_cm[D + 3 * HOUR]
    today = build_ski_days("happo-one", [h], SEVEN).days[0]
    assert today.overnight.snow_cm is None
    assert today.overnight.source is None
    assert today.daytime.snow_cm == 10


def test_one_provider_answers_for_a_whole_segment() -> None:
    """Weathernews starts at the current hour: the running day is the model's, whole."""
    news = hours(WEATHERNEWS, start=SEVEN, n=72, snow=2)
    today, tomorrow, _ = build_ski_days("happo-one", [news, hours(snow=1)], SEVEN).days
    assert (today.daytime.source, today.daytime.snow_cm) == (OPEN_METEO, 10)
    assert (tomorrow.overnight.source, tomorrow.overnight.snow_cm) == (WEATHERNEWS, 28)
    assert (tomorrow.daytime.source, tomorrow.daytime.snow_cm) == (WEATHERNEWS, 20)


def test_a_part_gives_each_forecast_that_covers_it_apart() -> None:
    """Two forecasts can differ by half: both are given, the preferred one first."""
    news = hours(WEATHERNEWS, start=SEVEN, n=72, snow=2)
    model = hours(snow=1, as_of=SEVEN - HOUR)
    today, tomorrow, _ = build_ski_days("happo-one", [news, model], SEVEN).days
    assert [(e.source, e.snow_cm, e.as_of) for e in tomorrow.daytime.estimates] == [
        (WEATHERNEWS, 20, SEVEN),
        (OPEN_METEO, 10, SEVEN - HOUR),
    ]
    # Weathernews starts at seven, so it has no whole daytime of today to give
    assert [e.source for e in today.daytime.estimates] == [OPEN_METEO]


def test_a_night_under_way_also_says_what_is_still_to_come() -> None:
    """GALA at 20:00 on 2026-12-29: 21.1 cm for the night, over hours that made 41.9."""
    eight = D - 4 * HOUR
    news = hours(WEATHERNEWS, start=eight, n=72, snow=4.19)
    model = hours(snow=1.5)
    got = build_ski_days("gala", [news, model], eight + timedelta(minutes=40))
    night = got.days[0].overnight
    assert (night.source, night.snow_cm) == (OPEN_METEO, 21)  # all of it, still one forecast's
    assert night.ahead is not None
    assert night.ahead.start == eight
    assert [(e.source, e.snow_cm) for e in night.ahead.estimates] == [
        (WEATHERNEWS, 41.9),
        (OPEN_METEO, 15),
    ]
    shown = sum(h.snow_cm or 0 for h in got.hours if h.at < night.end)
    assert night.ahead.estimates[0].snow_cm == round(shown, 1)
    assert got.days[0].daytime.ahead is None  # not begun: its sum is all ahead


@pytest.mark.parametrize(
    ("hour", "night", "day"), [(-8, None, None), (5, 5, None), (6, None, None), (15, None, 15)]
)
def test_only_a_part_under_way_has_an_ahead(hour: int, night: int | None, day: int | None) -> None:
    today = build_ski_days("x", [hours(snow=1)], D + hour * HOUR).days[0]
    got = [s.ahead and s.ahead.start for s in (today.overnight, today.daytime)]
    assert got == [None if h is None else D + h * HOUR for h in (night, day)]


def test_an_hour_missing_ahead_leaves_that_forecast_out() -> None:
    news = hours(WEATHERNEWS, start=D, n=72, snow=2)
    del news.snow_cm[D + 3 * HOUR]
    ahead = build_ski_days("x", [news, hours(snow=1)], D).days[0].overnight.ahead
    assert ahead is not None
    assert [e.source for e in ahead.estimates] == [OPEN_METEO]


def test_a_part_no_forecast_covers_has_no_estimates() -> None:
    h = hours(snow=1)
    del h.snow_cm[D + 3 * HOUR]
    assert build_ski_days("happo-one", [h], SEVEN).days[0].overnight.estimates == []


def test_each_part_says_when_its_own_source_was_read() -> None:
    """A model run saved hours ago, beside a fresh forecast, keeps its own time."""
    news = hours(WEATHERNEWS, start=SEVEN, n=72)
    saved = hours(as_of=SEVEN - 5 * HOUR)
    got = build_ski_days("happo-one", [news, saved], SEVEN)
    assert got.days[0].overnight.as_of == SEVEN - 5 * HOUR
    assert got.days[1].overnight.as_of == SEVEN
    assert got.hours_as_of == SEVEN
    assert build_ski_days("happo-one", [saved], SEVEN).hours_as_of == SEVEN - 5 * HOUR


def test_strong_wind_looks_only_at_daytime_hours_still_ahead() -> None:
    h = hours()
    h.wind_ms[D + 6 * HOUR] = 20  # over by 07:00
    h.wind_ms[D + 18 * HOUR] = 20  # after the lifts
    assert build_ski_days("x", [h], SEVEN).days[0].flags == []
    h.wind_ms[D + 13 * HOUR] = 15
    today = build_ski_days("x", [h], SEVEN).days[0]
    assert (today.flags, today.wind_max_ms) == (["strong_wind"], 15)


def test_no_wind_forecast_is_unknown_not_calm() -> None:
    h = hours()
    h.wind_ms.clear()
    assert build_ski_days("x", [h], SEVEN).days[0].wind_max_ms is None


def test_night_freeze_needs_a_thaw_the_day_before() -> None:
    always_cold = hours(base=-5)
    assert build_ski_days("x", [always_cold], SEVEN).days[0].flags == []
    thawed = hours(base=-5)
    thawed.base_c[D - 11 * HOUR] = 4  # 13:00 yesterday
    assert build_ski_days("x", [thawed], SEVEN).days[0].flags == ["night_freeze"]


def test_day_thaw_is_above_freezing_at_the_foot() -> None:
    h = hours(base=-1)
    h.base_c[D + 12 * HOUR] = 0
    assert build_ski_days("x", [h], SEVEN).days[0].flags == []
    h.base_c[D + 12 * HOUR] = 1
    assert build_ski_days("x", [h], SEVEN).days[0].flags == ["day_thaw"]


def test_open_meteo_stamps_an_hour_by_its_end() -> None:
    times = [D, D + HOUR]
    s = HourlySeries(times, [1.0, None], [None, None], [-3.0, -4.0])
    h = from_open_meteo(base=s, summit=s, as_of=D)
    assert h.snow_cm == {D - HOUR: 1.0}  # fell 23:00-00:00; the missing hour stays missing
    assert h.summit_c == {D: -3.0, D + HOUR: -4.0}


def test_the_recorded_forecast_fills_the_hourly_strip() -> None:
    now = datetime(2026, 12, 22, 15, 30, tzinfo=JST)
    raw = json.loads((FIXTURES / "weathernews" / "fcst_v2_happo.json").read_text())
    fcst = parse_spot_fcst(raw, now)
    assert fcst is not None
    got = build_ski_days("happo-one", [from_weathernews(fcst, now)], now)
    first = got.hours[0]
    assert (first.at.hour, first.temp_c, first.snow_cm, first.wind_ms) == (15, -2, 0, 0)
    assert first.weather_code == 100
    assert (len(got.hours), got.hours_source) == (24, WEATHERNEWS)
    # 30 hours of forecast from 15:00 cover tonight, not the day already under way
    assert got.days[0].daytime.source is None
    assert got.days[1].overnight.source == WEATHERNEWS


# --- the endpoint -----------------------------------------------------------------

MODEL_NOW = datetime(2026, 1, 12, 7, 10, tzinfo=JST)  # inside the Open-Meteo fixture


@pytest.fixture
def api() -> Iterator[TestClient]:
    series = parse_hourly(json.loads((FIXTURES / "openmeteo" / "winter_week.json").read_text()))

    def fetch(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        return series

    app.dependency_overrides[get_hourly_fetcher] = lambda: fetch
    app.dependency_overrides[get_now] = lambda: MODEL_NOW
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_every_resort_gets_three_ski_days_with_a_named_source(api: TestClient) -> None:
    r = api.get("/api/snow/ski-days")
    body = r.json()
    assert len(body) == 10
    happo = next(d for d in body if d["resortId"] == "happo-one")
    assert [d["date"] for d in happo["days"]] == ["2026-01-12", "2026-01-13", "2026-01-14"]
    assert happo["days"][0]["overnight"]["snowCm"] > 0
    assert happo["days"][0]["overnight"]["source"] == OPEN_METEO
    assert "s-maxage" in r.headers["cache-control"]


def test_with_the_model_down_and_no_forecast_it_is_an_error_not_an_empty_day(
    api: TestClient,
) -> None:
    def down(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        raise UpstreamError("open-meteo", "timeout")

    app.dependency_overrides[get_hourly_fetcher] = lambda: down
    assert api.get("/api/snow/ski-days").status_code == 502


def test_with_the_model_down_a_forecast_still_answers(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        raise UpstreamError("open-meteo", "timeout")

    now = datetime(2026, 12, 22, 15, 30, tzinfo=JST)
    raw = json.loads((FIXTURES / "weathernews" / "fcst_v2_happo.json").read_text())
    reported = {"happo-one": ReportedSnow(None, parse_spot_fcst(raw, now))}

    def fetch_reported(_now: datetime) -> dict[str, ReportedSnow]:
        return reported

    monkeypatch.setattr(snow_router, "fetch_reported", fetch_reported)
    app.dependency_overrides[get_hourly_fetcher] = lambda: down
    app.dependency_overrides[get_now] = lambda: now
    body = {d["resortId"]: d for d in api.get("/api/snow/ski-days").json()}
    assert body["happo-one"]["hoursSource"] == WEATHERNEWS
    assert body["goryu"]["hours"] == []
    assert body["goryu"]["days"][0]["daytime"]["snowCm"] is None


def test_each_hour_says_where_the_sun_is_halfway_through_it() -> None:
    got = build_ski_days("happo-one", [hours()], SEVEN).hours
    assert [h.sun for h in got] == [sun_at(h.at + HOUR / 2, *VALLEY) for h in got]
    assert got[0].sun.altitude_deg > 0 > got[12].sun.altitude_deg  # 07:30 and 19:30


def test_profile_keeps_model_time_and_does_not_replace_weathernews() -> None:
    data = {
        "hourly": {
            "time": ["2027-01-20T07:00", "2027-01-20T08:00", "2027-01-20T09:00"],
            "temperature_2m": [5, 5, 5],
            "snowfall": [0, 0, 0],
            "snow_depth": [None] * 3,
            "freezing_level_height": [0, 1250, None],
            "rain": [1, 0, 0],
            "showers": [0, 0, 0.1],
        }
    }
    [series] = parse_hourly(data)
    model = from_open_meteo(series, series, D)
    primary = hours(WEATHERNEWS)
    result = build_ski_days("happo-one", [primary, model], SEVEN)
    assert result.hours_source == WEATHERNEWS
    forecast = result.profile_forecast
    assert forecast and forecast.source == OPEN_METEO and forecast.as_of == D
    assert len(forecast.hours) == 24
    assert [(h.freezing_m, h.rain_likely) for h in forecast.hours[:3]] == [
        (0, False),
        (1250, True),
        (None, None),
    ]
    assert build_ski_days("happo-one", [primary], SEVEN).profile_forecast is None


def test_showers_in_a_freezing_hour_are_snow_not_rain() -> None:
    """The model counts snow showers among its showers: Kiroro had them at -10 degrees."""
    data = {
        "hourly": {
            "time": [f"2026-12-22T{h:02}:00" for h in range(7, 12)],
            "temperature_2m": [-10.6, -0.2, 0.0, -0.3, None],
            "snowfall": [0, 0.63, 0, 0, 0],
            "snow_depth": [None] * 5,
            "freezing_level_height": [-280, 340, 430, 400, None],
            "rain": [0, 0, 2.3, 0, 0],
            "showers": [0, 0.5, 0, 0.4, 0.4],
        }
    }
    [series] = parse_hourly(data)
    rain = from_open_meteo(series, series, D).rain_likely
    # rain by 0.0 degrees, showers while it cooled from there, and showers with no temperature known
    assert [rain[h] for h in sorted(rain)][1:] == [False, True, True, True]


def test_open_meteo_supplies_hourly_wind_direction_weather_code_and_strong_wind() -> None:
    from hakuba_api.snow.ski_day import wmo_to_weather_code

    assert [wmo_to_weather_code(c) for c in (0, 1, 2, 3, 45, 51, 61, 71, 80, 85, 95, 999)] == [
        100,
        101,
        101,
        200,
        200,
        300,
        300,
        400,
        300,
        400,
        300,
        None,
    ]
    start = datetime(2026, 12, 22, 7, tzinfo=JST)
    n = 24
    data = {
        "hourly": {
            "time": [(start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:00") for i in range(n)],
            "temperature_2m": [-6.0] * n,
            "snowfall": [0.5] * n,
            "snow_depth": [0.8] * n,
            "wind_speed_10m": [16.2] + [4.0] * (n - 1),
            "wind_direction_10m": [270.0] + [180.0] * (n - 1),
            "weather_code": [73, 0, 2, 3, 61] + [71] * (n - 5),
        }
    }
    [series] = parse_hourly(data)
    model = from_open_meteo(series, series, start)
    result = build_ski_days("aibetsu-family-ski-area", [model], start)
    assert result.hours_source == OPEN_METEO
    assert [(h.wind_ms, h.weather_code) for h in result.hours[:5]] == [
        (16.2, 400),
        (4.0, 100),
        (4.0, 101),
        (4.0, 200),
        (4.0, 300),
    ]
    assert model.wind_from[start] == 270.0
    assert result.days[0].wind_max_ms == 16.2
    assert "strong_wind" in result.days[0].flags
