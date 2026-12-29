"""The nationwide catalogue, data/japan_resorts.json, and its runs and lifts by prefecture.

It is lighter than `hakuba_api.catalog`: these resorts have what OpenStreetMap maps, not the
checked prices, access points and cameras of the ten in Hakuba Valley.
"""

from functools import cache
from typing import Literal

from pydantic import TypeAdapter

from hakuba_api.common import ApiModel, Coord, LocalizedName, data_dir
from hakuba_api.skiruns.models import Difficulty, LiftType, SkiLines

# Hokkaido's Rebun to Kyushu's Kagoshima; Okinawa has no snow
JAPAN_BBOX = {"south": 31.0, "west": 129.0, "north": 45.6, "east": 146.0}
RESORT_PREFIX = "jp:"  # how a search result and a link name one of these


# What is wrong or missing about a resort; such a row is marked, not removed (SPEC-japan-resorts).
# no_terrain: nothing to show on a 3D table or a parchment map, as for an indoor slope. Set by
# pipeline/src/hakuba_pipeline/resort_blocks.py.
Flag = Literal["no_terrain"]


class Prefecture(ApiModel):
    code: str  # ISO 3166-2, "JP-01"
    name: LocalizedName


class Spot(ApiModel):
    """One entry of Weathernews' ski list: a resort can hold several (Niseko United: four)."""

    id: str
    name: LocalizedName | None = None  # only where a resort has more than one


class Bounds(ApiModel):
    south: float
    west: float
    north: float
    east: float


class JapanResort(ApiModel):
    """Unknown values are None or empty, never guessed."""

    id: str
    name: LocalizedName
    prefecture: Prefecture
    coord: Coord
    coord_source: str
    bounds: Bounds | None  # of its runs and lifts; None when none is mapped
    website: str | None
    # counted from the runs and lifts OpenStreetMap maps, not the resort's own figures
    base_elevation_m: int | None
    top_elevation_m: int | None
    lifts: dict[LiftType, int]
    runs: int
    run_km: dict[Difficulty, float]
    spots: list[Spot]  # empty: Weathernews doesn't list it, so nothing reports for it
    openskimap_id: str
    flags: list[Flag]


_resorts = TypeAdapter(list[JapanResort])


@cache
def load_japan_resorts() -> list[JapanResort]:
    return _resorts.validate_json((data_dir() / "japan_resorts.json").read_bytes())


@cache
def resorts_by_id() -> dict[str, JapanResort]:
    return {r.id: r for r in load_japan_resorts()}


@cache
def load_japan_lines(prefecture: str) -> SkiLines:
    """The runs and lifts of one prefecture; the caller checks the code (it names a file)."""
    path = data_dir() / "japan_ski_lines" / f"{prefecture}.json"
    return (
        SkiLines.model_validate_json(path.read_bytes()) if path.is_file() else SkiLines(features=[])
    )
