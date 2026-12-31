import threading
from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Any

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from hakuba_api.common import JST, UpstreamError
from hakuba_api.japan import snow
from hakuba_api.japan.snow import SPOT_LIST_URL, parse_spot_list
from hakuba_api.main import app
from hakuba_api.snow.openmeteo import HourlySeries, Point
from hakuba_api.snow.router import get_hourly_fetcher, get_now
from hakuba_api.snow.ski_day import OPEN_METEO, WEATHERNEWS
from hakuba_api.snow.weathernews import FCST_V2_URL

api = TestClient(app)
NOW = datetime(2027, 1, 20, 7, 10, tzinfo=JST)
NOZAWA = "44807"


def row(spotid: str, rank: str, depth: str) -> dict[str, str]:
    return {"spotid": spotid, "rank_num": rank, "depth": depth, "lat": "36.9", "lon": "138.4"}


def series(points: list[Point]) -> list[HourlySeries]:
    start = NOW.replace(hour=0, minute=0) - timedelta(days=3)
    times = [start + timedelta(hours=i) for i in range(24 * 7)]
    return [
        HourlySeries(
            times=times,
            snowfall_cm=[1.0] * len(times),
            snow_depth_m=[1.0] * len(times),
            temperature_c=[-float(elevation) / 100] * len(times),
        )
        for _, _, elevation in points
    ]


@pytest.fixture(autouse=True)
def day() -> Iterator[None]:
    app.dependency_overrides[get_now] = lambda: NOW
    app.dependency_overrides[get_hourly_fetcher] = lambda: series
    yield
    app.dependency_overrides.clear()


def nozawa() -> dict[str, Any]:
    return next(r for r in api.get("/api/japan/resorts").json() if r["id"] == "nozawa-onsen")


def test_a_missing_depth_or_status_is_none_never_zero() -> None:
    rows = parse_spot_list([row("1", "1", "120"), row("2", "5", "999"), row("3", "4", "")])
    assert [(r.status, r.depth_cm) for r in rows] == [("open", 120), (None, None), ("closed", None)]


@pytest.mark.parametrize("data", [[], {"error": 1}, [{"spotid": "1"}], None])
def test_another_shape_is_refused(data: Any) -> None:
    with pytest.raises(ValueError, match="spot list"):
        parse_spot_list(data)


@respx.mock
def test_one_request_serves_the_country_for_the_half_hour() -> None:
    listed = respx.get(SPOT_LIST_URL).respond(
        json=[row("31603", "2", "150"), row("31605", "1", "270"), row("1", "1", "10")]
    )
    body = api.get("/api/japan/snow")
    assert api.get("/api/japan/snow").json() == body.json()
    assert listed.call_count == 1
    assert body.json() == {
        "source": "Reported depth (Weathernews)",
        "asOf": "2027-01-20T07:00:00+09:00",
        "resorts": [
            {
                "resortId": "niseko-united",
                "spots": [
                    {"spotId": "31603", "status": "mostly_open", "depthCm": 150},
                    {"spotId": "31604", "status": None, "depthCm": None},
                    {"spotId": "31605", "status": "open", "depthCm": 270},
                    {"spotId": "31618", "status": None, "depthCm": None},
                ],
            }
        ],
    }
    assert body.headers["cache-control"] == "public, max-age=0, s-maxage=1200"


@respx.mock
def test_an_outage_is_an_error_and_is_asked_again() -> None:
    respx.get(SPOT_LIST_URL).mock(
        side_effect=[httpx.ConnectError("down"), httpx.Response(200, json=[row("1", "1", "1")])]
    )
    down = api.get("/api/japan/snow")
    assert (down.status_code, down.json()["source"]) == (502, "weathernews")
    assert api.get("/api/japan/snow").status_code == 200


def forecast_file() -> dict[str, Any]:
    hours = [int(NOW.replace(minute=0).timestamp()) + 3600 * i for i in range(72)]
    srf = [{"tm": t, "AIRTMP": -5, "SNOW": 2, "WNDSPD": 4, "WNDDIR": 4, "WX": 400} for t in hours]
    return {"top_elev": 1650, "top_fcst": {"srf": srf}, "bottom_fcst": {"srf": srf}}


