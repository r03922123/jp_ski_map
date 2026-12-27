"""The Hakuba block's terrain: elevation GeoTIFFs to two PMTiles files (SPEC-hakuba-table T1).

- `hakuba-dem-v1.pmtiles`: heights as Terrarium WebP, zero outside the block, so 3D terrain ends
  in a straight cut like a model on a table.
- `hakuba-shade-v1.pmtiles`: the ground as a picture, its shading worked out here at full quality
  (light from three sides, ambient occlusion). The style draws forest, water and roads over it.

Browsers keep a file for good, so a changed one needs a new number: here, in
apps/web/scripts/build-map-style.mjs and in apps/web/public/sw.js.

The source files are downloaded by hand (DATA-LICENSES.md, "Terrain"); this reads local files
only. From pipeline/:

    uv run --frozen python -m hakuba_pipeline.terrain N36E137.tif N36E138.tif \\
        --out ../apps/web/public/map

It stops if a height is missing or impossible, or if the result is not the committed
`pipeline/terrain.fingerprint.json`; `--accept` writes that file for a wanted change. `--check`
tests the committed files alone (CI does, and scripts/deploy-vercel.sh compares their hashes).
"""

import argparse
import hashlib
import io
import json
import math
import struct
import sys
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from itertools import accumulate
from pathlib import Path
from typing import Any, cast

import numpy as np
from numpy.typing import NDArray
from PIL import Image

Array = NDArray[np.floating[Any]]
Zxy = tuple[int, int, int]

SIZE = 256
CUT_ZOOM = 14  # the block's edges lie on this zoom's tile edges
DEM_ZOOMS = range(8, 13)  # z12 is 30.6 m a pixel here: the source's own 30 m
SHADE_ZOOMS = range(8, 15)
FAR_ZOOM = 12  # beyond the block the shading stops here
HEIGHT_STEP_M = 0.25  # the source is good to a few metres
HEIGHT_RANGE_M = (-50.0, 3200.0)  # the valley's highest summit is under 3,000 m
FINGERPRINT = Path(__file__).parents[2] / "terrain.fingerprint.json"
FLAT = (243, 247, 251)  # level ground, and the style's background
# the ground's colour by brightness, from deep shadow to full sun (the style's winter palette)
TONES = (
    (0.0, (52, 74, 104)),
    (0.45, (122, 148, 178)),
    (0.8, (202, 216, 230)),
    (1.0, FLAT),
    (1.25, (255, 255, 255)),
)
NOTICE = (
    "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space "
    "GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. "
    "The organisations in charge of the Copernicus programme by law or by delegation do not "
    "incur any liability for any use of the Copernicus WorldDEM-30."
)


@dataclass(frozen=True)
class Grid:
    """Heights in metres on a latitude/longitude grid, row 0 in the north."""

    heights: NDArray[np.float32]
    west: float
    north: float
    step: float  # degrees


@dataclass(frozen=True)
class Box:
    """Whole-world pixels at one zoom; right and bottom are outside."""

    left: int
    top: int
    right: int
    bottom: int


@dataclass(frozen=True)
class Block:
    """An area in tiles of CUT_ZOOM; right and bottom are outside."""

    left: int
    top: int
    right: int
    bottom: int

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        """West, south, east, north."""
        n = 2**CUT_ZOOM * SIZE
        north, west = _latlng(np.array(self.top * SIZE), np.array(self.left * SIZE), n)
        south, east = _latlng(np.array(self.bottom * SIZE), np.array(self.right * SIZE), n)
        return float(west), float(south), float(east), float(north)

    def pixels(self, zoom: int, ring: int = 0) -> Box:
        """The block at a zoom; with `ring`, the whole tiles it touches and that many more."""
        k = SIZE * 2.0 ** (zoom - CUT_ZOOM)
        box = (self.left * k, self.top * k, self.right * k, self.bottom * k)
        if not ring:
            return Box(*(round(v) for v in box))
        lo = [(math.floor(v / SIZE) - ring) * SIZE for v in box[:2]]
        hi = [(math.ceil(v / SIZE) + ring) * SIZE for v in box[2:]]
        return Box(*lo, *hi)


BLOCK = Block(14459, 6386, 14472, 6403)  # 137.703-137.988 E, 36.548-36.848 N
SURROUND = Block(14444, 6380, 14488, 6412)  # what the flat map shades beyond the block


def _latlng(y: Array, x: Array, n: float) -> tuple[Array, Array]:
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / n))))
    return lat, x / n * 360 - 180


