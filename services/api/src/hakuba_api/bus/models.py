"""What a shuttle timetable is, and loading them: stops, trips, the operator's source files and the
road-time estimates for the times it does not print (SPEC-bus-schedules)."""

import hashlib
import os
from datetime import date
from functools import cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, TypeAdapter, field_validator

from hakuba_api.common import ApiModel, Coord, data_dir


class StopName(ApiModel):
    en: str
    ja: str | None  # a few stops print no Japanese name


class BusStop(ApiModel):
    id: str
    name: StopName
    coord: Coord | None  # None = not yet located; such stops can't be walked to
    serves_resort_id: str | None
    aliases: list[str]  # exact English names as printed on the timetables
    coord_source: str


class Fare(ApiModel):
    adult_jpy: int
    child_jpy: int
    hv_pass_free: bool


class TimetableSource(ApiModel):
    file: str  # asset file name in data/bus/sources.json
    url: str | None = None  # the operator's copy; set from sources.json by load_timetables


class Trip(ApiModel):
    n: int
    times: list[str | None]  # "HH:MM" per stop; None = doesn't stop / not published
    skips: list[int] = []  # stops a first-stop-only trip prints "—" for: it doesn't go there


class StopPairing(ApiModel):
    stop: int  # index into Direction.stops
    only_with: int  # a ride using `stop` must have this stop at its other end


class Direction(ApiModel):
    id: str
    stops: list[str]  # printed names, resolved via BusStop.aliases
    trips: list[Trip]
    # indexes into stops, because a loop lists some stops twice (SPEC-bus-schedules v1.2)
    board_only: list[int] = []
    alight_only: list[int] = []
    restricted: list[StopPairing] = []
    variable_stop_order: bool = False


class LocalizedText(ApiModel):
    en: str
    ja: str


class SeasonSpan(ApiModel):
    start: date
    end: date


class Timetable(ApiModel):
    line_id: str  # e.g. line-v (badge colour / group)
    route_id: str  # e.g. v1; periods of one route must not overlap
    season: Annotated[str, Field(pattern=r"^\d{4}-\d{2}$")]  # "2025-26"; sorts chronologically
    kind: Literal["day", "night"]
    name: LocalizedText
    valid_from: date
    valid_to: date
    service_days: Literal["daily"]
    fare: Fare
    source: TimetableSource
    reviewed: bool  # never served unless a human checked it against the image
    directions: list[Direction]
    notes: str | None = None
    blank_times_are_served: bool = False
    discontinued: bool = False  # retired after this season; do not project into newer seasons
    estimated_offsets: dict[str, dict[int, dict[int, int]]] = Field(
        default_factory=dict, exclude=True
    )

    @field_validator("season")
    @classmethod
    def _consecutive_years(cls, season: str) -> str:
        if int(season[5:]) != (int(season[:4]) + 1) % 100:
            raise ValueError(f"season {season!r} must span consecutive years, e.g. 2025-26")
        return season


# data/bus/sources.json: the operator's files as of the last `check_sources --accept`.


class SourceAsset(ApiModel):
    url: str
    file: str
    sha256: str
    season: str | None = None


class MyMapSource(ApiModel):
    mid: str
    timetable_file: str  # the timetable image this stop map sits next to
    file: str  # mymaps/<mid>.kml under data/bus/raw/<season>/
    sha256: str


class SourcesManifest(ApiModel):
    season: str
    page_url: str
    line_resorts: dict[str, list[str]]  # resort name as printed -> line ids
    assets: list[SourceAsset]
    my_maps: list[MyMapSource] = []


class EstimateArtifact(ApiModel):
    """Seconds after a trip's first printed time, and the exact inputs they were worked out from."""

    timetable_sha256: str
    stops_sha256: str
    tiles_sha256: str
    offsets: dict[str, dict[int, dict[int, int]]]


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def seconds_of(time: str) -> int:
    hours, minutes = map(int, time.split(":"))
    return hours * 3600 + minutes * 60


# Hakuba Valley plus the Omachi end of lines O and G6
BUS_BBOX = {"south": 36.45, "west": 137.70, "north": 36.90, "east": 137.95}


def in_bus_area(c: Coord) -> bool:
    b = BUS_BBOX
    return b["south"] <= c.lat <= b["north"] and b["west"] <= c.lng <= b["east"]


_stops_adapter = TypeAdapter(list[BusStop])


@cache
def load_stops() -> list[BusStop]:
    return _stops_adapter.validate_json((data_dir() / "bus_stops.json").read_bytes())


def _load_table(path: Path) -> Timetable:
    table = Timetable.model_validate_json(path.read_bytes())
    artifact = data_dir() / "bus" / "estimates" / table.season / path.name
    tiles = os.environ.get("VALHALLA_TILES")
    if table.reviewed and table.blank_times_are_served and artifact.is_file() and tiles:
        estimates = EstimateArtifact.model_validate_json(artifact.read_bytes())
        if (
            estimates.timetable_sha256 == digest(path)
            and estimates.stops_sha256 == digest(data_dir() / "bus_stops.json")
            and Path(tiles).is_file()
            and estimates.tiles_sha256 == digest(Path(tiles))
        ):
            table.estimated_offsets = estimates.offsets
    return table


@cache
def load_timetables() -> list[Timetable]:
    folder = data_dir() / "bus" / "timetables"
    tables = [_load_table(p) for p in sorted(folder.glob("*/*.json"))]
    manifest = load_manifest()
    if manifest:
        urls = {(a.season or manifest.season, a.file): a.url for a in manifest.assets}
        for table in tables:
            table.source.url = urls.get((table.season, table.source.file))
    return tables


@cache
def load_manifest() -> SourcesManifest | None:
    """The operator's page at the last `check_sources --accept`."""
    path = data_dir() / "bus" / "sources.json"
    if not path.exists():
        return None
    return SourcesManifest.model_validate_json(path.read_bytes())


def load_manifest_season() -> str | None:
    """Season named by the operator's page at the last `check_sources --accept`."""
    manifest = load_manifest()
    return manifest.season if manifest else None


@cache
def stops_by_id() -> dict[str, BusStop]:
    return {s.id: s for s in load_stops()}


@cache
def stop_alias_map() -> dict[str, str]:
    return {alias: s.id for s in load_stops() for alias in s.aliases}
