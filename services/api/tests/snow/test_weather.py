from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import respx
from fastapi.testclient import TestClient

from hakuba_api.main import app
from hakuba_api.snow.reported import HAKUBA_SOURCES
from hakuba_api.snow.surfsnow import fetch_snow_quality, parse_snow_quality, parse_snow_quality_en
from hakuba_api.snow.weather import (
    RadarLayer,
    ResortWeather,
    WeatherSnapshot,
    clear_weather_cache,
    get_now,
    get_weather_fetcher,
    get_weather_snow,
)
from hakuba_api.snow.weathernews import (
    AMEYUKI_URL,
    FCST_V2_URL,
    SPOTOBS_URL,
    fetch_ameyuki_radar,
    fetch_spot_fcst,
    fetch_spot_obs,
    parse_ameyuki,
    parse_spot_fcst,
    parse_spot_obs,
)

JST = ZoneInfo("Asia/Tokyo")
NOW = datetime(2026, 12, 2, 10, 0, tzinfo=JST)


def test_parse_snow_quality_open_and_closed() -> None:
    open_html = '<tr><td class="bottom">パウダー<br>スノー<h3>雪質</h3></td></tr>'
    closed_html = '<tr><td class="bottom">--<h3>雪質</h3></td></tr>'
    assert parse_snow_quality(open_html) == "パウダースノー"
    assert parse_snow_quality(closed_html) is None
    assert parse_snow_quality("<html>no table</html>") is None

    en_html = "<tr><td>Dry Snow<h3>Snow Quality</h3></td></tr>"
    en_closed = "<tr><td>--<h3>Snow Quality</h3></td></tr>"
    assert parse_snow_quality_en(en_html) == "Dry Snow"
    assert parse_snow_quality_en(en_closed) is None
    assert parse_snow_quality_en(en_html.replace("Dry Snow", "Dry<br>Snow")) == "Dry Snow"


def test_fetch_snow_quality_prefers_jsg_en_and_falls_back() -> None:
    with respx.mock(assert_all_called=False) as mock:
        mock.get("https://japan-skiguide.com/guide/htm/r0142ens.htm").respond(
            text="<td>Dry Snow<h3>Snow Quality</h3></td>"
        )
        mock.get("https://japan-skiguide.com/guide/htm/r0041ens.htm").respond(
            text="<td>--<h3>Snow Quality</h3></td>"
        )
        mock.get("https://surfsnow.jp/guide/htm/r0041s.htm").respond(
            text='<td class="bottom">圧雪<h3>雪質</h3></td>'
        )
        with httpx.Client() as client:
            guide = fetch_snow_quality("r0142", client, has_jsg_en=True)
            local = fetch_snow_quality("r0041", client, has_jsg_en=True)
            assert guide and (guide.text, guide.source) == (
                "Dry Snow",
                "Reported (Japan Ski Guide)",
            )
            assert local and (local.text, local.source) == ("圧雪", "Reported (SURF&SNOW)")


def test_surface_keeps_the_page_words_and_read_time_through_the_cache() -> None:
    clear_weather_cache()
    app.dependency_overrides[get_weather_snow] = lambda: dict
    app.dependency_overrides[get_now] = lambda: NOW
    try:
        with respx.mock() as mock:
            mock.get("https://japan-skiguide.com/guide/htm/r0041ens.htm").respond(
                text="<td>Dry Snow<h3>Snow Quality</h3></td>"
            )
            mock.get("https://surfsnow.jp/guide/htm/r0142s.htm").respond(
                text="<td>乾雪<h3>雪質</h3></td>"
            )
            mock.get("https://surfsnow.jp/guide/htm/r0061s.htm").respond(
                text="<td>粉雪<h3>雪質</h3></td>"
            )
            mock.route().respond(503)
            client = TestClient(app)
            start = datetime.now(JST)
            first = client.get("/api/weather").json()
            assert client.get("/api/weather").json() == first
    finally:
        app.dependency_overrides.clear()
        clear_weather_cache()

    rows = {r["resortId"]: r for r in first["resorts"]}
    for resort, provider, text, quality, expected_surface in [
        ("goryu", "Japan Ski Guide", "Dry Snow", "Dry Snow", None),
        ("happo-one", "SURF&SNOW", "乾雪", "Dry Snow", None),
        ("hakuba47", "SURF&SNOW", "粉雪", "Powder", "powder"),
    ]:
        row = rows[resort]
        assert row["surfaceSource"] == f"Reported ({provider})"
        assert row["snowQuality"] == quality and row["surface"] == expected_surface
        report = row["surfaceReport"]
        assert report["text"] == text and report["source"] == row["surfaceSource"]
        assert report["asOf"] is None
        assert start <= datetime.fromisoformat(report["fetchedAt"]) <= datetime.now(JST)
    assert rows["cortina"]["surfaceReport"] is None


def test_parse_spot_obs_open_and_sentinel() -> None:
    obs = parse_spot_obs(
        {
            "depth": 113,
            "rank_num": "3",
            "rank_text": "一部滑走可",
            "hitokoto": "パノラマゲレンデオープン！",
        }
    )
    assert obs is not None
    assert obs.snow_depth_cm == 113
    assert obs.is_open is True
    assert obs.status_text == "一部滑走可"
    assert obs.headline == "パノラマゲレンデオープン！"

    closed = parse_spot_obs({"depth": 999, "rank_num": "4", "rank_text": "滑走不可"})
    assert closed is not None
    assert closed.is_open is False
    assert closed.snow_depth_cm is None  # 999 is "no report", never a depth


