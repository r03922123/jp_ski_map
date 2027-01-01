import re
import unicodedata
from datetime import datetime
from functools import lru_cache
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from hakuba_api.bus import shapes as bus_shapes
from hakuba_api.bus.lines import LineStops, StopLines, line_stops, stop_lines
from hakuba_api.bus.models import (
    BusStop,
    SeasonSpan,
    Timetable,
    load_manifest_season,
    load_stops,
    load_timetables,
    stop_alias_map,
    stops_by_id,
)
from hakuba_api.bus.query import (
    BusResult,
    NightResult,
    PlaceBusResult,
    bus_options,
    bus_options_to_place,
    night_departures,
)
from hakuba_api.bus.runs import BusRuns, bus_runs
from hakuba_api.bus.season import official_season_span
from hakuba_api.bus.service_map import ServiceException, load_exceptions
from hakuba_api.cache_keys import cache_control
from hakuba_api.common import JST, PlausibleDateTime, parse_lat_lng
from hakuba_api.routing.client import ValhallaClient
from hakuba_api.routing.router import get_valhalla

router = APIRouter(prefix="/api/bus")

MAX_WALK_S = 20 * 60
FALLBACK_STOPS = 3


PLACE_WORDS = {"hakuba", "the", "白馬"}  # say nothing about which property it is
TYPE_WORDS = {
    "hotel",
    "pension",
    "lodge",
    "inn",
    "resort",
    "suites",
    "ホテル",
    "ペンション",
    "ロッジ",
}
_TOKEN_RE = re.compile(r"[a-z0-9]+|[^\x00-\x7f\s・/()（）]+")
_NON_ASCII_WORDS = tuple(w for w in (*PLACE_WORDS, *TYPE_WORDS) if not w.isascii())


@lru_cache(maxsize=512)
def _tokens(text: str, keep_place: bool = False) -> tuple[str, ...]:
    text = unicodedata.normalize("NFKC", text).lower()
    parts = _TOKEN_RE.findall(text)
    out: list[str] = []
    for part in parts:
        for word in _NON_ASCII_WORDS:  # split glued Japanese like 白馬東急ホテル
            if word in part:
                part = part.replace(word, f" {word} ")
        out += part.split()
    return tuple(t for t in out if keep_place or t not in PLACE_WORDS)


def _same_property(a_name: str, b_name: str) -> bool:
    """Same distinctive words, and type words of one side within the other's
    ('Hotel Cultured' ~ 'Cultured', 'Sierra Resort' ~ 'Sierra Resort Hotel', but
    'Highland Lodge' !~ 'Highland Hotel'). Names with no distinctive word at all
    ('Hotel Hakuba') must match exactly, so 'Kokoro Hotel Hakuba' doesn't."""
    a, b = _tokens(a_name), _tokens(b_name)
    a_core = tuple(t for t in a if t not in TYPE_WORDS)
    b_core = tuple(t for t in b if t not in TYPE_WORDS)
    if not a_core or not b_core:
        return _tokens(a_name, keep_place=True) == _tokens(b_name, keep_place=True)
    a_types, b_types = set(a) & TYPE_WORDS, set(b) & TYPE_WORDS
    return a_core == b_core and (a_types <= b_types or b_types <= a_types)


def stops_named(name: str, stops: list[BusStop]) -> set[str]:
    """The pickup stop that *is* this place (e.g. the hotel the user searched for)."""
    return {
        s.id
        for s in stops
        if any(_same_property(c, name) for c in [*s.aliases, s.name.en, s.name.ja or ""] if c)
    }


def _walks_near(
    place: str, param: str, valhalla: ValhallaClient, name: str | None
) -> dict[str, int]:
    """Walking seconds to stops within 20 min, else to the 3 nearest (located stops only).

    When the place's name matches a pickup stop (the user's hotel), that stop is walk 0 —
    exact even if the stop itself has no coordinates yet.
    """
    located = [(s.id, s.coord) for s in load_stops() if s.coord]
    cells = valhalla.matrix("walk", parse_lat_lng(place, param), located)
    reachable = sorted(
        (c for c in cells if c.duration_s is not None), key=lambda c: c.duration_s or 0
    )
    near = [c for c in reachable if (c.duration_s or 0) <= MAX_WALK_S]
    walks = {c.id: c.duration_s or 0 for c in (near or reachable[:FALLBACK_STOPS])}
    if name:
        for stop_id in stops_named(name, load_stops()):
            walks[stop_id] = 0
    return walks


def get_walks(
    origin: Annotated[str, Query(alias="from")],
    valhalla: Annotated[ValhallaClient, Depends(get_valhalla)],
    name: str | None = None,
) -> dict[str, int]:
    return _walks_near(origin, "from", valhalla, name)


def get_walks_to(
    to: str,
    valhalla: Annotated[ValhallaClient, Depends(get_valhalla)],
    to_name: Annotated[str | None, Query(alias="toName")] = None,
) -> dict[str, int]:
    return _walks_near(to, "to", valhalla, to_name)


def _newer_source(manifest_season: str | None, timetables: list[Timetable]) -> bool:
    """The operator's page names a season newer than anything reviewed here."""
    reviewed = [t.season for t in timetables if t.reviewed]
    return manifest_season is not None and (not reviewed or manifest_season > max(reviewed))


def when(at: datetime | None) -> datetime:
    return (at or datetime.now(JST)).astimezone(JST)