@respx.mock
def test_forecast_asks_weathernews_first_and_the_model_at_the_resorts_heights() -> None:
    spot = nozawa()["spots"][0]["id"]
    respx.get(FCST_V2_URL.format(spot_id=spot)).respond(json=forecast_file())
    asked: list[Point] = []

    def fetch(points: list[Point]) -> list[HourlySeries]:
        asked.extend(points)
        return series(points)

    app.dependency_overrides[get_hourly_fetcher] = lambda: fetch
    got = api.get("/api/japan/resorts/nozawa-onsen/forecast")
    body = got.json()
    assert body["hoursSource"] == WEATHERNEWS
    assert body["days"][1]["overnight"]["source"] == WEATHERNEWS
    assert body["days"][0]["daytime"]["source"] == OPEN_METEO  # already under way
    assert [e["source"] for e in body["days"][1]["overnight"]["estimates"]] == [
        WEATHERNEWS,
        OPEN_METEO,
    ]
    assert [p[2] for p in asked] == [nozawa()["baseElevationM"], nozawa()["topElevationM"]]
    assert got.headers["cache-control"] == "public, max-age=0, s-maxage=1200"


@respx.mock
def test_forecast_with_one_provider_down_is_kept_a_minute() -> None:
    spot = nozawa()["spots"][0]["id"]
    respx.get(FCST_V2_URL.format(spot_id=spot)).respond(500)
    got = api.get("/api/japan/resorts/nozawa-onsen/forecast")
    assert got.json()["hoursSource"] == OPEN_METEO
    assert got.headers["cache-control"] == "public, max-age=0, s-maxage=60"


@respx.mock
def test_forecast_with_every_provider_down_is_an_error() -> None:
    spot = nozawa()["spots"][0]["id"]
    respx.get(FCST_V2_URL.format(spot_id=spot)).respond(500)

    def down(_: list[Point]) -> list[HourlySeries]:
        raise UpstreamError("open-meteo", "down")

    app.dependency_overrides[get_hourly_fetcher] = lambda: down
    assert api.get("/api/japan/resorts/nozawa-onsen/forecast").status_code == 502


def test_a_resort_weathernews_does_not_list_has_the_models_forecast() -> None:
    body = api.get("/api/japan/resorts/mitsumata-area/forecast").json()
    assert body["hoursSource"] == OPEN_METEO


def test_forecast_for_an_unknown_resort_is_404() -> None:
    assert api.get("/api/japan/resorts/happo-one/forecast").status_code == 404


def test_forecast_for_an_indoor_resort_is_404() -> None:
    assert api.get("/api/japan/resorts/sayama-ski-area/forecast").status_code == 404