def test_parse_spot_fcst_and_wind_dir() -> None:
    fcst = parse_spot_fcst(
        {
            "top_fcst": {
                "srf": [
                    {
                        "tm": int(NOW.timestamp()) // 3600 * 3600,
                        "AIRTMP": -4,
                        "WNDSPD": 3.5,
                        "WNDDIR": 16,
                        "SNOW": 1.2,
                        "WX": 400,
                    }
                ]
            },
            "bottom_fcst": {"srf": [{"AIRTMP": 2}]},
        },
        NOW,
    )
    assert fcst is not None
    assert fcst.summit_temps[NOW] == -4
    assert fcst.base_temps == {}  # a row without a time can't be matched to an hour
    assert fcst.wind_speed_ms == 3.5
    assert fcst.wind_dir_deg == 0.0
    assert fcst.weather_code == 400


def test_parse_ameyuki_radar() -> None:
    radar = parse_ameyuki(
        {
            "max_zoom": 9,
            "observation": [
                {
                    "tm": 1796150700,
                    "d": "https://tile.weathernews.jp/4/tile/rad_anl_ameyuki/2026/12/01/tiles",
                }
            ],
        }
    )
    assert radar is not None
    assert radar.max_zoom == 9
    assert radar.tile_url_template.endswith("/{z}/{x}/{y}.png")


def test_respx_fetchers_handle_success_and_http_error() -> None:
    with respx.mock(assert_all_called=False) as mock:
        mock.get(SPOTOBS_URL.format(spot_id="34810")).respond(
            json={"depth": 120, "rank_num": "1", "rank_text": "全面可"}
        )
        mock.get(FCST_V2_URL.format(spot_id="34810")).respond(status_code=503)
        mock.get(AMEYUKI_URL).respond(
            json={
                "max_zoom": 9,
                "observation": [{"tm": 1796150700, "d": "https://tile.weathernews.jp/x"}],
            }
        )
        mock.get("https://surfsnow.jp/guide/htm/r0142s.htm").respond(
            text='<td class="bottom">新雪<h3>雪質</h3></td>'
        )
        with httpx.Client() as client:
            obs = fetch_spot_obs("34810", client)
            fcst = fetch_spot_fcst("34810", client, NOW)
            radar = fetch_ameyuki_radar(client)
            quality = fetch_snow_quality("r0142", client)

    assert obs is not None and obs.is_open is True
    assert fcst is None
    assert radar is not None
    assert quality and quality.text == "新雪"


def test_weather_endpoint_caches_snapshot() -> None:
    clear_weather_cache()
    calls = 0

    def fake_fetch(now: datetime) -> WeatherSnapshot:
        nonlocal calls
        calls += 1
        return WeatherSnapshot(
            as_of=now,
            radar=RadarLayer(
                tile_url_template="https://tile.weathernews.jp/test/{z}/{x}/{y}.png",
                max_zoom=9,
                observed_at=now,
            ),
            resorts=[
                ResortWeather(
                    resort_id=s.resort_id,
                    as_of=now,
                    is_open=s.resort_id == "happo-one",
                    status_text="一部滑走可",
                    snow_depth_cm=113,
                    snow_quality="パウダースノー",
                    headline=None,
                    summit_temp_c=-4.0,
                    base_temp_c=4.0,
                    wind_speed_ms=2.0,
                    wind_dir_deg=270.0,
                    snowfall_next24h_cm=5.0,
                    weather_code=100,
                )
                for s in HAKUBA_SOURCES
            ],
        )

    app.dependency_overrides[get_weather_fetcher] = lambda: fake_fetch
    app.dependency_overrides[get_now] = lambda: NOW
    app.dependency_overrides[get_weather_snow] = lambda: dict
    try:
        client = TestClient(app)
        r1 = client.get("/api/weather")
        r2 = client.get("/api/weather")
    finally:
        app.dependency_overrides.clear()
        clear_weather_cache()

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert calls == 1
    body: dict[str, Any] = r1.json()
    assert len(body["resorts"]) == 10
    happo = next(r for r in body["resorts"] if r["resortId"] == "happo-one")
    # the fetcher's 113 cm and -4 °C are overwritten: no snow report → no data, not Weathernews
    assert happo["snowDepthCm"] is None
    assert happo["summitTempC"] is None
    assert happo["snowQuality"] == "パウダースノー"
    assert body["radar"]["maxZoom"] == 9


def test_no_weather_is_an_uncached_failure_until_a_feed_recovers() -> None:
    clear_weather_cache()
    app.dependency_overrides[get_weather_snow] = lambda: dict
    app.dependency_overrides[get_now] = lambda: NOW
    try:
        with respx.mock() as mock:
            obs = mock.get(SPOTOBS_URL.format(spot_id=HAKUBA_SOURCES[0].weathernews_spot_id))
            obs.respond(503)
            mock.route().mock(side_effect=httpx.ReadTimeout("down"))
            client = TestClient(app)
            failed = client.get("/api/weather")
            assert failed.status_code == 502
            assert failed.json()["code"] == "UPSTREAM_UNAVAILABLE"
            assert failed.headers["cache-control"] == "no-store"
            obs.respond(json={"rank_num": 4})
            assert client.get("/api/weather").status_code == 200
    finally:
        app.dependency_overrides.clear()
        clear_weather_cache()
