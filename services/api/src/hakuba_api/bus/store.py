import os
from functools import cache
from pathlib import Path
from typing import TYPE_CHECKING

from pydantic import TypeAdapter

from hakuba_api.bus.models import BusStop, Timetable
from hakuba_api.data.paths import data_dir

if TYPE_CHECKING:
    from hakuba_api.bus.check_sources import SourcesManifest

_stops_adapter = TypeAdapter(list[BusStop])


@cache
def load_stops() -> list[BusStop]:
    return _stops_adapter.validate_json((data_dir() / "bus_stops.json").read_bytes())


def _load_table(path: Path) -> Timetable:
    from hakuba_api.bus.estimates import EstimateArtifact, digest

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
def load_manifest() -> "SourcesManifest | None":
    """The operator's page at the last `check_sources --accept`."""
    from hakuba_api.bus.check_sources import SourcesManifest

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


def stop_by_alias() -> dict[str, BusStop]:
    return {alias: s for s in load_stops() for alias in s.aliases}