@respx.mock
def test_a_slow_model_does_not_hold_up_the_card(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(snow, "MODEL_WAIT_S", 0.05)
    spot = nozawa()["spots"][0]["id"]
    respx.get(FCST_V2_URL.format(spot_id=spot)).respond(json=forecast_file())
    asked: list[int] = []
    go, answered = threading.Event(), threading.Event()

    def slow(points: list[Point]) -> list[HourlySeries]:
        asked.append(1)
        assert go.wait(5)
        answered.set()
        return series(points)

    app.dependency_overrides[get_hourly_fetcher] = lambda: slow
    path = "/api/japan/resorts/nozawa-onsen/forecast"
    first = api.get(path)
    assert first.json()["waiting"] is True
    assert first.json()["hoursSource"] == WEATHERNEWS
    # under way before Weathernews' forecast starts: unknown, not 0
    assert first.json()["days"][0]["daytime"]["snowCm"] is None
    assert first.headers["cache-control"] == "public, max-age=0, s-maxage=2"
    go.set()
    assert answered.wait(5)
    monkeypatch.setattr(snow, "MODEL_WAIT_S", 5)
    second = api.get(path)
    assert second.json()["waiting"] is False
    assert second.json()["days"][0]["daytime"]["source"] == OPEN_METEO
    assert second.headers["cache-control"] == "public, max-age=0, s-maxage=1200"
    assert len(asked) == 1  # the late answer was kept


def test_a_model_that_is_down_is_replaced_by_its_last_answer_which_says_its_age() -> None:
    path = "/api/japan/resorts/mitsumata-area/forecast"
    up = [True]

    def fetch(points: list[Point]) -> list[HourlySeries]:
        if not up[0]:
            raise UpstreamError("open-meteo", "down")
        return series(points)

    app.dependency_overrides[get_hourly_fetcher] = lambda: fetch
    assert api.get(path).json()["hoursAsOf"] == "2027-01-20T07:00:00+09:00"
    up[0] = False
    app.dependency_overrides[get_now] = lambda: NOW + timedelta(hours=1)
    later = api.get(path)
    assert later.json()["hoursAsOf"] == "2027-01-20T07:00:00+09:00"
    assert later.json()["hours"][0]["at"] == "2027-01-20T08:00:00+09:00"
    assert later.headers["cache-control"] == "public, max-age=0, s-maxage=60"


@respx.mock
def test_snow_that_fell_already_is_the_models_and_the_wind_is_weathernews() -> None:
    spot = nozawa()["spots"][0]["id"]
    respx.get(FCST_V2_URL.format(spot_id=spot)).respond(json=forecast_file())
    body = api.get("/api/japan/resorts/nozawa-onsen/forecast").json()
    at = "2027-01-20T07:00:00+09:00"
    assert body["newSnow"] == {"source": OPEN_METEO, "snowCm": 24.0, "asOf": at}
    assert body["pastDays"] == [{"date": f"2027-01-{day}", "snowCm": 24.0} for day in (17, 18, 19)]
    assert (body["pastSource"], body["pastAsOf"]) == (OPEN_METEO, at)
    assert body["wind"] == {"speedMs": 4.0, "fromDeg": 90.0, "source": WEATHERNEWS, "asOf": at}
    assert body["baseTemp"] == {"tempC": -5.0, "source": WEATHERNEWS, "asOf": at}


@respx.mock
def test_without_the_model_past_snow_is_unknown_not_0() -> None:
    spot = nozawa()["spots"][0]["id"]
    respx.get(FCST_V2_URL.format(spot_id=spot)).respond(json=forecast_file())

    def down(_: list[Point]) -> list[HourlySeries]:
        raise UpstreamError("open-meteo", "down")

    app.dependency_overrides[get_hourly_fetcher] = lambda: down
    body = api.get("/api/japan/resorts/nozawa-onsen/forecast").json()
    assert (body["newSnow"], body["pastDays"], body["pastSource"]) == (None, [], None)


def test_an_hour_the_model_leaves_out_makes_its_day_unknown() -> None:
    def gap(points: list[Point]) -> list[HourlySeries]:
        got = series(points)
        for s in got:
            s.snowfall_cm[30] = None  # the 18th, 05:00 to 06:00
        return got

    app.dependency_overrides[get_hourly_fetcher] = lambda: gap
    body = api.get("/api/japan/resorts/mitsumata-area/forecast").json()
    assert [d["snowCm"] for d in body["pastDays"]] == [24.0, None, 24.0]
    assert body["newSnow"]["snowCm"] == 24.0
    assert body["wind"] is None  # nobody gives one there


def test_unmatched_resort_gets_open_meteo_wind_and_weather_code() -> None:
    def with_weather(points: list[Point]) -> list[HourlySeries]:
        got = series(points)
        for s in got:
            winds: list[float | None] = [6.5] * len(s.times)
            dirs: list[float | None] = [285.0] * len(s.times)
            codes: list[int | None] = [73] * len(s.times)
            s.wind_speed_ms = winds
            s.wind_direction_deg = dirs
            s.weather_code = codes
        return got

    app.dependency_overrides[get_hourly_fetcher] = lambda: with_weather
    body = api.get("/api/japan/resorts/aibetsu-family-ski-area/forecast").json()
    at = "2027-01-20T07:00:00+09:00"
    assert body["hoursSource"] == OPEN_METEO
    assert body["hours"][0]["windMs"] == 6.5
    assert body["hours"][0]["weatherCode"] == 400
    assert body["wind"] == {"speedMs": 6.5, "fromDeg": 285.0, "source": OPEN_METEO, "asOf": at}
