from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import TypeAdapter

from hakuba_api.cache_keys import cache_control
from hakuba_api.catalog import STATIC_CACHE
from hakuba_api.common import JST
from hakuba_api.japan import snow
from hakuba_api.japan.catalog import (
    JapanResort,
    load_japan_lines,
    load_japan_resorts,
    resorts_by_id,
)
from hakuba_api.skiruns.models import SkiLines
from hakuba_api.snow.router import HourlyFetcher, get_hourly_fetcher, get_now, slot_of
from hakuba_api.terrain.profile import ElevationProfile, Stated, profile_of, ski_lifts

router = APIRouter(prefix="/api/japan")

MAPPED = "Elevations from OpenSkiMap"

INCOMPLETE_S = 60  # an answer a provider is missing from is asked again soon
WAITING_S = 2  # one a provider is only late for: the page asks again after WAIT_MS (api.ts)


def _until_slot_ends(now: datetime) -> str:
    left = slot_of(now) + timedelta(minutes=30) - now.astimezone(JST)
    return cache_control("http:snow", max(INCOMPLETE_S, int(left.total_seconds())))


_japan_resorts_adapter = TypeAdapter(list[JapanResort])
_japan_resorts_json_cache: tuple[int, bytes, frozenset[str]] | None = None
_japan_lines_json_cache: dict[str, tuple[int, bytes]] = {}


def _japan_resorts_state() -> tuple[bytes, frozenset[str]]:
    global _japan_resorts_json_cache
    resorts = load_japan_resorts()
    key = id(resorts)
    if _japan_resorts_json_cache is not None and _japan_resorts_json_cache[0] == key:
        return _japan_resorts_json_cache[1], _japan_resorts_json_cache[2]
    data = _japan_resorts_adapter.dump_json(resorts, by_alias=True)
    prefs = frozenset(r.prefecture.code for r in resorts)
    _japan_resorts_json_cache = (key, data, prefs)
    return data, prefs


@router.get("/resorts", response_model=list[JapanResort], response_model_by_alias=True)
def japan_resorts() -> Response:
    """Every operating ski resort in Japan outside Hakuba Valley (SPEC-japan-resorts)."""
    data, _ = _japan_resorts_state()
    return Response(
        content=data,
        media_type="application/json",
        headers={"Cache-Control": STATIC_CACHE},
    )


@router.get("/ski-lines/{prefecture}", response_model=SkiLines, response_model_by_alias=True)
def japan_ski_lines(prefecture: str) -> Response:
    """The runs and lifts of one prefecture (`JP-01`), as GeoJSON. By prefecture, because the
    whole country in one answer is 4.4 MB and Vercel cuts off at 4.5."""
    _, prefs = _japan_resorts_state()
    if prefecture not in prefs:
        raise HTTPException(404, "no resort in this prefecture")
    lines = load_japan_lines(prefecture)
    key = id(lines)
    cached = _japan_lines_json_cache.get(prefecture)
    if cached is not None and cached[0] == key:
        data = cached[1]
    else:
        data = lines.model_dump_json(by_alias=True).encode()
        _japan_lines_json_cache[prefecture] = (key, data)
    return Response(
        content=data,
        media_type="application/json",
        headers={"Cache-Control": STATIC_CACHE},
    )


@router.get("/snow", response_model=snow.JapanSnow, response_model_by_alias=True)
def japan_snow(response: Response, now: Annotated[datetime, Depends(get_now)]) -> snow.JapanSnow:
    """Reported depth and status of every resort on Weathernews' list."""
    found = snow.reported(now)
    response.headers["Cache-Control"] = _until_slot_ends(now)
    return found


@router.get(
    "/resorts/{resort_id}/forecast",
    response_model=snow.JapanForecast,
    response_model_by_alias=True,
)
def japan_forecast(
    resort_id: str,
    response: Response,
    fetch: Annotated[HourlyFetcher, Depends(get_hourly_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
) -> snow.JapanForecast:
    """The three ski days and the next 24 hours of one resort, asked for when it is opened."""
    resort = resorts_by_id().get(resort_id)
    if resort is None:
        raise HTTPException(404, "unknown resort")
    if "no_terrain" in resort.flags:
        raise HTTPException(404, "no forecast for this resort")
    days, complete = snow.forecast(resort, fetch, now)
    response.headers["Cache-Control"] = (
        _until_slot_ends(now)
        if complete
        else cache_control("http:snow", WAITING_S if days.waiting else INCOMPLETE_S)
    )
    return days


@router.get(
    "/resorts/{resort_id}/profile",
    response_model=ElevationProfile | None,
    response_model_by_alias=True,
)
def japan_profile(resort_id: str, response: Response) -> ElevationProfile | None:
    """The resort's side view, as /api/elevation-profiles has Hakuba's; null where no ski lift
    is mapped."""
    resort = resorts_by_id().get(resort_id)
    if resort is None:
        raise HTTPException(404, "unknown resort")
    lifts = ski_lifts(resort.id, load_japan_lines(resort.prefecture.code))
    stated = Stated(resort.base_elevation_m, resort.top_elevation_m, MAPPED)
    found = profile_of(resort.id, lifts, stated)
    # the ground doesn't change; a straight stand-in is replaced soon after the tiles are back
    keep = 60 if found and found.shape == "straight" else 86_400
    response.headers["Cache-Control"] = cache_control("http:elevation", keep)
    return found