def load(paths: list[Path]) -> tuple[Grid, dict[str, str]]:
    """One-degree tiles side by side, west to east, and the hash of each file."""
    parts: list[Grid] = []
    for path in paths:
        with Image.open(path) as im:
            tags = cast(dict[int, tuple[float, ...]], getattr(im, "tag_v2"))  # noqa: B009
            step, west, north = tags[33550][0], *tags[33922][3:5]  # GeoTIFF: pixel size, corner
            parts.append(Grid(np.asarray(im, dtype=np.float32), west, north, step))
    parts.sort(key=lambda g: g.west)
    if any(p.north != parts[0].north or p.step != parts[0].step for p in parts):
        raise ValueError("the files must share one row of the source's grid")
    first = parts[0]
    grid = Grid(np.hstack([p.heights for p in parts]), first.west, first.north, first.step)
    return grid, {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


def _cubic(f: Array) -> list[Array]:
    """Catmull-Rom weights: smooth between the source's points, and through each of them."""
    return [
        ((-0.5 * f + 1) * f - 0.5) * f,
        (1.5 * f - 2.5) * f * f + 1,
        ((-1.5 * f + 2) * f + 0.5) * f,
        (0.5 * f - 0.5) * f * f,
    ]


def sample(grid: Grid, lat: Array, lng: Array) -> Array:
    """Heights at points. A cell's height is at its centre."""
    row = (grid.north - lat) / grid.step - 0.5
    col = (lng - grid.west) / grid.step - 0.5
    r, c = np.floor(row).astype(int), np.floor(col).astype(int)
    rows, cols = grid.heights.shape
    out = np.zeros(np.broadcast(lat, lng).shape)
    for i, wr in enumerate(_cubic(row - r)):
        for j, wc in enumerate(_cubic(col - c)):
            at = grid.heights[np.clip(r + i - 1, 0, rows - 1), np.clip(c + j - 1, 0, cols - 1)]
            out += wr * wc * at
    return out


def raster(grid: Grid, zoom: int, box: Box) -> Array:
    """Heights for every Web Mercator pixel of a box."""
    y, x = np.mgrid[box.top : box.bottom, box.left : box.right] + 0.5
    return sample(grid, *_latlng(y, x, 2**zoom * SIZE))


def check_heights(heights: Array, where: str) -> None:
    """A hole in the source must stop the build: `cut` would turn it into sea level."""
    lo, hi = HEIGHT_RANGE_M
    bad = ~np.isfinite(heights) | (heights < lo) | (heights > hi)
    if bad.any():
        raise ValueError(f"{where}: {int(bad.sum())} heights missing or outside {lo:g} to {hi:g} m")


def cut(heights: Array, zoom: int) -> Array:
    """`heights` over BLOCK.pixels(zoom, ring=1), zero outside the block."""
    box, inside = BLOCK.pixels(zoom, ring=1), BLOCK.pixels(zoom)
    out = np.zeros_like(heights)
    part = np.s_[
        inside.top - box.top : inside.bottom - box.top,
        inside.left - box.left : inside.right - box.left,
    ]
    out[part] = np.maximum(heights[part], 0)
    return out


def terrarium(heights: Array, step: float) -> NDArray[np.uint8]:
    """Height = R * 256 + G + B / 256 - 32768, rounded to `step` metres."""
    v = np.round((np.round(heights / step) * step + 32768) * 256).astype(np.uint32)
    return np.dstack([v >> 16, (v >> 8) & 255, v & 255]).astype(np.uint8)


def _normal(heights: Array, metres: float) -> tuple[Array, Array, Array]:
    dy, dx = np.gradient(heights, metres)
    length = np.sqrt(dx * dx + dy * dy + 1)
    return -dx / length, dy / length, 1 / length  # east, north, up


def shade(heights: Array, metres: float) -> Array:
    """Brightness, 1 on the flat: a main light in the north-west and two weaker ones."""
    east, north, up = _normal(heights, metres)
    total = np.zeros_like(heights)
    for azimuth, altitude, weight in ((315, 42, 0.68), (255, 38, 0.2), (15, 38, 0.12)):
        a, h = math.radians(azimuth), math.radians(altitude)
        lit = (
            east * math.sin(a) * math.cos(h) + north * math.cos(a) * math.cos(h) + up * math.sin(h)
        )
        total += weight * np.maximum(lit, 0) / math.sin(h)
    return total


def openness(heights: Array, metres: float, reach_m: float = 2400) -> Array:
    """Ambient occlusion: how much sky each point sees, 1 on a plain, over 16 directions."""
    sky = np.zeros_like(heights)
    pad = math.ceil(reach_m / metres)
    around = np.pad(heights, pad, mode="edge")
    rows, cols = heights.shape
    distances = [d for d in (60 * 1.6**i for i in range(9)) if d <= reach_m]
    for k in range(16):
        a = 2 * math.pi * k / 16
        steepest = np.zeros_like(heights)
        for d in distances:
            r, c = round(-math.cos(a) * d / metres), round(math.sin(a) * d / metres)
            if r or c:
                there = around[pad + r : pad + r + rows, pad + c : pad + c + cols]
                run = math.hypot(r, c) * metres
                steepest = np.maximum(steepest, (there - heights) / run)
        sky += 1 / (1 + steepest**2)  # cos² of the horizon's height
    return sky / 16


def calm(heights: Array, metres: float) -> Array:
    """The source sees roofs and trees: smooth them away on flat ground, keep every ridge."""
    smooth = heights
    for _ in range(max(1, round((45 / metres) ** 2 / 2))):
        padded = np.pad(smooth, 1, mode="edge")
        smooth = (padded[:-2] + 2 * padded[1:-1] + padded[2:]) / 4
        smooth = (smooth[:, :-2] + 2 * smooth[:, 1:-1] + smooth[:, 2:]) / 4
    dy, dx = np.gradient(smooth, metres)
    steep = np.clip((np.hypot(dx, dy) - 0.08) / 0.17, 0, 1)
    return heights * steep + smooth * (1 - steep)


def ground(heights: Array, metres: float) -> Array:
    """The ground's colour, white in the sun and dark blue in the shade."""
    heights = calm(heights, metres)
    tone = shade(heights, metres) * (0.35 + 0.65 * openness(heights, metres))
    at = [t for t, _ in TONES]
    return np.dstack([np.interp(tone, at, [c[i] for _, c in TONES]) for i in range(3)])


def halve(a: Array) -> Array:
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4


def webp(pixels: NDArray[np.uint8], **how: Any) -> bytes:
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, "WEBP", method=6, **how)
    return out.getvalue()


