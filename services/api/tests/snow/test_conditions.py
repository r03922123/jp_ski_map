"""ResortSnow (snow/conditions.py): one producer, and every consumer shows its values."""

import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from hakuba_api.main import app
from hakuba_api.snow.compute import HourlySeries
from hakuba_api.snow.openmeteo import parse_hourly
from hakuba_api.snow.router import get_hourly_fetcher, get_now, get_snow
from hakuba_api.snow.weather_models import ResortWeather, WeatherSnapshot
from hakuba_api.snow.weather_router import (
    clear_weather_cache,
    get_weather_fetcher,
    get_weather_now,
    get_weather_snow,
)

JST = ZoneInfo("Asia/Tokyo")
FIXTURE = Path(__file__).parents[1] / "fixtures" / "openmeteo" / "winter_week.json"
NOW = datetime(2026, 1, 12, 7, 10, tzinfo=JST)
CONTRACT_KEYS = {
    "resortId",
    "baseDepthCm",
    "summitDepthCm",
    "newSnowCm",
    "temperatureC",
    "elevationM",
    "source",
    "asOf",
}
SOURCE_KEYS = {  # additive: where each quantity comes from
    "depthSource",
    "reportedDepthCm",
    "reportedDepthAt",
    "newSnowSource",
    "temperatureSource",
    "temperatureAsOf",
}


def _fixture_fetch() -> Any:
    series = parse_hourly(json.loads(FIXTURE.read_text()))

    def fetch(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        return series

    return fetch


def _weathernews_with_its_own_numbers(now: datetime) -> WeatherSnapshot:
    """A Weathernews snapshot whose depth and temperature disagree with Open-Meteo, as
    production's did on 2026-12-22 (Happo-One 70 cm on the map, 119 cm in the list)."""
    resorts = [
        ResortWeather(
            resort_id=rid,
            as_of=now,
            is_open=True,
            status_text=None,
            snow_depth_cm=70,
            snow_quality="Powder",
            headline=None,
            summit_temp_c=4.0,
            base_temp_c=9.0,
            wind_speed_ms=2.0,
            wind_dir_deg=0.0,
            snowfall_next24h_cm=99.0,
            weather_code=100,
        )
        for rid in ("happo-one", "goryu", "tsugaike", "hakuba47")
    ]
    return WeatherSnapshot(as_of=now, radar=None, resorts=resorts)


@pytest.fixture
def api() -> Any:
    fetch = _fixture_fetch()
    app.dependency_overrides[get_hourly_fetcher] = lambda: fetch
    app.dependency_overrides[get_now] = lambda: NOW
    app.dependency_overrides[get_weather_fetcher] = lambda: _weathernews_with_its_own_numbers
    app.dependency_overrides[get_weather_now] = lambda: NOW
    app.dependency_overrides[get_weather_snow] = lambda: (
        lambda: {r.resort_id: r for r in get_snow(fetch, NOW)}
    )
    clear_weather_cache()
    yield TestClient(app)
    app.dependency_overrides.clear()
    clear_weather_cache()


def test_every_resort_gets_exactly_the_contract_shape(api: TestClient) -> None:
    body = api.get("/api/snow/resorts").json()

    assert len(body) == 10
    assert all(set(r) == CONTRACT_KEYS | SOURCE_KEYS | {"lifts", "newSnowAsOf"} for r in body)
    happo = next(r for r in body if r["resortId"] == "happo-one")
    assert happo["source"] == "Open-Meteo model estimate"
    assert happo["depthSource"] == "model"
    assert happo["asOf"] == "2026-01-12T07:00:00+09:00"
    assert happo["elevationM"] == 1831
    assert isinstance(happo["temperatureC"], float)


def test_contract_values_are_the_snow_report_values(api: TestClient) -> None:
    reports = {r["resortId"]: r for r in api.get("/api/snow").json()}
    for s in api.get("/api/snow/resorts").json():
        rep = reports[s["resortId"]]
        assert s["summitDepthCm"] == rep["depthCm"]["summit"]
        assert s["baseDepthCm"] == rep["depthCm"]["base"]
        assert s["newSnowCm"] == rep["newSnowCm"]["past24h"]
        assert s["temperatureC"] == rep["tempC"]["summitNow"]


def test_map_weather_shows_the_contract_values(api: TestClient) -> None:
    snow = {s["resortId"]: s for s in api.get("/api/snow/resorts").json()}
    weather = api.get("/api/weather").json()

    for w in weather["resorts"]:
        s = snow[w["resortId"]]
        assert w["snowDepthCm"] == s["summitDepthCm"]
        assert w["summitTempC"] == s["temperatureC"]
        assert w["snowQuality"] == "Powder"  # what only Weathernews knows stays


def test_three_loads_in_the_window_are_identical_and_cdn_cacheable(api: TestClient) -> None:
    loads = [api.get("/api/snow/resorts") for _ in range(3)]

    assert loads[0].json() == loads[1].json() == loads[2].json()
    # 07:10 → the CDN may keep it until 07:30, when the resorts are read again
    assert loads[0].headers["cache-control"] == "public, max-age=0, s-maxage=1200"


def test_one_resort(api: TestClient) -> None:
    one = api.get("/api/snow/resorts/goryu")
    assert one.status_code == 200
    assert one.json()["resortId"] == "goryu"
    assert api.get("/api/snow/resorts/nowhere").status_code == 404


def test_missing_temperature_stays_null_never_zero() -> None:
    series = parse_hourly(json.loads(FIXTURE.read_text()))
    for s in series:
        s.temperature_c = [None] * len(s.temperature_c)

    def fetch(_points: list[tuple[float, float, int]]) -> list[HourlySeries]:
        return series

    app.dependency_overrides[get_hourly_fetcher] = lambda: fetch
    app.dependency_overrides[get_now] = lambda: NOW + timedelta(hours=1)
    try:
        body = TestClient(app).get("/api/snow/resorts").json()
    finally:
        app.dependency_overrides.clear()
    assert all(r["temperatureC"] is None for r in body)
