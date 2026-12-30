"""Elevation profiles, base to summit, for every resort (SPEC-snow-presentation)."""

import contextlib
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Literal

import httpx
from fastapi import APIRouter, Response

from hakuba_api.cache_keys import cache_control
from hakuba_api.catalog import Resort, load_resorts
from hakuba_api.common import ApiModel, Coord, UpstreamError, km
from hakuba_api.skiruns.models import LineString, SkiLine, SkiLines
from hakuba_api.skiruns.router import load_ski_lines
from hakuba_api.terrain.dem import Heights, Tile, fetch_tile, sample, tiles_for


class ProfilePoint(ApiModel):
    distance_m: int  # over the ground from the base, not along the slope
    elevation_m: int


class ProfileLift(ApiModel):
    id: str  # its feature in /api/ski-lines
    name: str | None
    lift_type: str
    base_elevation_m: int
    top_elevation_m: int


class ElevationProfile(ApiModel):
    """A resort's side view: the ground under a straight line from its base to the top of its
    highest ski lift. Not a run: nobody skis this line."""

    resort_id: str
    points: list[ProfilePoint]  # base first; two of them when `shape` is "straight"
    shape: Literal["terrain", "straight"]  # "straight": the terrain tiles couldn't be read
    source: str
    # the ground beside the line, further away each time, at the same distances: what stands
    # behind the slope in a drawing. Empty when the shape is "straight"
    ridges: list[list[int]] = []
    lifts: list[ProfileLift]  # tallest climb first


POINTS = 61
RIDGES_KM = (0.6, 1.2)  # beside the line, to the left of someone looking uphill
TERRAIN_SOURCE = "Terrain Tiles (SRTM)"
STATED_SOURCE = "Elevations stated by the resort"
KM_PER_DEGREE = 111.32
FOOT_WITHIN_KM = 4.0
# A run ends at a lift when it comes this close to its height
RUN_AT_LIFT_M = 50

# The ground doesn't change, so a tile is kept for the life of the process
_tiles: dict[Tile, Heights] = {}
# A tile takes 2 MB decoded. Hakuba's ten resorts need seven; the rest of Japan would need a
# thousand, so the ones read longest ago go
MOST_TILES = 48
# A tile that failed is left alone for a minute: with the host hanging, ten resorts would
# otherwise wait out its timeout one after another
RETRY_AFTER_FAILURE_S = 60
_failed: dict[Tile, float] = {}
_fetching = threading.Lock()


def clear_tiles() -> None:
    _tiles.clear()
    _failed.clear()


def ski_lifts(resort_id: str, lines: SkiLines) -> list[SkiLine]:
    """Its lifts. A ropeway is one only where runs reach the heights of both its ends: Tsugaike's
    carries sightseers far above the top lift, and Biwako Valley's brings you up to the resort."""
    own = [f for f in lines.features if f.properties.resort_id == resort_id]
    runs = [f.properties for f in own if f.properties.kind == "run"]
    lowest = min((r.min_elevation_m for r in runs if r.min_elevation_m is not None), default=None)
    highest = max((r.max_elevation_m for r in runs if r.max_elevation_m is not None), default=None)

    def skied(lift: SkiLine) -> bool:
        foot, top = lift.properties.min_elevation_m, lift.properties.max_elevation_m
        if foot is None or top is None or lowest is None or highest is None:
            return False
        return lowest <= foot + RUN_AT_LIFT_M and highest >= top - RUN_AT_LIFT_M

    return [
        f
        for f in own
        if f.properties.kind == "lift"
        and f.properties.max_elevation_m is not None
        and (f.properties.lift_type != "cable_car" or skied(f))
    ]


def _lift_ends(lift: SkiLine) -> tuple[Coord, Coord]:
    assert isinstance(lift.geometry, LineString)  # only runs are ever areas
    (lng1, lat1), (lng2, lat2) = lift.geometry.coordinates[0], lift.geometry.coordinates[-1]
    return Coord(lat=lat1, lng=lng1), Coord(lat=lat2, lng=lng2)


def _drop_oldest(in_use: int = 0) -> None:
    while len(_tiles) > max(MOST_TILES, in_use):
        del _tiles[next(iter(_tiles))]


def _need(points: list[Coord]) -> dict[Tile, Heights]:
    """The tiles under these points; raises UpstreamError if one can't be had."""
    wanted = tiles_for([(p.lat, p.lng) for p in points])
    with _fetching:  # requests that miss together wait for the first one's tiles
        missing: list[Tile] = sorted(t for t in wanted if t not in _tiles)
        if any(
            time.monotonic() - _failed[t] < RETRY_AFTER_FAILURE_S for t in missing if t in _failed
        ):
            raise UpstreamError("terrain-tiles", "failed within the last minute")
        if missing:
            with httpx.Client() as client, ThreadPoolExecutor(max_workers=len(missing)) as pool:
                asked = {t: pool.submit(fetch_tile, t, client) for t in missing}
            errors: list[BaseException] = []
            for t, answer in asked.items():
                if (error := answer.exception()) is None:
                    _tiles[t] = answer.result()  # kept even when a neighbour fails
                else:
                    errors.append(error)
                    if isinstance(error, UpstreamError):
                        _failed[t] = time.monotonic()
            if errors:
                _drop_oldest()
                raise errors[0]
        found = {t: _tiles.pop(t) for t in wanted}
        _tiles.update(found)  # last now, so read latest
        _drop_oldest(len(found))
    return found


