"""Walks between shuttle stops, timed with their slope: `data/bus/footpaths.json` (SPEC-routing).

Each walk is Valhalla's walking route from stop to stop, with the ground's height read from
Copernicus GLO-30 every 30 m along it. Each direction is routed and timed by itself.

Run it again when a stop moves, `data/walk_pace.json` changes or the route tiles do. The elevation
files are the ones the map's terrain is made from (DATA-LICENSES.md, "Terrain"). From pipeline/:

    uv run --frozen python -m hakuba_pipeline.footpaths N36E137.tif N36E138.tif \\
        --tiles ../infra/valhalla/custom_files/hakuba/valhalla_tiles.tar
"""

import argparse
import json
import math
import sys
from itertools import accumulate, pairwise, permutations
from pathlib import Path
from typing import Any

import numpy as np
from hakuba_api.bus.models import digest, load_stops
from hakuba_api.common import Coord, data_dir, km
from hakuba_api.routing.client import NoRouteError, ValhallaClient
from hakuba_api.routing.walk_cost import (
    Footpath,
    FootpathFile,
    PaceTable,
    load_pace,
    pace_digest,
    stops_digest,
    walk_seconds,
)
from numpy.typing import NDArray

from hakuba_pipeline.terrain import Grid, load, sample

MAX_WALK_M = 1500  # about the 20 minutes the bus search lets a rider walk
SPACING_M = 30.0  # the source's own resolution
# The source is a surface model: a roof or a tree beside the road is a step in it. The mean over
# this many samples takes most of it out and keeps the hill.
SMOOTH = 5


def along(
    line: list[tuple[float, float]], spacing_m: float
) -> tuple[NDArray[np.floating[Any]], float]:
    """Points at equal steps along a (lng, lat) line, both ends included, and the step in metres."""
    points = [Coord(lat=lat, lng=lng) for lng, lat in line]
    legs = [km(a, b) * 1000 for a, b in pairwise(points)]
    at = [0.0, *accumulate(legs)]
    steps = max(1, math.ceil(at[-1] / spacing_m))
    where: NDArray[np.float64] = np.linspace(0.0, at[-1], steps + 1)
    lng = np.interp(where, at, [p.lng for p in points])
    lat = np.interp(where, at, [p.lat for p in points])
    return np.stack([lat, lng]), at[-1] / steps


def smooth(heights: NDArray[np.floating[Any]]) -> NDArray[np.floating[Any]]:
    """Running mean, narrower towards the ends so that both ends keep their own height."""
    n, half = len(heights), SMOOTH // 2
    reach = [min(half, i, n - 1 - i) for i in range(n)]
    return np.array([heights[i - r : i + r + 1].mean() for i, r in enumerate(reach)])


def footpath(grid: Grid, line: list[tuple[float, float]], pace: PaceTable) -> Footpath:
    (lat, lng), step = along(line, SPACING_M)
    if step == 0:
        return Footpath(distance_m=0, climb_m=0, drop_m=0, fast_s=0, slow_s=0)
    heights = smooth(sample(grid, lat, lng))
    change = np.diff(heights)
    fast, slow = walk_seconds([float(h) for h in heights], step, pace)
    return Footpath(
        distance_m=round(step * len(change)),
        climb_m=round(float(change[change > 0].sum())),
        drop_m=round(float(-change[change < 0].sum())),
        fast_s=fast,
        slow_s=slow,
    )


def build(
    grid: Grid, routing: ValhallaClient, stops: dict[str, Coord], pace: PaceTable
) -> dict[str, dict[str, Footpath]]:
    paths: dict[str, dict[str, Footpath]] = {}
    for a, b in permutations(sorted(stops), 2):
        if km(stops[a], stops[b]) * 1000 > MAX_WALK_M:
            continue
        try:
            route = routing.route("walk", stops[a], stops[b])
        except NoRouteError:
            continue
        line = [(p[0], p[1]) for p in route.geometry.coordinates]
        path = footpath(grid, line, pace)
        if path.distance_m <= MAX_WALK_M:
            paths.setdefault(a, {})[b] = path
    # a walk just inside the limit one way and outside it the other is left out both ways
    return {
        a: kept
        for a, ends in paths.items()
        if (kept := {b: p for b, p in ends.items() if a in paths.get(b, {})})
    }


def text(file: FootpathFile) -> str:
    """JSON with one walk a line, so that a rebuild's diff can be read."""
    data = file.model_dump(by_alias=True)
    paths = data.pop("paths")
    blocks = [
        f"{json.dumps(a)}: {{\n"
        + ",\n".join(f"  {json.dumps(b)}: {json.dumps(p)}" for b, p in ends.items())
        + "\n}"
        for a, ends in paths.items()
    ]
    head = json.dumps(data, indent=0)[:-2]  # without its closing brace
    return f'{head},\n"paths": {{\n' + ",\n".join(blocks) + "\n}\n}\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hakuba_pipeline.footpaths")
    parser.add_argument("sources", nargs="+", type=Path, help="one-degree elevation GeoTIFFs")
    parser.add_argument("--tiles", type=Path, required=True, help="Valhalla's tile archive")
    parser.add_argument("--out", type=Path, default=data_dir() / "bus" / "footpaths.json")
    args = parser.parse_args(argv)
    grid, dem = load(args.sources)
    routing = ValhallaClient("", tiles=str(args.tiles.resolve()))
    stops = load_stops()
    file = FootpathFile(
        stops_sha256=stops_digest(stops),
        pace_sha256=pace_digest(),
        tiles_sha256=digest(args.tiles),
        dem_sha256=dem,
        paths=build(grid, routing, {s.id: s.coord for s in stops if s.coord}, load_pace()),
    )
    args.out.write_text(text(file))
    print(f"{args.out}: {sum(map(len, file.paths.values()))} walks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
