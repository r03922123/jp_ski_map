"""Live resort weather, snow quality, and radar tile endpoint (/api/weather)."""

import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends

from hakuba_api.common.cache import TtlCache
from hakuba_api.snow.compute import JST
from hakuba_api.snow.sources import HAKUBA_SOURCES, ResortSourceIds
from hakuba_api.snow.surfsnow import fetch_snow_quality
from hakuba_api.snow.weather_models import RadarLayer, ResortWeather, WeatherSnapshot
from hakuba_api.snow.weathernews import (
    fetch_ameyuki_radar,
    fetch_spot_fcst,
    fetch_spot_obs,
)

router = APIRouter(prefix="/api")

SnapshotFetcher = Callable[[datetime], WeatherSnapshot]

_cache = TtlCache[str, WeatherSnapshot](ttl_s=900)
_fetching = threading.Lock()


def clear_weather_cache() -> None:
    _cache.clear()


def _fetch_one(src: ResortSourceIds, now: datetime) -> ResortWeather:
    with httpx.Client() as client:
        obs = fetch_spot_obs(src.weathernews_spot_id, client)
        fcst = fetch_spot_fcst(src.weathernews_spot_id, client)
        quality = fetch_snow_quality(src.surfsnow_id, client, has_jsg_en=src.has_jsg_en)
    return ResortWeather(
        resort_id=src.resort_id,
        as_of=now,
        is_open=obs.is_open if obs else None,
        status_text=obs.status_text if obs else None,
        snow_depth_cm=obs.snow_depth_cm if obs else None,
        snow_quality=quality,
        headline=obs.headline if obs else None,
        summit_temp_c=fcst.summit_temp_c if fcst else None,
        base_temp_c=fcst.base_temp_c if fcst else None,
        wind_speed_ms=fcst.wind_speed_ms if fcst else None,
        wind_dir_deg=fcst.wind_dir_deg if fcst else None,
        snowfall_next24h_cm=fcst.snowfall_next24h_cm if fcst else None,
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


def get_weather_now() -> datetime:
    return datetime.now(JST)


@router.get("/weather", response_model=WeatherSnapshot, response_model_by_alias=True)
def get_weather(
    fetch: Annotated[SnapshotFetcher, Depends(get_weather_fetcher)],
    now: Annotated[datetime, Depends(get_weather_now)],
) -> WeatherSnapshot:
    # 15-minute bucket key
    bucket = now.minute // 15
    key = f"{now:%Y-%m-%dT%H}:{bucket}|{id(fetch)}"
    if (cached := _cache.get(key)) is not None:
        return cached
    with _fetching:
        if (cached := _cache.get(key)) is not None:
            return cached
        snapshot = fetch(now)
        _cache.set(key, snapshot)
        return snapshot
