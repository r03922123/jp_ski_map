"""Pydantic response models for live resort weather & radar (/api/weather)."""

from datetime import datetime

from hakuba_api.common.models import ApiModel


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


class RadarLayer(ApiModel):
    tile_url_template: str
    max_zoom: int
    observed_at: datetime


class WeatherSnapshot(ApiModel):
    as_of: datetime
    radar: RadarLayer | None
    resorts: list[ResortWeather]