def _lifts(lines: list[SkiLine]) -> list[ProfileLift]:
    lifts = [
        ProfileLift(
            id=p.id,
            name=p.name,
            lift_type=p.lift_type or "chair_lift",
            base_elevation_m=p.min_elevation_m,
            top_elevation_m=p.max_elevation_m,
        )
        for p in (line.properties for line in lines)
        if p.min_elevation_m is not None and p.max_elevation_m is not None
    ]
    return sorted(lifts, key=lambda x: x.base_elevation_m - x.top_elevation_m)


@dataclass(frozen=True)
class Stated:
    """The two heights a straight line is drawn between when the ground can't be read."""

    base_m: int | None
    top_m: int | None
    source: str


def _straight(
    resort_id: str, base: Coord, top: Coord, lifts: list[SkiLine], stated: Stated
) -> ElevationProfile | None:
    base_m, top_m = stated.base_m, stated.top_m
    if base_m is None or top_m is None:
        return None
    length = round(km(base, top) * 1000)
    return ElevationProfile(
        resort_id=resort_id,
        points=[
            ProfilePoint(distance_m=0, elevation_m=base_m),
            ProfilePoint(distance_m=length, elevation_m=top_m),
        ],
        shape="straight",
        source=stated.source,
        lifts=_lifts(lifts),
    )


def _beside(line: list[Coord], offset_km: float) -> list[Coord]:
    """The line moved sideways by `offset_km`."""
    a, b = line[0], line[-1]
    east_km = math.cos(math.radians(a.lat)) * KM_PER_DEGREE
    north, east = (b.lat - a.lat) * KM_PER_DEGREE, (b.lng - a.lng) * east_km
    length = math.hypot(north, east)
    lat, lng = offset_km * east / length / KM_PER_DEGREE, -offset_km * north / length / east_km
    return [Coord(lat=p.lat + lat, lng=p.lng + lng) for p in line]


def resort_profile(resort: Resort) -> ElevationProfile | None:
    stats = resort.stats
    return profile_of(
        resort.id,
        ski_lifts(resort.id, load_ski_lines()),
        Stated(stats.base_elevation_m, stats.top_elevation_m, STATED_SOURCE),
        resort.access_points[0].coord,
    )


def _lowest(lifts: list[SkiLine], highest: SkiLine) -> SkiLine:
    """The lowest lift near the highest one. A large resort's lowest lift can stand behind another
    mountain, and the line from it would cross that."""
    top = _lift_ends(highest)[1]
    near = [f for f in lifts if min(km(e, top) for e in _lift_ends(f)) <= FOOT_WITHIN_KM]
    return min(near, key=lambda f: f.properties.min_elevation_m or 0)


def profile_of(
    resort_id: str, lifts: list[SkiLine], stated: Stated, base: Coord | None = None
) -> ElevationProfile | None:
    """From `base`, or from the foot of the lowest lift, to the top of the highest; None without
    a lift."""
    if not lifts:
        return None
    highest = max(lifts, key=lambda f: f.properties.max_elevation_m or 0)
    ends = _lift_ends(highest)
    # which end of a lift is its foot isn't known without heights: some are drawn downhill
    feet = [base] if base else list(_lift_ends(_lowest(lifts, highest)))
    try:
        tiles = _need([*ends, *feet])
        top = max(ends, key=lambda c: sample(tiles, c.lat, c.lng))
        # the ends of a flat lift can read the same height, and a line needs two
        lower = [c for c in feet if c != top]
        if not lower:
            return None
        foot = min(lower, key=lambda c: sample(tiles, c.lat, c.lng))
        line = [
            Coord(
                lat=foot.lat + (top.lat - foot.lat) * i / (POINTS - 1),
                lng=foot.lng + (top.lng - foot.lng) * i / (POINTS - 1),
            )
            for i in range(POINTS)
        ]
        ridges = [_beside(line, d) for d in RIDGES_KM]
        tiles = _need([*line, *(p for r in ridges for p in r)])
    except UpstreamError:
        # the two ends that lie furthest apart
        foot, top = max(((f, e) for f in feet for e in ends), key=lambda pair: km(*pair))
        return _straight(resort_id, foot, top, lifts, stated)
    length = km(foot, top) * 1000
    return ElevationProfile(
        resort_id=resort_id,
        points=[
            ProfilePoint(
                distance_m=round(length * i / (POINTS - 1)),
                elevation_m=round(sample(tiles, p.lat, p.lng)),
            )
            for i, p in enumerate(line)
        ],
        shape="terrain",
        source=TERRAIN_SOURCE,
        ridges=[[round(sample(tiles, p.lat, p.lng)) for p in r] for r in ridges],
        lifts=_lifts(lifts),
    )


def all_profiles() -> list[ElevationProfile]:
    # every tile at once, not resort by resort; a failure shows again, and is handled, below
    with contextlib.suppress(UpstreamError):
        _need(
            [
                c
                for r in load_resorts()
                for c in (
                    r.access_points[0].coord,
                    *(e for x in ski_lifts(r.id, load_ski_lines()) for e in _lift_ends(x)),
                )
            ]
        )
    return [p for r in load_resorts() if (p := resort_profile(r)) is not None]


router = APIRouter(prefix="/api")


@router.get(
    "/elevation-profiles", response_model=list[ElevationProfile], response_model_by_alias=True
)
def elevation_profiles(response: Response) -> list[ElevationProfile]:
    """Every resort's base-to-summit profile, so one answer also serves the app offline."""
    profiles = all_profiles()
    whole = all(p.shape == "terrain" for p in profiles)
    # the ground doesn't change; a straight stand-in is replaced soon after the tiles are back
    keep = 86_400 if whole else 60
    response.headers["Cache-Control"] = cache_control("http:elevation", keep)
    return profiles
