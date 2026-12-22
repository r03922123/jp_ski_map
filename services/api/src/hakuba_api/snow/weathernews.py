"""Weathernews Ski JSON adapters (spotobs, fcst_v2, and ameyuki radar).

Its reported depth and temperature forecast reach users only through `snow.router.get_snow`,
so the map and the list can't disagree.
"""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, cast

import httpx

from hakuba_api.common.upstream import USER_AGENT
from hakuba_api.snow.compute import JST

SPOTOBS_URL = "https://site.weathernews.jp/site/ski/json/spotobs/{spot_id}.json"
FCST_V2_URL = "https://site.weathernews.jp/site/ski/json/fcst_v2/{spot_id}.json"
AMEYUKI_URL = "https://tile.weathernews.jp/json/ameyuki.json"


@dataclass(frozen=True)
class WeathernewsObs:
    snow_depth_cm: int | None
    status_text: str | None
    is_open: bool | None
    headline: str | None


@dataclass(frozen=True)
class WeathernewsFcst:
    summit_elevation_m: int | None
    summit_temps: dict[datetime, float]  # hourly °C by JST hour
    base_temps: dict[datetime, float]
    wind_speed_ms: float | None
    wind_dir_deg: float | None
    weather_code: int | None
    # summit, by JST hour, from the current one on
    summit_snow: dict[datetime, float] = field(default_factory=dict[datetime, float])  # cm
    summit_wind: dict[datetime, float] = field(default_factory=dict[datetime, float])  # m/s
    summit_weather: dict[datetime, int] = field(default_factory=dict[datetime, int])


@dataclass(frozen=True)
class WeathernewsRadar:
    tile_url_template: str
    max_zoom: int
    observed_at: datetime


def _as_dict(value: Any) -> dict[str, Any] | None:
    if isinstance(value, dict):
        return cast(dict[str, Any], value)
    return None


def _as_dict_list(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    return [cast(dict[str, Any], item) for item in cast(list[Any], value) if isinstance(item, dict)]


def _to_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value)
    if isinstance(value, str):
        stripped = value.strip()
        if stripped.lstrip("-").isdigit():
            return int(stripped)
    return None


