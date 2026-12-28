#!/usr/bin/env python3
"""Do the map's PMTiles files arrive in parts, byte for byte as committed? stdlib only.

    python3 scripts/probe_map_files.py https://jp-ski-map.vercel.app [folder of the committed files]

The app reads the header and directory (bytes 0-16383) and then single tiles. A server that ignores
Range, or serves an old file under the same name, breaks the terrain without any failed request.
"""

from __future__ import annotations

import sys
import urllib.error
import urllib.request
from pathlib import Path

from deploy_complete import bypass
from release_gate import tell_the_job_held_up

FIRST_READ = 16_384
TILES = 3
MAP = Path(__file__).resolve().parents[1] / "apps/web/public/map"


def tile_ranges(data: bytes) -> list[tuple[int, int]]:
    """Offset and length of every tile, from a PMTiles 3 file with one uncompressed directory."""
    if data[:8] != b"PMTiles\x03" or data[97] != 1:
        raise ValueError("not a PMTiles 3 file with an uncompressed directory")
    at, size, tiles_at = (int.from_bytes(data[i : i + 8], "little") for i in (8, 16, 56))
    numbers: list[int] = []
    value = shift = 0
    for byte in data[at : at + size]:
        value |= (byte & 127) << shift
        shift += 7
        if byte < 128:
            numbers.append(value)
            value = shift = 0
    n = numbers[0]
    lengths, offsets = numbers[1 + 2 * n : 1 + 3 * n], numbers[1 + 3 * n : 1 + 4 * n]
    out: list[tuple[int, int]] = []
    for length, offset in zip(lengths, offsets, strict=True):
        start = offset - 1 if offset else out[-1][0] + out[-1][1] - tiles_at  # 0: after the last
        out.append((tiles_at + start, length))
    return out


def sampled(ranges: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """The smallest, the middle and the largest tile: many are a few bytes of empty sea level."""
    by_size = sorted(ranges, key=lambda r: r[1])
    return [by_size[round(i * (len(by_size) - 1) / (TILES - 1))] for i in range(TILES)]


def wrong(status: int, content_range: str | None, body: bytes, data: bytes, at: int, n: int) -> str:
    """Why this answer is not that part of the file; empty when it is."""
    want = f"bytes {at}-{at + n - 1}/{len(data)}"
    if status != 206:
        return f"HTTP {status}, want 206"
    if content_range != want:
        return f"Content-Range {content_range}, want {want}"
    return "" if body == data[at : at + n] else "other bytes than the committed file"


class HeldUp(Exception):
    """Vercel's firewall answered, so nothing is known about the file."""


def ask(url: str, at: int, n: int) -> tuple[int, str | None, bytes]:
    request = urllib.request.Request(url, headers=bypass() | {"Range": f"bytes={at}-{at + n - 1}"})
    try:
        with urllib.request.urlopen(request, timeout=30) as answer:
            return answer.status, answer.headers.get("Content-Range"), answer.read()
    except urllib.error.HTTPError as e:
        if how := e.headers.get("x-vercel-mitigated"):
            raise HeldUp(how) from e
        return e.code, None, b""


def main() -> int:
    origin = sys.argv[1].rstrip("/")
    files = sorted((Path(sys.argv[2]) if len(sys.argv) > 2 else MAP).glob("*.pmtiles"))
    bad = [] if files else ["no .pmtiles file to check"]
    held_up = False
    for file in files:
        data = file.read_bytes()
        for at, n in [(0, FIRST_READ), *sampled(tile_ranges(data))]:
            try:
                why = wrong(*ask(f"{origin}/map/{file.name}", at, n), data, at, n)
            except HeldUp as e:
                held_up = True
                print(f"{file.name} {at}+{n}: held up by Vercel's firewall ({e})")
                continue
            print(f"{file.name} {at}+{n}: {why or 'ok'}")
            bad += [why] if why else []
    if held_up and not bad:
        tell_the_job_held_up()
    return 1 if bad or held_up else 0


if __name__ == "__main__":
    sys.exit(main())
