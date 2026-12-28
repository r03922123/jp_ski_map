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


@router.get("/resorts", response_model=list[Resort], response_model_by_alias=True)
def list_resorts(response: Response) -> list[Resort]:
    # the catalogue changes with a deploy, not during a visit
    response.headers["Cache-Control"] = STATIC_CACHE
    return load_resorts()
