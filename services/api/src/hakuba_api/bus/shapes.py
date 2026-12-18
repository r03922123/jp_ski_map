"""Road paths of the bus lines, coloured by line, for the map and GTFS shapes.txt
(SPEC-bus-schedules v1.5).

Offline and derived, like the estimates: Valhalla's bus costing routes each direction of a
reviewed timetable through its located stops in order, and the result is committed as
data/bus/shapes/<season>.geojson. The GTFS export and the API read that file; neither needs
Valhalla at run time.

    uv run python -m hakuba_api.bus.shapes TILES.tar            # write the season's file
    uv run python -m hakuba_api.bus.shapes TILES.tar --season 2026-27

The colours are ours, one per line letter, so the map tells lines apart; they are not the
operator's colours.
"""

import argparse
import functools
import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from hakuba_api.bus.models import BusStop, Timetable
from hakuba_api.common.geo import Coord
from hakuba_api.data.paths import data_dir

# One colour per line (Timetable.line_id). Distinct on the light base map, and dark enough for
# white text at WCAG AA (4.5:1), which tests/bus/test_shapes.py checks.
LINE_COLORS: dict[str, str] = {
    "line-e": "1F77B4",
    "line-f": "D62728",
    "line-g": "1E7B1E",
    "line-h": "7B4FA6",
    "line-i": "B05000",
    "line-l": "8C564B",
    "line-n": "B3407F",
    "line-o": "0C7C88",
    "line-r": "6E6F00",
    "line-t": "666666",
    "line-v": "0B3C5D",
    "line-gurutto": "AD1457",
    "line-konayuki": "283593",
}
DEFAULT_COLOR = "455A64"
TEXT_COLOR = "FFFFFF"
DIGITS = 5  # ~1 m: enough for a map line, and keeps the committed file small


def line_color(line_id: str) -> str:
    return LINE_COLORS.get(line_id, DEFAULT_COLOR)


def shape_id(service_id: str, direction_id: str) -> str:
    return f"{service_id}-{direction_id}"


def season_tables(season: str) -> list[tuple[Path, Timetable]]:
    folder = data_dir() / "bus" / "timetables" / season
    tables = [
        (p, Timetable.model_validate_json(p.read_bytes())) for p in sorted(folder.glob("*.json"))
    ]
    return [(p, t) for p, t in tables if t.reviewed and not t.discontinued]


def located_stops() -> dict[str, BusStop]:
    """Printed stop name (any alias) -> stop, for stops with coordinates."""
    raw = json.loads((data_dir() / "bus_stops.json").read_bytes())
    stops = [BusStop.model_validate(x) for x in raw]
    return {a: s for s in stops if s.coord is not None for a in s.aliases}


def build(
    tables: list[tuple[Path, Timetable]],
    stops: dict[str, BusStop],
    path: Callable[[list[Coord]], list[list[float]]],
) -> dict[str, Any]:
    """A GeoJSON FeatureCollection: one LineString per timetable direction with two or more
    located stops. `path` turns ordered stop coordinates into [lng, lat] points."""
    features: list[dict[str, Any]] = []
    for p, t in tables:
        for d in t.directions:
            points: list[Coord] = []
            for name in d.stops:
                stop = stops.get(name)
                if stop is not None and stop.coord is not None and stop.coord not in points[-1:]:
                    points.append(stop.coord)
            if len(points) < 2:
                continue
            coords = [[round(x, DIGITS), round(y, DIGITS)] for x, y in path(points)]
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "shapeId": shape_id(p.stem, d.id),
                        "routeId": t.route_id,
                        "lineId": t.line_id,
                        "name": t.name.en,
                        "color": f"#{line_color(t.line_id)}",
                    },
                    "geometry": {"type": "LineString", "coordinates": coords},
                }
            )
    return {"type": "FeatureCollection", "features": features}


def shapes_path(season: str) -> Path:
    return data_dir() / "bus" / "shapes" / f"{season}.geojson"


@functools.cache
def load(season: str) -> dict[str, Any] | None:
    """The committed shapes of a season, or None when they were never built. Read once per
    process: the API serves it on every map load. Callers must not change it."""
    p = shapes_path(season)
    return json.loads(p.read_bytes()) if p.is_file() else None


def main(argv: list[str] | None = None) -> int:
    from hakuba_api.routing.client import ValhallaClient

    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("tiles", type=Path, help="Valhalla tile archive (valhalla_tiles.tar)")
    parser.add_argument("--season", default=None, help="e.g. 2026-27 (default: newest)")
    args = parser.parse_args(argv)
    folder = data_dir() / "bus" / "timetables"
    season = args.season or max(p.name for p in folder.iterdir() if p.is_dir())
    routing = ValhallaClient("", tiles=str(args.tiles.resolve()))

    def road(points: list[Coord]) -> list[list[float]]:
        return routing.path("bus", points).geometry.coordinates

    collection = build(season_tables(season), located_stops(), road)
    out = shapes_path(season)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(collection, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(collection['features'])} line shapes -> {out.relative_to(data_dir())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
