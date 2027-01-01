"""The resort catalogue, data/resorts.json: models, loader and /api/resorts."""

from functools import cache
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import TypeAdapter

from hakuba_api.cache_keys import cache_control
from hakuba_api.common import ApiModel, Coord, LocalizedName, data_dir


class AccessPoint(ApiModel):
    """Where you park / start skiing; the routing target for a resort."""

    id: str
    name: LocalizedName
    coord: Coord
    coord_source: str


class TerrainPct(ApiModel):
    beginner: int
    intermediate: int
    advanced: int


class ResortStats(ApiModel):
    """Unknown values are None, never guessed."""

    base_elevation_m: int | None
    top_elevation_m: int | None
    vertical_m: int | None
    gondolas: int | None
    chair_lifts: int | None
    runs: int | None
    longest_run_m: int | None
    total_runs_m: int | None
    area_ha: int | None
    terrain_pct: TerrainPct | None
    night_skiing: bool | None
    day_ticket_jpy: int | None


class LiveCamera(ApiModel):
    """Official or aggregator live camera link for checking slope/lift crowdness."""

    label: str
    url: str
    kind: Literal["youtube", "webpage"]
    source: str


class Resort(ApiModel):
    id: str
    name: LocalizedName
    region: str
    website: str
    access_points: list[AccessPoint]
    stats: ResortStats
    hakuba_valley_pass: bool
    stats_source: str
    live_cameras: list[LiveCamera] = []


_resorts_adapter = TypeAdapter(list[Resort])


@cache
def load_resorts() -> list[Resort]:
    return _resorts_adapter.validate_json((data_dir() / "resorts.json").read_bytes())


router = APIRouter(prefix="/api")

STATIC_CACHE = cache_control("http:catalog", 3600, browser=True)


_resorts_json_cache: tuple[int, bytes] | None = None


def _resorts_json() -> bytes:
    global _resorts_json_cache
    resorts = load_resorts()
    key = id(resorts)
    if _resorts_json_cache is not None and _resorts_json_cache[0] == key:
        return _resorts_json_cache[1]
    data = _resorts_adapter.dump_json(resorts, by_alias=True)
    _resorts_json_cache = (key, data)
    return data


@router.get("/resorts", response_model=list[Resort], response_model_by_alias=True)
def list_resorts() -> Response:
    # the catalogue changes with a deploy, not during a visit
    return Response(
        content=_resorts_json(),
        media_type="application/json",
        headers={"Cache-Control": STATIC_CACHE},
    )