@router.get("/season", response_model=SeasonSpan | None, response_model_by_alias=True)
def get_bus_season(
    response: Response,
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
) -> SeasonSpan | None:
    response.headers["Cache-Control"] = cache_control("http:bus", 3600, browser=True)
    span = official_season_span(timetables)
    return SeasonSpan(start=span[0], end=span[1]) if span else None


@router.get("/options", response_model=BusResult, response_model_by_alias=True)
def get_bus_options(
    walks: Annotated[dict[str, int], Depends(get_walks)],
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    manifest_season: Annotated[str | None, Depends(load_manifest_season)],
    exceptions: Annotated[list[ServiceException], Depends(load_exceptions)],
    at: PlausibleDateTime | None = None,
    free_only: Annotated[bool, Query(alias="freeOnly")] = False,
) -> BusResult:
    stops = stops_by_id()
    alias = stop_alias_map()
    newer = _newer_source(manifest_season, timetables)
    return bus_options(
        walks,
        when(at),
        timetables,
        stops,
        alias,
        newer_source_pending=newer,
        free_only=free_only,
        exceptions=exceptions,
    )


@router.get("/to-place", response_model=PlaceBusResult, response_model_by_alias=True)
def get_bus_to_place(
    walks_from: Annotated[dict[str, int], Depends(get_walks)],
    walks_to: Annotated[dict[str, int], Depends(get_walks_to)],
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    manifest_season: Annotated[str | None, Depends(load_manifest_season)],
    exceptions: Annotated[list[ServiceException], Depends(load_exceptions)],
    at: PlausibleDateTime | None = None,
    free_only: Annotated[bool, Query(alias="freeOnly")] = False,
) -> PlaceBusResult:
    stops = stops_by_id()
    alias = stop_alias_map()
    newer = _newer_source(manifest_season, timetables)
    return bus_options_to_place(
        walks_from,
        walks_to,
        when(at),
        timetables,
        stops,
        alias,
        newer_source_pending=newer,
        free_only=free_only,
        exceptions=exceptions,
    )


@router.get("/night", response_model=NightResult, response_model_by_alias=True)
def get_night_bus(
    walks: Annotated[dict[str, int], Depends(get_walks)],
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    manifest_season: Annotated[str | None, Depends(load_manifest_season)],
    exceptions: Annotated[list[ServiceException], Depends(load_exceptions)],
    at: PlausibleDateTime | None = None,
) -> NightResult:
    stops = stops_by_id()
    alias = stop_alias_map()
    newer = _newer_source(manifest_season, timetables)
    return night_departures(
        walks,
        when(at),
        timetables,
        stops,
        alias,
        newer_source_pending=newer,
        exceptions=exceptions,
    )


@router.get("/stops/{stop_id}/lines", response_model=StopLines, response_model_by_alias=True)
def get_stop_lines(
    stop_id: str,
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    at: PlausibleDateTime | None = None,
) -> StopLines:
    stop = stops_by_id().get(stop_id)
    if stop is None:
        raise HTTPException(status_code=404, detail=f"unknown stop {stop_id!r}")
    return stop_lines(stop, when(at), timetables, stop_alias_map())


@router.get("/lines/{route_id}", response_model=LineStops, response_model_by_alias=True)
def get_line_stops(
    route_id: str,
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    at: PlausibleDateTime | None = None,
) -> LineStops:
    found = line_stops(
        route_id.lower(), when(at).date(), timetables, stops_by_id(), stop_alias_map()
    )
    if found is None:
        raise HTTPException(status_code=404, detail=f"no line {route_id!r} runs that day")
    return found


@router.get("/runs", response_model=BusRuns, response_model_by_alias=True)
def get_bus_runs(
    response: Response,
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    exceptions: Annotated[list[ServiceException], Depends(load_exceptions)],
    at: PlausibleDateTime | None = None,
) -> BusRuns:
    if at:  # without a day the answer changes at midnight
        response.headers["Cache-Control"] = cache_control("http:bus", 3600, browser=True)
    return bus_runs(when(at).date(), timetables, exceptions, stops_by_id(), stop_alias_map())


@router.get("/map")
def get_bus_map(
    timetables: Annotated[list[Timetable], Depends(load_timetables)],
    response: Response,
) -> dict[str, Any]:
    """GeoJSON for the map's bus layer (SPEC-bus-schedules v1.5): each line's road path,
    coloured by line, and every located stop a reviewed timetable serves this season."""
    reviewed = [t for t in timetables if t.reviewed and not t.discontinued]
    season = max((t.season for t in reviewed), default=None)
    collection = (bus_shapes.load(season) if season else None) or {"features": []}
    alias = stop_alias_map()
    stops = stops_by_id()
    served = {
        alias[name]
        for t in reviewed
        if t.season == season
        for d in t.directions
        for name in d.stops
        if name in alias
    }
    points = [
        {
            "type": "Feature",
            "properties": {"stopId": s.id, "name": s.name.en, "nameJa": s.name.ja},
            "geometry": {"type": "Point", "coordinates": [s.coord.lng, s.coord.lat]},
        }
        for sid in sorted(served)
        if (s := stops.get(sid)) is not None and s.coord is not None
    ]
    response.headers["Cache-Control"] = cache_control("http:bus", 3600, browser=True)
    return {"type": "FeatureCollection", "features": [*collection["features"], *points]}