def _to_float(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    return None


def _wnddir_to_deg(wnddir: Any) -> float | None:
    sector = _to_int(wnddir)
    if sector is None or sector < 1 or sector > 16:
        return None
    # Weathernews 16-point compass: 16 = N (0 deg), 4 = E (90 deg), 8 = S (180 deg)
    return (sector % 16) * 22.5


def parse_spot_obs(data: Any) -> WeathernewsObs | None:
    obj = _as_dict(data)
    if obj is None:
        return None
    rank_text = obj.get("rank_text")
    status_text = (
        str(rank_text).strip() if isinstance(rank_text, str) and rank_text.strip() else None
    )
    rank_num = _to_int(obj.get("rank_num"))
    # rank_num 1-3 = open/partial, 4+ or "滑走不可"/"準備中" = closed
    is_open: bool | None = None
    if rank_num is not None:
        is_open = rank_num in {1, 2, 3}
    elif status_text is not None:
        is_open = (
            "不可" not in status_text
            and "準備" not in status_text
            and "クローズ" not in status_text
        )
    hitokoto = obj.get("hitokoto")
    headline = str(hitokoto).strip() if isinstance(hitokoto, str) and hitokoto.strip() else None
    depth = _to_int(obj.get("depth"))
    return WeathernewsObs(
        # 999 is its "no report"
        snow_depth_cm=depth if depth is not None and 0 <= depth < 999 else None,
        status_text=status_text,
        is_open=is_open,
        headline=headline,
    )


def _hourly(rows: list[dict[str, Any]], key: str, low: float, high: float) -> dict[datetime, float]:
    """By timestamp, not position: the first row is not always the current hour. A value
    outside `low`..`high` is a sentinel (their -99, 999), not a reading."""
    values: dict[datetime, float] = {}
    for row in rows:
        tm, value = _to_int(row.get("tm")), _to_float(row.get(key))
        if tm is not None and value is not None and low <= value <= high:
            values[datetime.fromtimestamp(tm, tz=JST)] = value
    return values


def _hourly_temps(rows: list[dict[str, Any]]) -> dict[datetime, float]:
    return _hourly(rows, "AIRTMP", -60, 50)


def _hour_row(rows: list[dict[str, Any]], now: datetime) -> dict[str, Any]:
    hour = int(now.replace(minute=0, second=0, microsecond=0).timestamp())
    for row in rows:
        if _to_int(row.get("tm")) == hour:
            return row
    return {}


def parse_spot_fcst(data: Any, now: datetime) -> WeathernewsFcst | None:
    """The forecast, or None when it doesn't cover `now`: an old file is not a forecast."""
    obj = _as_dict(data)
    if obj is None:
        return None
    top_fcst = _as_dict(obj.get("top_fcst")) or {}
    top_srf = _as_dict_list(top_fcst.get("srf"))
    base_srf = _as_dict_list((_as_dict(obj.get("bottom_fcst")) or {}).get("srf"))
    top_now = _hour_row(top_srf, now)
    if not top_now:
        return None
    return WeathernewsFcst(
        summit_elevation_m=_to_int(obj.get("top_elev")),
        summit_temps=_hourly_temps(top_srf),
        base_temps=_hourly_temps(base_srf),
        wind_speed_ms=_to_float(top_now.get("WNDSPD")),
        wind_dir_deg=_wnddir_to_deg(top_now.get("WNDDIR")),
        weather_code=_to_int(top_now.get("WX")),
        summit_snow=_hourly(top_srf, "SNOW", 0, 50),
        summit_wind=_hourly(top_srf, "WNDSPD", 0, 80),
        summit_weather={t: int(v) for t, v in _hourly(top_srf, "WX", 1, 999).items()},
    )


def parse_ameyuki(data: Any) -> WeathernewsRadar | None:
    obj = _as_dict(data)
    if obj is None:
        return None
    obs = _as_dict_list(obj.get("observation"))
    if not obs:
        return None
    latest = obs[0]
    base_url = latest.get("d")
    tm = _to_int(latest.get("tm"))
    if not isinstance(base_url, str) or not base_url or tm is None:
        return None
    max_zoom = _to_int(obj.get("max_zoom")) or 9
    return WeathernewsRadar(
        tile_url_template=f"{base_url.rstrip('/')}/{{z}}/{{x}}/{{y}}.png",
        max_zoom=max_zoom,
        observed_at=datetime.fromtimestamp(tm, tz=JST),
    )


def fetch_spot_obs(spot_id: str, client: httpx.Client) -> WeathernewsObs | None:
    try:
        r = client.get(
            SPOTOBS_URL.format(spot_id=spot_id),
            headers={"User-Agent": USER_AGENT},
            timeout=10,
        )
        r.raise_for_status()
        return parse_spot_obs(r.json())
    except (httpx.HTTPError, ValueError):
        return None


def fetch_spot_fcst(spot_id: str, client: httpx.Client, now: datetime) -> WeathernewsFcst | None:
    # Their CDN sends this file without a max-age and can keep it for weeks: on 2026-12-22 it
    # still served the forecast of 2 December. A new address each half hour gets a new file.
    half_hour = now.replace(minute=now.minute // 30 * 30)
    try:
        r = client.get(
            FCST_V2_URL.format(spot_id=spot_id),
            params={"t": f"{half_hour:%Y%m%d%H%M}"},
            headers={"User-Agent": USER_AGENT},
            timeout=10,
        )
        r.raise_for_status()
        return parse_spot_fcst(r.json(), now)
    except (httpx.HTTPError, ValueError):
        return None


def fetch_ameyuki_radar(client: httpx.Client) -> WeathernewsRadar | None:
    try:
        r = client.get(AMEYUKI_URL, headers={"User-Agent": USER_AGENT}, timeout=10)
        r.raise_for_status()
        return parse_ameyuki(r.json())
    except (httpx.HTTPError, ValueError):
        return None
