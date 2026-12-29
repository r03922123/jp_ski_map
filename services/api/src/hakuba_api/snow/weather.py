"""Live resort weather, snow quality, and radar tile endpoint (/api/weather)."""

import logging
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends

from hakuba_api.common import ApiModel, TtlCache, UpstreamError
from hakuba_api.snow.models import SnowReport, Surface, SurfaceReport, surface_of
from hakuba_api.snow.report import headline_depth_cm
from hakuba_api.snow.reported import HAKUBA_SOURCES, ResortSourceIds
from hakuba_api.snow.router import get_now, get_snow_by_resort
from hakuba_api.snow.surfsnow import fetch_snow_quality, translate_snow_quality
from hakuba_api.snow.weathernews import fetch_ameyuki_radar, fetch_spot_fcst, fetch_spot_obs


class ResortWeather(ApiModel):
    resort_id: str
    as_of: datetime
    is_open: bool | None
    status_text: str | None
    snow_depth_cm: int | None
    snow_quality: str | None
    headline: str | None
    summit_temp_c: float | None
    base_temp_c: float | None
    wind_speed_ms: float | None
    wind_dir_deg: float | None
    snowfall_next24h_cm: float | None
    weather_code: int | None
    surface_report: SurfaceReport | None = None
    surface: Surface | None = None
    surface_source: str | None = None


class RadarLayer(ApiModel):
    tile_url_template: str
    max_zoom: int
    observed_at: datetime


class WeatherSnapshot(ApiModel):
    as_of: datetime
    radar: RadarLayer | None
    resorts: list[ResortWeather]


router = APIRouter(prefix="/api")

SnapshotFetcher = Callable[[datetime], WeatherSnapshot]
SnowByResort = Callable[[], dict[str, SnowReport]]

_cache = TtlCache[str, WeatherSnapshot]("snow:weather")
_fetching = threading.Lock()


def clear_weather_cache() -> None:
    _cache.clear()


def _fetch_one(src: ResortSourceIds, now: datetime) -> ResortWeather:
    with httpx.Client() as client:
        obs = fetch_spot_obs(src.weathernews_spot_id, client)
        fcst = fetch_spot_fcst(src.weathernews_spot_id, client, now)
        quality = fetch_snow_quality(src.surfsnow_id, client, has_jsg_en=src.has_jsg_en)
    return ResortWeather(
        resort_id=src.resort_id,
        as_of=now,
        is_open=obs.is_open if obs else None,
        status_text=obs.status_text if obs else None,
        snow_depth_cm=None,  # filled from the snow module by `with_snow`
        snow_quality=translate_snow_quality(quality.text) if quality else None,
        surface_report=quality,
        headline=obs.headline if obs else None,
        summit_temp_c=None,
        base_temp_c=None,
        wind_speed_ms=fcst.wind_speed_ms if fcst else None,
        wind_dir_deg=fcst.wind_dir_deg if fcst else None,
        snowfall_next24h_cm=None,
        weather_code=fcst.weather_code if fcst else None,
    )


def fetch_weather_snapshot(now: datetime) -> WeatherSnapshot:
    with ThreadPoolExecutor(max_workers=6) as pool:
        resort_futures = [pool.submit(_fetch_one, src, now) for src in HAKUBA_SOURCES]
        with httpx.Client() as client:
            radar_raw = fetch_ameyuki_radar(client)
        resorts = [f.result() for f in resort_futures]

    radar = (
        RadarLayer(
            tile_url_template=radar_raw.tile_url_template,
            max_zoom=radar_raw.max_zoom,
            observed_at=radar_raw.observed_at,
        )
        if radar_raw is not None
        else None
    )
    return WeatherSnapshot(as_of=now, radar=radar, resorts=resorts)


def get_weather_fetcher() -> SnapshotFetcher:
    return fetch_weather_snapshot


def get_weather_snow() -> SnowByResort:
    return get_snow_by_resort


def with_snow(snapshot: WeatherSnapshot, snow: dict[str, SnowReport]) -> WeatherSnapshot:
    """Depth, new snow and temperatures as `get_snow` composed them, so this answer can't
    disagree with the list or the resort card. No report shows None ("—")."""
    resorts: list[ResortWeather] = []
    for w in snapshot.resorts:
        rep = snow.get(w.resort_id)
        # Unknown words still count as a report. Never pair them with another page's chip.
        report = w.surface_report or (rep.surface_report if rep else None)
        surface = surface_of(translate_snow_quality(report.text)) if report else None
        resorts.append(
            w.model_copy(
                update={
                    "snow_depth_cm": headline_depth_cm(rep.depth_cm) if rep else None,
                    "summit_temp_c": rep.temp_c.summit_now if rep else None,
                    "base_temp_c": rep.temp_c.base_now if rep else None,
                    "snowfall_next24h_cm": rep.new_snow_cm.next24h if rep else None,
                    "surface": surface,
                    "surface_source": report.source if report else None,
                    "surface_report": report,
                }
            )
        )
    return snapshot.model_copy(update={"resorts": resorts})


@router.get("/weather", response_model=WeatherSnapshot, response_model_by_alias=True)
def get_weather(
    fetch: Annotated[SnapshotFetcher, Depends(get_weather_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
    snow: Annotated[SnowByResort, Depends(get_weather_snow)],
) -> WeatherSnapshot:
    return with_snow(_weathernews_snapshot(fetch, now), snow())


def _weathernews_snapshot(fetch: SnapshotFetcher, now: datetime) -> WeatherSnapshot:
    # 15-minute bucket key
    bucket = now.minute // 15
    key = f"{now:%Y-%m-%dT%H}:{bucket}|{id(fetch)}"
    if (cached := _cache.get(key)) is not None:
        return cached
    with _fetching:
        if (cached := _cache.get(key)) is not None:
            return cached
        snapshot = fetch(now)
        # Check the live feeds before mixing in snow. A model temperature alone
        # cannot make an otherwise empty snapshot good for a quarter hour.
        if snapshot.radar is None and not any(
            value is not None
            for row in snapshot.resorts
            for value in (
                row.is_open,
                row.status_text,
                row.headline,
                row.snow_quality,
                row.wind_speed_ms,
                row.wind_dir_deg,
                row.weather_code,
            )
        ):
            logging.getLogger(__name__).error("All weather feeds unavailable")
            raise UpstreamError("weather", "all weather feeds unavailable")
        _cache.set(key, snapshot)
        return snapshot
