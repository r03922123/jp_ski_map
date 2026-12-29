"""A block of terrain for every resort outside Hakuba Valley (SPEC-japan-resorts, "In 3D").

Each block has the proportions of Hakuba's (terrain.py BLOCK), so the page's table, light and
camera serve it at another place and size. For each resort two small pictures:

- `<id>.webp`: its heights about 30 m apart, lossless. Metres above the block's floor are
  (R * 256 + G) * STEP_M. The page makes the 3D ground and the parchment map's slopes of them.
- `<id>-shade.webp`: the same ground as a picture, shaded as Hakuba's (terrain.py `ground`).

and one line in `apps/web/src/lib/resort-blocks.json`: where the block lies and how high its
floor is. Browsers keep the pictures for good, so changed ones need a new VERSION here and in
apps/web/src/lib/block.ts.

The source is Copernicus GLO-30 (DATA-LICENSES.md, "Terrain"), one GeoTIFF a square degree,
downloaded by hand. From pipeline/:

    uv run --frozen python -m hakuba_pipeline.resort_blocks --list
    uv run --frozen python -m hakuba_pipeline.resort_blocks FOLDER

`--list` names the files it needs; the build stops if one is missing.
"""

import argparse
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from functools import lru_cache, partial
from pathlib import Path
from typing import Any

import numpy as np
from hakuba_api.common import data_dir
from PIL import Image

from hakuba_pipeline.terrain import (
    BLOCK,
    Array,
    Grid,
    ground,
    sample,
    webp,
)

Json = dict[str, Any]
Line = tuple[float, float, float, float]  # of the index
REPO = data_dir().parent
VERSION = "v1"
PICTURES = REPO / "apps/web/public/map/resorts" / VERSION
INDEX = REPO / "apps/web/src/lib/resort-blocks.json"

EARTH_M = 40075016.686
ASPECT = (BLOCK.bottom - BLOCK.top) / (BLOCK.right - BLOCK.left)  # north to south over west to east
HAKUBA_M = 25_480  # Hakuba's block from west to east, m
ROOM = 1.7  # a block's side over that of the runs and lifts on it
LEAST_M = 3600  # from west to east; a smaller one shows a slope and no mountain
MOST_M = 14_000
TALL_M = 3000  # as high as a block may stand, once drawn as large as Hakuba's
FLOOR = 0.02  # the ground under the lowest point, over the block's width
CELL_M = 30  # as the source
SHADE_M = 15
STEP_M = 1.0
RANGE_M = (-60.0, 3800.0)  # Mt. Fuji is 3,776 m


@dataclass(frozen=True)
class Square:
    """A block on the Web Mercator world, 0 to 1 each way from its north-west corner."""

    x: float
    y: float
    width: float

    @property
    def height(self) -> float:
        return self.width * ASPECT

    @property
    def lat(self) -> float:
        return _lat(self.y + self.height / 2)

    @property
    def metres(self) -> float:
        """From west to east."""
        return self.width * EARTH_M * math.cos(math.radians(self.lat))

    def points(self, cell_m: float) -> tuple[Array, Array, float]:
        """Latitude and longitude of its pixels' centres, and the metres between them."""
        across = round(self.metres / cell_m)
        down = round(across * ASPECT)
        v, u = np.mgrid[0:down, 0:across] + 0.5
        y, x = self.y + v / down * self.height, self.x + u / across * self.width
        lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y))))
        return lat, x * 360 - 180, self.metres / across


def _lat(y: float) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y))))