def split(
    pixels: NDArray[np.uint8], zoom: int, box: Box, encode: Callable[[NDArray[np.uint8]], bytes]
):
    """The tiles of an image that covers whole tiles."""
    return {
        (zoom, (box.left + c) // SIZE, (box.top + r) // SIZE): encode(
            pixels[r : r + SIZE, c : c + SIZE]
        )
        for r in range(0, box.bottom - box.top, SIZE)
        for c in range(0, box.right - box.left, SIZE)
    }


def dem_tiles(grid: Grid, zooms: range = DEM_ZOOMS, step: float = HEIGHT_STEP_M):
    tiles: dict[Zxy, bytes] = {}
    for z in zooms:
        box = BLOCK.pixels(z, ring=1)
        # below the source's own zoom, average its pixels rather than pick every nth one
        fine = max(z, min(12, z + 2))
        k = 2 ** (fine - z)
        heights = raster(grid, fine, Box(*(v * k for v in vars(box).values())))
        for _ in range(fine - z):
            heights = halve(heights)
        pixels = terrarium(cut(heights, z), step)
        tiles |= split(pixels, z, box, partial(webp, lossless=True, quality=100))
    return tiles


def _from_edge(n: int) -> Array:
    """0, 1, 2 … up to the middle and back."""
    i = np.arange(n, dtype=float)
    return np.minimum(i, n - 1 - i)


