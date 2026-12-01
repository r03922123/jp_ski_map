"""Weathernews Ski JSON adapters (spotobs, fcst_v2, and ameyuki radar)."""

from dataclasses import dataclass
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
    summit_temp_c: float | None
    base_temp_c: float | None
    wind_speed_ms: float | None
    wind_dir_deg: float | None
    snowfall_next24h_cm: float | None
    weather_code: int | None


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
    depth = _to_int(obj.get("depth"))
    if depth is None:
        depth = _to_int(obj.get("snow_depth"))
    if depth is not None and depth >= 999:
        depth = None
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
    return WeathernewsObs(
        snow_depth_cm=depth,
        status_text=status_text,
        is_open=is_open,
        headline=headline,
    )


def parse_spot_fcst(data: Any) -> WeathernewsFcst | None:
    obj = _as_dict(data)
    if obj is None:
        return None
    top_fcst = _as_dict(obj.get("top_fcst")) or {}
    bot_fcst = _as_dict(obj.get("bottom_fcst")) or {}
    top_srf = _as_dict_list(top_fcst.get("srf"))
    bot_srf = _as_dict_list(bot_fcst.get("srf"))

    top_now: dict[str, Any] = top_srf[0] if top_srf else {}
    bot_now: dict[str, Any] = bot_srf[0] if bot_srf else {}

    snow_vals: list[float] = []
    for entry in top_srf[:24]:
        val = _to_float(entry.get("SNOW"))
        if val is not None:
            snow_vals.append(val)
    snow_24h = round(sum(snow_vals), 1) if snow_vals else None

    return WeathernewsFcst(
        summit_temp_c=_to_float(top_now.get("AIRTMP")),
        base_temp_c=_to_float(bot_now.get("AIRTMP")),
        wind_speed_ms=_to_float(top_now.get("WNDSPD")),
        wind_dir_deg=_wnddir_to_deg(top_now.get("WNDDIR")),
        snowfall_next24h_cm=snow_24h,
        weather_code=_to_int(top_now.get("WX")),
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


def fetch_spot_fcst(spot_id: str, client: httpx.Client) -> WeathernewsFcst | None:
    try:
        r = client.get(
            FCST_V2_URL.format(spot_id=spot_id),
            headers={"User-Agent": USER_AGENT},
            timeout=10,
        )
        r.raise_for_status()
        return parse_spot_fcst(r.json())
    except (httpx.HTTPError, ValueError):
        return None


def fetch_ameyuki_radar(client: httpx.Client) -> WeathernewsRadar | None:
    try:
        r = client.get(AMEYUKI_URL, headers={"User-Agent": USER_AGENT}, timeout=10)
        r.raise_for_status()
        return parse_ameyuki(r.json())
    except (httpx.HTTPError, ValueError):
        return None
