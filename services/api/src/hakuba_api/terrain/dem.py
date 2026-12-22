"""Heights from AWS Terrain Tiles: fetch a Terrarium PNG, decode it, sample it.

The map draws its relief from the same tiles, so the profile and the map show one mountain.
"""

import math
import struct
import zlib
from dataclasses import dataclass

import httpx

from hakuba_api.common.timing import timed
from hakuba_api.common.upstream import USER_AGENT, UpstreamError

TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
ZOOM = 12  # about 31 m a pixel at Hakuba, the source survey's own detail (SRTM, 30 m)
SIZE = 256

Tile = tuple[int, int]  # x, y at ZOOM


@dataclass(frozen=True)
class Heights:
    """One tile's heights in metres, row by row from the north-west corner."""

    metres: list[float]

    def at(self, x: int, y: int) -> float:
        return self.metres[y * SIZE + x]


def _unfilter(raw: bytes, stride: int, bpp: int) -> bytes:
    """Undo PNG's per-row prediction (PNG spec, section 9).

    One loop per filter, not one loop that asks which filter: 7 tiles are 1.4 million bytes.
    """
    out = bytearray()
    prev = bytearray(stride)
    for start in range(0, len(raw), stride + 1):
        kind = raw[start]
        row = bytearray(raw[start + 1 : start + 1 + stride])
        if kind == 1:  # left
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif kind == 2:  # up
            row = bytearray([(v + b) & 0xFF for v, b in zip(row, prev, strict=True)])
        elif kind == 3:  # their average
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + (left + prev[i]) // 2) & 0xFF
        elif kind == 4:  # Paeth: whichever of left, up and up-left is nearest left + up - up-left
            for i in range(bpp):
                row[i] = (row[i] + prev[i]) & 0xFF
            for i in range(bpp, stride):
                a, b, c = row[i - bpp], prev[i], prev[i - bpp]
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                row[i] = (row[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 0xFF
        elif kind != 0:
            raise ValueError(f"unknown PNG filter {kind}")
        out += row
        prev = row
    return bytes(out)


def decode_terrarium(png: bytes) -> Heights:
    """A 256 px, 8-bit, non-interlaced RGB(A) PNG; anything else is a ValueError.

    Terrarium packs a height into the colour: R * 256 + G + B / 256 - 32768 metres.
    """
    if png[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    at, header, data = 8, b"", bytearray()
    while at + 8 <= len(png):
        length, kind = struct.unpack(">I4s", png[at : at + 8])
        body = png[at + 8 : at + 8 + length]
        if kind == b"IHDR":
            header = body
        elif kind == b"IDAT":
            data += body
        at += 12 + length
    if len(header) != 13:
        raise ValueError("no PNG header")
    width, height, depth, colour, _, _, interlace = struct.unpack(">IIBBBBB", header)
    if (width, height, depth, interlace) != (SIZE, SIZE, 8, 0) or colour not in (2, 6):
        raise ValueError(f"unexpected PNG: {width}x{height}, {depth} bit, colour {colour}")
    bpp = 3 if colour == 2 else 4
    stride = SIZE * bpp
    try:
        raw = zlib.decompress(bytes(data))
    except zlib.error as e:
        raise ValueError("broken PNG data") from e
    if len(raw) != SIZE * (stride + 1):
        raise ValueError("truncated PNG")
    px = _unfilter(raw, stride, bpp)
    return Heights(
        [px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768 for i in range(0, len(px), bpp)]
    )


def pixel(lat: float, lng: float) -> tuple[float, float]:
    """Web Mercator position in whole-world pixels at ZOOM."""
    n = 2**ZOOM * SIZE
    r = math.radians(lat)
    return (lng + 180) / 360 * n, (1 - math.asinh(math.tan(r)) / math.pi) / 2 * n


def _corners(lat: float, lng: float) -> tuple[int, int, float, float]:
    # a pixel's height is at its centre, hence the half
    x, y = pixel(lat, lng)
    x, y = x - 0.5, y - 0.5
    return math.floor(x), math.floor(y), x % 1, y % 1


def tiles_for(points: list[tuple[float, float]]) -> set[Tile]:
    """Every tile `sample` reads for these (lat, lng) points."""
    needed: set[Tile] = set()
    for lat, lng in points:
        x, y, _, _ = _corners(lat, lng)
        needed |= {((x + i) // SIZE, (y + j) // SIZE) for i in (0, 1) for j in (0, 1)}
    return needed


def sample(tiles: dict[Tile, Heights], lat: float, lng: float) -> float:
    """Height at a point, between its four nearest pixels."""
    x, y, fx, fy = _corners(lat, lng)

    def h(i: int, j: int) -> float:
        px, py = x + i, y + j
        return tiles[(px // SIZE, py // SIZE)].at(px % SIZE, py % SIZE)

    top = h(0, 0) * (1 - fx) + h(1, 0) * fx
    bottom = h(0, 1) * (1 - fx) + h(1, 1) * fx
    return top * (1 - fy) + bottom * fy


def fetch_tile(tile: Tile, client: httpx.Client) -> Heights:
    try:
        with timed("terrain-tiles"):
            r = client.get(
                TILE_URL.format(z=ZOOM, x=tile[0], y=tile[1]),
                headers={"User-Agent": USER_AGENT},
                timeout=8,
            )
        r.raise_for_status()
        return decode_terrarium(r.content)
    except (httpx.HTTPError, ValueError) as e:
        raise UpstreamError("terrain-tiles", str(e)) from e
