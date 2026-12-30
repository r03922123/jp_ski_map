"""A block of terrain for every resort outside Hakuba Valley (SPEC-japan-resorts, "In 3D").

Each block has the proportions of Hakuba's (terrain.py BLOCK), so the page's table, light and
camera serve it at another place and size. For each resort two small files:

- `<id>.bin`: its heights about 30 m apart, in steps of STEP_M above the block's floor (`encode`).
  The page makes the 3D ground and the parchment map's slopes of them. Not a picture: some browsers
  change the pixels a page reads back, to stop tracking, and a height would be 256 m off.
- `<id>-shade.webp`: the same ground as a picture, shaded as Hakuba's (terrain.py `ground`).

and one line in `apps/web/src/lib/resort-blocks.json`: where the block lies, how high its floor is
and, on a low block, how many times its heights are drawn (`lift_of`). Browsers keep the files
for good, so changed ones need a new VERSION here and in apps/web/src/lib/block.ts. A low block's
address already carries its factor.

A resort with nothing mapped and no hill at its place, such as an indoor slope, gets the flag
`no_terrain` in the catalogue: the app offers no 3D table and no parchment map of it.

The source is Copernicus GLO-30 (DATA-LICENSES.md, "Terrain"), one GeoTIFF a square degree,
downloaded by hand. From pipeline/:

    uv run --frozen python -m hakuba_pipeline.resort_blocks --list
    uv run --frozen python -m hakuba_pipeline.resort_blocks FOLDER

`--list` names the files it needs; the build stops if one is missing.
"""

import argparse
import json
import math
import struct
import sys
import zlib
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
Line = tuple[float, ...]  # of the index: west, north, width, floor and, if not 1, the lift
REPO = data_dir().parent
VERSION = "v1"
FOLDER = REPO / "apps/web/public/map/resorts" / VERSION
FILES = (".bin", "-shade.webp")  # of each resort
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
LOW = 0.09  # highest to lowest over the width; four blocks in five have more, and stay as they are
MOST_LIFT = 3.0
SMOOTH_M = 20.0  # on a low block trees and houses are as high as the slopes
NO_HILL_M = 100  # lower than this within HILL_M of a resort without a mapped run: no terrain
HILL_M = 300
NO_TERRAIN = "no_terrain"  # as hakuba_api.japan.catalog has it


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


def lift_of(heights: Array, metres: float) -> float:
    """How many times a block's heights are drawn, so that a low hill can be seen on it: 1 from a
    relief of LOW over its width, more below, MOST_LIFT at most."""
    relief = float(heights.max() - heights.min()) / metres
    return round(min(MOST_LIFT, max(1.0, LOW / max(relief, 1e-6))), 2)


def blur(heights: Array, sigma: float) -> Array:
    """Gaussian, sigma in cells; the edge goes on as it ends."""
    reach = math.ceil(3 * sigma)
    if reach < 1:
        return heights
    weights = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    weights /= weights.sum()
    rows, cols = heights.shape
    padded = np.pad(heights, reach, mode="edge")
    down = np.zeros((rows, cols + 2 * reach))
    for i, w in enumerate(weights):
        down += w * padded[i : i + rows]
    out = np.zeros((rows, cols))
    for i, w in enumerate(weights):
        out += w * down[:, i : i + cols]
    return out


def raised(heights: Array, floor: float, lift: float, cell_m: float) -> Array:
    """The heights as drawn: smoother the more they are lifted, for that lifts the source's
    roughness too. With a lift of 1, the same array."""
    if lift == 1:
        return heights
    return floor + (blur(heights, SMOOTH_M * (lift - 1) / cell_m) - floor) * lift


def has_terrain(resort: Json, grid: Grid) -> bool:
    """Whether there is a slope to show: a mapped run or lift, or a hill at the resort's place."""
    if resort["bounds"]:
        return True
    c = resort["coord"]
    degree = HILL_M / (EARTH_M / 360)
    y, x = np.mgrid[-1:1:21j, -1:1:21j] * degree
    heights = sample(grid, c["lat"] + y, c["lng"] + x / math.cos(math.radians(c["lat"])))
    return float(heights.max() - heights.min()) >= NO_HILL_M


def flagged(rows: str, without: set[str]) -> str:
    """The catalogue's text with the flag on those resorts alone; its other flags stay."""
    resorts: list[Json] = json.loads(rows)
    for r in resorts:
        flags = [f for f in r["flags"] if f != NO_TERRAIN]
        r["flags"] = sorted([*flags, NO_TERRAIN] if r["id"] in without else flags)
    lines = (json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in resorts)
    return "[\n" + ",\n".join(lines) + "\n]\n"