def world(lat: float, lng: float) -> tuple[float, float]:
    return (lng + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2


def square(resort: Json, width_m: float) -> Square:
    """A block of that width about the middle of the resort's runs and lifts, or its point."""
    b, c = resort["bounds"], resort["coord"]
    if b:
        (x0, y0), (x1, y1) = world(b["north"], b["west"]), world(b["south"], b["east"])
        x, y, lat = (x0 + x1) / 2, (y0 + y1) / 2, (b["north"] + b["south"]) / 2
    else:
        (x, y), lat = world(c["lat"], c["lng"]), c["lat"]
    width = width_m / EARTH_M / math.cos(math.radians(lat))
    return Square(x - width / 2, y - width * ASPECT / 2, width)


def width_of(resort: Json) -> float:
    """How wide the block must be for the resort alone, m."""
    b = resort["bounds"]
    if not b:
        return LEAST_M
    metre = EARTH_M / 360
    east = (b["east"] - b["west"]) * metre * math.cos(math.radians(b["north"]))
    south = (b["north"] - b["south"]) * metre
    return min(MOST_M, max(LEAST_M, ROOM * east, ROOM * south / ASPECT))


def tile_name(lat: int, lng: int) -> str:
    return f"Copernicus_DSM_COG_10_N{lat:02}_00_E{lng:03}_00_DEM.tif"


def tiles_of(resort: Json) -> set[tuple[int, int]]:
    """The square degrees its block can touch at its widest, south-west corners."""
    s = square(resort, MOST_M)
    lats = [_lat(s.y + s.height + 1e-6), _lat(s.y - 1e-6)]
    lngs = [(s.x - 1e-6) * 360 - 180, (s.x + s.width + 1e-6) * 360 - 180]
    return {
        (lat, lng)
        for lat in range(math.floor(lats[0]), math.floor(lats[1]) + 1)
        for lng in range(math.floor(lngs[0]), math.floor(lngs[1]) + 1)
    }


@lru_cache(maxsize=4)
def _tile(folder: Path, lat: int, lng: int) -> np.ndarray:
    with Image.open(folder / tile_name(lat, lng)) as im:
        heights = np.asarray(im, dtype=np.float32)
    if heights.shape != (3600, 3600):
        raise ValueError(f"{tile_name(lat, lng)}: {heights.shape} heights, not 3600 each way")
    return heights


def source(folder: Path, resort: Json) -> Grid:
    """The source's heights around a resort, across the edges of its square degrees."""
    s = square(resort, MOST_M)
    n = 3600
    # the source's first point of a degree lies on its north-west corner: cells reach half a
    # step out, as the GeoTIFFs say
    r0, r1 = (math.floor((90 - _lat(y)) * n) for y in (s.y, s.y + s.height))
    c0, c1 = (math.floor(x * 360 * n) for x in (s.x, s.x + s.width))
    r0, r1, c0, c1 = r0 - 4, r1 + 5, c0 - 4, c1 + 5
    out = np.zeros((r1 - r0, c1 - c0), dtype=np.float32)
    for row in range(r0 // n, (r1 - 1) // n + 1):
        for col in range(c0 // n, (c1 - 1) // n + 1):
            lat, lng = 89 - row, col - 180
            top, left = max(r0, row * n), max(c0, col * n)
            bottom, right = min(r1, (row + 1) * n), min(c1, (col + 1) * n)
            part = _tile(folder, lat, lng)[
                top - row * n : bottom - row * n, left - col * n : right - col * n
            ]
            out[top - r0 : bottom - r0, left - c0 : right - c0] = part
    half = 0.5 / n
    return Grid(out, c0 / n - 180 - half, 90 - r0 / n + half, 1 / n)


def block_of(resort: Json, grid: Grid) -> tuple[Square, float]:
    """The resort's block and its floor: wide enough that its mountain doesn't stand as a tower."""
    width = width_of(resort)
    most = min(MOST_M, width * 1.8)
    while True:
        s = square(resort, width)
        lat, lng, _ = s.points(100)
        heights = sample(grid, lat, lng)
        low, high = float(heights.min()), float(heights.max())
        tall = (high - low + FLOOR * width) * HAKUBA_M / width
        if tall <= TALL_M or width >= most:
            return s, math.floor(low - FLOOR * width)
        width = min(most, width * 1.08)


def encode(heights: Array, floor: float) -> bytes:
    steps = np.round((heights - floor) / STEP_M)
    if steps.min() < 1 or steps.max() > 65535:
        raise ValueError(f"heights {heights.min():g} to {heights.max():g} m over {floor:g} m")
    v = steps.astype(np.uint32)
    pixels = np.dstack([v >> 8, v & 255, np.zeros_like(v)]).astype(np.uint8)
    return webp(pixels, lossless=True, quality=100)


def build_one(folder: Path, out: Path, resort: Json) -> tuple[str, Line]:
    grid = source(folder, resort)
    s, floor = block_of(resort, grid)
    lat, lng, _ = s.points(CELL_M)
    heights = sample(grid, lat, lng)
    lo, hi = RANGE_M
    if not np.isfinite(heights).all() or heights.min() < lo or heights.max() > hi:
        raise ValueError(f"{resort['id']}: heights missing or outside {lo:g} to {hi:g} m")
    (out / f"{resort['id']}.webp").write_bytes(encode(heights, floor))
    lat, lng, metres = s.points(SHADE_M)
    picture = np.round(ground(sample(grid, lat, lng), metres)).astype(np.uint8)
    (out / f"{resort['id']}-shade.webp").write_bytes(webp(picture, quality=65))
    west, north = s.x * 360 - 180, _lat(s.y)
    return resort["id"], (round(west, 6), round(north, 6), round(s.width * 360, 6), floor)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hakuba_pipeline.resort_blocks")
    parser.add_argument("folder", nargs="?", type=Path, help="where the source files are")
    parser.add_argument("--list", action="store_true", help="name the source files and stop")
    parser.add_argument("--only", action="append", help="these resorts alone, no index written")
    parser.add_argument("--out", type=Path, default=PICTURES)
    args = parser.parse_args(argv)
    resorts: list[Json] = json.loads((data_dir() / "japan_resorts.json").read_text())
    if args.only:
        resorts = [r for r in resorts if r["id"] in args.only]
    if args.list:
        needed = {t for r in resorts for t in tiles_of(r)}
        print("\n".join(tile_name(*t) for t in sorted(needed)))
        return 0
    if not args.folder:
        parser.error("give the folder of the source files, or --list")
    args.out.mkdir(parents=True, exist_ok=True)
    # neighbours one after the other: they share a source file
    resorts.sort(key=lambda r: (math.floor(r["coord"]["lat"]), math.floor(r["coord"]["lng"])))
    one = partial(build_one, args.folder, args.out)
    with ProcessPoolExecutor() as pool:
        blocks = dict(pool.map(one, resorts, chunksize=8))
    if not args.only:
        lines = ",\n".join(f"  {json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(blocks.items()))
        INDEX.write_text(f"{{\n{lines}\n}}\n")
        for old in args.out.glob("*.webp"):
            if old.stem.removesuffix("-shade") not in blocks:
                old.unlink()
    size = sum((args.out / f"{k}{s}.webp").stat().st_size for k in blocks for s in ("", "-shade"))
    print(f"{len(blocks)} blocks, {size / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