def shade_tiles(grid: Grid, zooms: range = SHADE_ZOOMS, quality: int = 80):
    """Every zoom over the surroundings up to FAR_ZOOM, then the block alone."""

    def picture(area: Block, zoom: int) -> tuple[Array, Box]:
        if area is SURROUND:
            box = area.pixels(zoom)
        else:  # whole tiles at the lowest zoom too
            k = 2 ** (zoom - FAR_ZOOM - 1)
            box = Box(*(v * k for v in vars(area.pixels(FAR_ZOOM + 1, ring=1)).values()))
        lat, _ = _latlng(np.array((box.top + box.bottom) / 2), np.array(0.0), 2**zoom * SIZE)
        metres = 40075016.686 * math.cos(math.radians(float(lat))) / (2**zoom * SIZE)
        image = ground(raster(grid, zoom, box), metres)
        if area is SURROUND:  # fades into the plain map instead of ending in a line
            down, along = (_from_edge(n) for n in image.shape[:2])
            inside = np.clip(np.minimum(down[:, None], along[None, :]) / 160, 0, 1)[..., None]
            image = image * inside + np.array(FLAT) * (1 - inside)
        return image, box

    tiles: dict[Zxy, bytes] = {}
    for area, top, bottom in (
        (SURROUND, min(FAR_ZOOM, max(zooms)), min(zooms)),
        (BLOCK, max(zooms), FAR_ZOOM + 1),
    ):
        if top < bottom:
            continue
        image, box = picture(area, top)
        for z in range(top, bottom - 1, -1):
            # out to whole tiles; the edge's colour carries on
            k = [v // SIZE * SIZE for v in (box.left, box.top)]
            k += [math.ceil(v / SIZE) * SIZE for v in (box.right, box.bottom)]
            whole = Box(*k)
            frame = np.empty((whole.bottom - whole.top, whole.right - whole.left, 3))
            frame[:] = FLAT
            r, c = box.top - whole.top, box.left - whole.left
            frame[r : r + image.shape[0], c : c + image.shape[1]] = image
            image, box = frame, whole
            tiles |= split(np.round(image).astype(np.uint8), z, box, partial(webp, quality=quality))
            image, box = halve(image), Box(*(v // 2 for v in vars(box).values()))
    return tiles


# --- PMTiles version 3 (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) ---
# Directories are left uncompressed: a few hundred tiles need a few kilobytes, and the page's
# reader (apps/web/src/lib/pmtiles.ts) then needs no unzip step.

HEADER = struct.Struct("<8Q3Q6B4iB2i")


def tile_id(z: int, x: int, y: int) -> int:
    """A tile's place on the Hilbert curve, after all tiles of the lower zooms."""
    out = (4**z - 1) // 3
    s = 2**z // 2
    while s:
        rx, ry = int(x & s > 0), int(y & s > 0)
        out += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx:
                x, y = s - 1 - (x & (s - 1)), s - 1 - (y & (s - 1))
            x, y = y, x
        s //= 2
    return out


def _varint(n: int) -> bytes:
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes([*out, n])


def write_pmtiles(
    path: Path,
    tiles: dict[Zxy, bytes],
    bounds: tuple[float, float, float, float],
    metadata: dict[str, Any],
) -> None:
    """WebP tiles, one directory."""
    placed = sorted((tile_id(*zxy), body) for zxy, body in tiles.items())
    ids = [i for i, _ in placed]
    lengths = [len(b) for _, b in placed]
    directory = b"".join(
        [
            _varint(len(ids)),
            *(_varint(b - a) for a, b in zip([0, *ids], ids, strict=False)),
            *(_varint(1) for _ in ids),  # run lengths: every tile its own
            *(_varint(n) for n in lengths),
            # the first at 0 (stored plus one), each other right behind the one before
            *(_varint(0 if i else 1) for i in range(len(ids))),
        ]
    )
    if len(directory) > 16384 - 127:
        raise ValueError("too many tiles for one directory")
    about = json.dumps(metadata, ensure_ascii=False).encode()
    data = b"".join(b for _, b in placed)
    zooms = [z for z, _, _ in tiles]
    root_at, about_at = 127, 127 + len(directory)
    data_at = about_at + len(about)
    west, south, east, north = (round(v * 1e7) for v in bounds)
    header = b"PMTiles\x03" + HEADER.pack(
        *(root_at, len(directory), about_at, len(about)),
        *(data_at, 0, data_at, len(data)),  # no leaf directories
        *(len(ids), len(ids), len(ids)),
        *(1, 1, 1, 4, min(zooms), max(zooms)),  # clustered, no compression twice, WebP
        *(west, south, east, north, min(zooms)),
        *((west + east) // 2, (south + north) // 2),
    )
    path.write_bytes(header + directory + about + data)


def read_pmtiles(path: Path) -> tuple[dict[str, Any], dict[str, Any], dict[Zxy, bytes]]:
    """Header, metadata and tiles of a file that `write_pmtiles` made."""
    raw = path.read_bytes()
    h: tuple[int, ...] = HEADER.unpack(raw[8:127])
    at = h[0]

    def varint() -> int:
        nonlocal at
        n = shift = 0
        while True:
            b = raw[at]
            at += 1
            n |= (b & 127) << shift
            shift += 7
            if b < 128:
                return n

    count = varint()
    ids = accumulate([varint() for _ in range(count)])
    for _ in range(count):
        varint()
    lengths = [varint() for _ in range(count)]
    lo, hi = h[15], h[16]
    west, south, east, north = (v / 1e7 for v in h[17:21])
    # every tile the bounds can touch, so the file's numbers turn back into z, x, y
    by_id = {
        tile_id(z, x, y): (z, x, y)
        for z in range(lo, hi + 1)
        for x in range(2**z)[
            max(0, int((west + 180) / 360 * 2**z) - 2) : int((east + 180) / 360 * 2**z) + 3
        ]
        for y in range(2**z)[max(0, _row(north, z) - 2) : _row(south, z) + 3]
    }
    tiles: dict[Zxy, bytes] = {}
    start = h[6]
    for i, n in zip(ids, lengths, strict=True):
        tiles[by_id[i]] = raw[start : start + n]
        start += n
    header = {
        "min_zoom": lo,
        "max_zoom": hi,
        "tile_type": h[14],
        "bounds": (west, south, east, north),
    }
    return header, json.loads(raw[h[2] : h[2] + h[3]]), tiles


def _row(lat: float, z: int) -> int:
    return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**z)


def _source_window(grid: Grid) -> Array:
    """The source's own cells under the block, plus the two around it that sampling reads."""
    west, south, east, north = BLOCK.bounds
    r0, r1 = (int((grid.north - lat) / grid.step) for lat in (north, south))
    c0, c1 = (int((lng - grid.west) / grid.step) for lng in (west, east))
    rows, cols = grid.heights.shape
    if r0 < 0 or c0 < 0 or r1 >= rows or c1 >= cols:
        raise ValueError("the source does not cover the block")
    return grid.heights[max(r0 - 2, 0) : r1 + 3, max(c0 - 2, 0) : c1 + 3]


def fingerprint(folder: Path) -> dict[str, Any]:
    """What the two files hold. Every tile of the block must be there with possible heights.

    `heights` covers the decoded numbers, so it says whether the ground itself changed even when
    another image library packs the same ground into other bytes.
    """
    dem = folder / "hakuba-dem-v1.pmtiles"
    _, about, tiles = read_pmtiles(dem)
    digest = hashlib.sha256()
    for z in DEM_ZOOMS:
        box = BLOCK.pixels(z, ring=1)
        for y in range(box.top // SIZE, box.bottom // SIZE):
            for x in range(box.left // SIZE, box.right // SIZE):
                if (z, x, y) not in tiles:
                    raise ValueError(f"{dem.name}: tile {z}/{x}/{y} is missing")
                with Image.open(io.BytesIO(tiles[z, x, y])) as im:
                    rgb = np.asarray(im.convert("RGB"), dtype=np.float64)
                heights = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
                check_heights(heights, f"{dem.name} {z}/{x}/{y}")
                digest.update(heights.astype("<f8").tobytes())
    names = (dem.name, "hakuba-shade-v1.pmtiles")
    return {
        "sources": about["sources"],
        "heights": digest.hexdigest(),
        "files": {n: hashlib.sha256((folder / n).read_bytes()).hexdigest() for n in names},
    }


def compare(folder: Path, committed: Path) -> list[str]:
    """The parts of the committed fingerprint that the files don't match."""
    want, got = json.loads(committed.read_text()), fingerprint(folder)
    return [k for k in sorted({*want, *got}) if want.get(k) != got.get(k)]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hakuba_pipeline.terrain")
    parser.add_argument("sources", nargs="*", type=Path, help="one-degree elevation GeoTIFFs")
    parser.add_argument("--out", type=Path, required=True, help="the folder of the two files")
    parser.add_argument("--check", action="store_true", help="test the files in --out, build none")
    parser.add_argument("--accept", action="store_true", help="commit to this result")
    args = parser.parse_args(argv)
    if args.check == bool(args.sources):
        parser.error("give the source files, or --check without any")
    if not args.check:
        build(args.sources, args.out)
    if args.accept:
        FINGERPRINT.write_text(json.dumps(fingerprint(args.out), indent=2) + "\n")
    if wrong := compare(args.out, FINGERPRINT):
        print(f"terrain is not the committed one: {', '.join(wrong)} differ", file=sys.stderr)
        return 1
    print("terrain matches its fingerprint")
    return 0


def build(sources: list[Path], out: Path) -> None:
    grid, hashes = load(sources)
    check_heights(_source_window(grid), "the source under the block")
    about = {"attribution": NOTICE, "sources": hashes}
    for name, tiles, area in (
        ("hakuba-dem-v1", dem_tiles(grid), BLOCK),
        ("hakuba-shade-v1", shade_tiles(grid), SURROUND),
    ):
        path = out / f"{name}.pmtiles"
        write_pmtiles(path, tiles, area.bounds, {"name": name, **about})
        per_zoom: dict[int, list[int]] = {}
        for (z, _, _), body in tiles.items():
            per_zoom.setdefault(z, []).append(len(body))
        print(f"{path}: {path.stat().st_size / 1e6:.2f} MB, {len(tiles)} tiles")
        for z, sizes in sorted(per_zoom.items()):
            print(f"  z{z}: {len(sizes)} tiles, {sum(sizes) / 1e6:.2f} MB")


if __name__ == "__main__":
    sys.exit(main())