def encode(heights: Array, floor: float) -> bytes:
    """Columns and rows as two little-endian 16-bit numbers, then zlib over what each height, row
    by row, is off the plane through its west, north and north-west neighbours (0 beyond the edge):
    zigzag, all low bytes, then all high ones. apps/web/src/lib/block.ts `heightsOf` reads it, and
    takes STEP_M to be 1 m."""
    steps = np.round((heights - floor) / STEP_M)
    if steps.min() < 1 or steps.max() > 32767:
        raise ValueError(f"heights {heights.min():g} to {heights.max():g} m over {floor:g} m")
    v = np.pad(steps.astype(np.int64), ((1, 0), (1, 0)))
    off = v[1:, 1:] - v[1:, :-1] - v[:-1, 1:] + v[:-1, :-1]
    zigzag = np.where(off >= 0, 2 * off, -2 * off - 1)
    if zigzag.max() > 65535:
        raise ValueError(f"a step of {np.abs(off).max()} between neighbours")
    rows, cols = steps.shape
    packed = (zigzag & 255).astype(np.uint8).tobytes() + (zigzag >> 8).astype(np.uint8).tobytes()
    return struct.pack("<HH", cols, rows) + zlib.compress(packed, 9)


def build_one(folder: Path, out: Path, resort: Json) -> tuple[str, Line, bool]:
    grid = source(folder, resort)
    s, floor = block_of(resort, grid)
    lat, lng, _ = s.points(CELL_M)
    heights = sample(grid, lat, lng)
    lo, hi = RANGE_M
    if not np.isfinite(heights).all() or heights.min() < lo or heights.max() > hi:
        raise ValueError(f"{resort['id']}: heights missing or outside {lo:g} to {hi:g} m")
    lift = lift_of(heights, s.metres)
    drawn = raised(heights, floor, lift, CELL_M)
    (out / f"{resort['id']}.bin").write_bytes(encode(drawn, floor))
    lat, lng, metres = s.points(SHADE_M)
    drawn = raised(sample(grid, lat, lng), floor, lift, metres)
    picture = np.round(ground(drawn, metres)).astype(np.uint8)
    (out / f"{resort['id']}-shade.webp").write_bytes(webp(picture, quality=65))
    west, north = s.x * 360 - 180, _lat(s.y)
    line = (round(west, 6), round(north, 6), round(s.width * 360, 6), floor)
    return resort["id"], line if lift == 1 else (*line, lift), has_terrain(resort, grid)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hakuba_pipeline.resort_blocks")
    parser.add_argument("folder", nargs="?", type=Path, help="where the source files are")
    parser.add_argument("--list", action="store_true", help="name the source files and stop")
    parser.add_argument("--only", action="append", help="these resorts alone, no index written")
    parser.add_argument("--out", type=Path, default=FOLDER, help="only prune the default folder")
    args = parser.parse_args(argv)
    catalogue = data_dir() / "japan_resorts.json"
    resorts: list[Json] = json.loads(catalogue.read_text(encoding="utf-8"))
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
        built = list(pool.map(one, resorts, chunksize=8))
    blocks = {k: line for k, line, _ in built}
    without = {k for k, _, hill in built if not hill}
    if not args.only:
        # The index only identifies our files in the default folder. A custom --out
        # may even be the source folder. Include the old WebP heights during migration.
        previous: dict[str, Line] = {}
        if args.out.resolve() == FOLDER.resolve() and INDEX.is_file():
            previous = json.loads(INDEX.read_text())
        lines = ",\n".join(f"  {json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(blocks.items()))
        INDEX.write_text(f"{{\n{lines}\n}}\n")
        text = catalogue.read_text(encoding="utf-8")
        catalogue.write_text(flagged(text, without), encoding="utf-8")
        if previous:
            known = {f"{k}{end}" for k in previous for end in (*FILES, ".webp")}
            kept = {f"{k}{end}" for k in blocks for end in FILES}
            obsolete = known - kept
            for old in args.out.iterdir():
                if old.name in obsolete and not old.is_symlink() and old.is_file():
                    old.unlink()
    size = sum((args.out / f"{k}{end}").stat().st_size for k in blocks for end in FILES)
    print(f"{len(blocks)} blocks, {size / 1e6:.1f} MB")
    print(f"{sum(len(v) > 4 for v in blocks.values())} low ones lifted")
    print(f"no terrain: {', '.join(sorted(without)) or 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
