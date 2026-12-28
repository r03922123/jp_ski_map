"""What `/parchment` draws under its live layers (SPEC-parchment-map): ink made from open data.

Two steps, both run by hand; the page itself asks nobody but our API. From pipeline/:

    uv run --frozen python -m hakuba_pipeline.parchment fetch \\
        --tiles ../infra/valhalla/custom_files/hakuba/valhalla_tiles.tar
    uv run --frozen python -m hakuba_pipeline.parchment build

- `fetch` asks Overpass once and writes `data/parchment_osm.json`: peaks, huts, trailheads, lakes,
  rivers, the railway, lift stations, the summer trails between named places, and the walks between
  neighbouring ski bases (Valhalla's route on our own tiles).
- `build` needs only files of this repo. It draws that snapshot, `data/ski_lines.json` and the
  committed Copernicus GLO-30 heights (`hakuba-dem-v1.pmtiles`) on the sheet, and writes
  `apps/web/src/components/parchment/ink/*.json`. The tests build them again and compare.

Nothing is drawn that a source doesn't hold: a trail that no paths connect, or an id that is gone,
stops the run.
"""

import argparse
import heapq
import io
import json
import math
import re
import sys
from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from itertools import combinations, pairwise
from pathlib import Path
from typing import Any

import numpy as np
from hakuba_api.bus.models import load_stops
from hakuba_api.common import Coord, data_dir
from hakuba_api.places.refresh_lodging import fetch_overpass
from hakuba_api.routing.client import ValhallaClient
from numpy.typing import NDArray
from PIL import Image

from hakuba_pipeline.terrain import SIZE, read_pmtiles

Json = dict[str, Any]
Point = tuple[float, float]
Line = list[Point]
Array = NDArray[np.floating[Any]]

REPO = data_dir().parent
DEM = REPO / "apps/web/public/map/hakuba-dem-v1.pmtiles"
OUT = REPO / "apps/web/src/components/parchment/ink"
SNAPSHOT = data_dir() / "parchment_osm.json"

# --- The sheet: north up and true to scale, one unit is ten metres. project.ts has the same. ---
WEST, EAST, SOUTH, NORTH = 137.712, 137.98, 36.536, 36.806
PER_LNG, PER_LAT = 8928.0, 11097.0  # units a degree, at the valley's middle (36.67 N)
WIDTH, HEIGHT = round((EAST - WEST) * PER_LNG), round((NORTH - SOUTH) * PER_LAT)


def to_sheet(lng: float, lat: float) -> Point:
    return (lng - WEST) * PER_LNG, (NORTH - lat) * PER_LAT


def on_sheet(p: Point, margin: float = 0) -> bool:
    return -margin <= p[0] <= WIDTH + margin and -margin <= p[1] <= HEIGHT + margin


# --- fetch ---

QUERY = f"""[out:json][timeout:120][bbox:{SOUTH},{WEST},{NORTH},{EAST}];
(
 node["natural"="peak"]["name"];
 nwr["natural"="water"]["water"="lake"]["name"];
 nwr["natural"="water"]["name"="八方池"];
 way["waterway"="river"]["name"];
 nwr["tourism"="alpine_hut"]["name"];
 node["highway"="trailhead"];
 nwr["aerialway"="station"]["name"];
 node["railway"="station"]["name"];
 way["railway"="rail"][!"service"];
 way["highway"="path"]["sac_scale"];
 way["highway"="path"]["name"];
);
out body geom;"""

# Summer trails by the OpenStreetMap ids of their two ends. The way between them is the shortest
# one along mapped mountain paths; ends further than SNAP_M from a path stop the fetch.
TRAILS = (
    ("node/1596020186", "way/933358810"),  # Kashiwabara trailhead, Taneike hut
    ("node/10801846196", "node/4143341074"),  # Jizo-no-kashira, Goryu hut
    ("way/312064753", "way/697376616"),  # Happoike hut, Karamatsu hut
    ("way/375409887", "way/375648248"),  # Tsugaike hut, Hakuba-Oike hut
    ("way/375648248", "node/3268400982"),  # Hakuba-Oike hut, Mt. Shirouma
)
# this trailhead has no name of its own: it is where the named trail starts
NAMED_AFTER_TRAIL = {"node/1596020186": "way/146339705"}
SNAP_M = 80


def metres(a: Point, b: Point) -> float:
    """Between two (lng, lat) points, near enough inside one valley."""
    return math.hypot((a[0] - b[0]) * PER_LNG, (a[1] - b[1]) * PER_LAT) * 10


# English names where OpenStreetMap has none, or one that says "lake" twice
ENGLISH = {
    "青木湖": "Lake Aoki",
    "中綱湖": "Lake Nakatsuna",
    "木崎湖": "Lake Kizaki",
    "姫川": "Himekawa River",
    "松川": "Matsukawa River",
    "平川": "Hirakawa River",
    "地蔵の頭": "Jizo-no-kashira",
    "唐松岳頂上山荘": "Karamatsudake Sanso",
    "柏原新道": "Kashiwabara",
}


# ENGLISH for a lake alone: a station or a hut has the same name, and an English one of its own
LAKES_ENGLISH = {"白馬大池": "Hakuba Oike Pond"}


def lake_names(tags: Json) -> Json:
    names = _names(tags)
    return names | {"en": LAKES_ENGLISH.get(names["ja"], names["en"])}


def _names(tags: Json) -> Json:
    ja = tags.get("name")
    if ja in ENGLISH:
        return {"ja": ja, "en": ENGLISH[ja]}
    en = tags.get("name:en") or tags.get("name:ja-Latn")
    return {"ja": ja or en, "en": en or ja}


def _key(e: Json) -> str:
    return f"{e['type']}/{e['id']}"


def _line(points: Iterable[Json]) -> Line:
    return [(round(p["lon"], 6), round(p["lat"], 6)) for p in points if p]


def _centre(e: Json) -> Point:
    if "lat" in e:
        return round(e["lon"], 6), round(e["lat"], 6)
    b = e["bounds"]
    return round((b["minlon"] + b["maxlon"]) / 2, 6), round((b["minlat"] + b["maxlat"]) / 2, 6)


def _rings(e: Json) -> list[Line]:
    """A lake's outer shore, and its islands; a relation's ways are joined end to end."""
    if e["type"] == "way":
        return [_line(e["geometry"])]
    parts = [_line(m["geometry"]) for m in e["members"] if m["type"] == "way"]
    rings: list[Line] = []
    while parts:
        ring = parts.pop(0)
        while ring[0] != ring[-1]:
            i = next((i for i, p in enumerate(parts) if ring[-1] in (p[0], p[-1])), None)
            if i is None:
                raise ValueError(f"{_key(e)}: its shore is not closed")
            part = parts.pop(i)
            ring += (part if part[0] == ring[-1] else part[::-1])[1:]
        rings.append(ring)
    return rings


def shortest(paths: list[Json], a: Point, b: Point) -> Line:
    """The way from a to b along the paths."""
    at: dict[int, Point] = {}
    legs: dict[int, dict[int, float]] = defaultdict(dict)
    for e in paths:
        line = _line(e["geometry"])
        at.update(zip(e["nodes"], line, strict=True))
        for (i, p), (j, q) in pairwise(zip(e["nodes"], line, strict=True)):
            legs[i][j] = legs[j][i] = metres(p, q)
    start, goal = (min(at, key=lambda n: metres(at[n], p)) for p in (a, b))
    for p, n in ((a, start), (b, goal)):
        if metres(p, at[n]) > SNAP_M:
            raise ValueError(f"no mapped path within {SNAP_M} m of {p}")
    far, before, queue = {start: 0.0}, dict[int, int](), [(0.0, start)]
    while queue:
        so_far, n = heapq.heappop(queue)
        if n == goal:
            way = [n]
            while way[-1] != start:
                way.append(before[way[-1]])
            return [at[i] for i in reversed(way)]
        if so_far > far[n]:
            continue
        for m, leg in legs[n].items():
            if so_far + leg < far.get(m, math.inf):
                far[m], before[m] = so_far + leg, n
                heapq.heappush(queue, (far[m], m))
    raise ValueError(f"the mapped paths don't connect {a} and {b}")


def base_walks(tiles: Path) -> list[Json]:
    """The walks between neighbouring ski bases, from footpaths.json; their way is Valhalla's."""
    bases = {s.id: s for s in load_stops() if s.serves_resort_id and s.coord}
    known = json.loads((data_dir() / "bus" / "footpaths.json").read_text())["paths"]
    far = {
        (a, b): known[a][b]["distanceM"]
        for a, b in combinations(sorted(bases), 2)
        if b in known.get(a, {})
    }

    def leg(a: str, b: str) -> float:
        return far.get((min(a, b), max(a, b)), math.inf)

    routing = ValhallaClient("", tiles=str(tiles.resolve()))
    walks: list[Json] = []
    for (a, b), distance in far.items():
        # past another base on the way: that is two walks, already drawn
        if any(max(leg(a, c), leg(c, b)) < distance for c in bases if c not in (a, b)):
            continue
        ends = [bases[a], bases[b]]
        here, there = (Coord(lat=s.coord.lat, lng=s.coord.lng) for s in ends if s.coord)
        route = routing.route("walk", here, there)
        walks.append(
            {
                "from": {"id": a, "ja": ends[0].name.ja, "en": ends[0].name.en},
                "to": {"id": b, "ja": ends[1].name.ja, "en": ends[1].name.en},
                "distanceM": distance,
                "line": [(p[0], p[1]) for p in route.geometry.coordinates],
            }
        )
    return walks


def snapshot(elements: list[Json], walks: list[Json]) -> Json:
    by_key = {_key(e): e for e in elements}

    def tagged(key: str, value: str) -> list[Json]:
        return [e for e in elements if e.get("tags", {}).get(key) == value]

    def places(found: Iterable[Json], *also: str) -> list[Json]:
        return sorted(
            (
                {
                    "id": _key(e),
                    **_names(e["tags"]),
                    **{k: e["tags"][k] for k in also if k in e["tags"]},
                    "at": _centre(e),
                }
                for e in found
            ),
            key=lambda p: p["id"],
        )

    paths = tagged("highway", "path")
    ends: dict[str, Json] = {}
    for key in {k for pair in TRAILS for k in pair}:
        if key not in by_key:
            raise ValueError(f"{key} is gone from OpenStreetMap: look at TRAILS again")
        e = by_key[key]
        named = by_key[NAMED_AFTER_TRAIL[key]] if key in NAMED_AFTER_TRAIL else e
        ends[key] = {"id": key, **_names(named["tags"]), "at": _centre(e)}
        if named is not e:
            ends[key]["ja"] += " 登山口"
            ends[key]["en"] += " trailhead"
    heads = [e for e in tagged("highway", "trailhead") if "name" in e["tags"]]
    return {
        "_doc": "© OpenStreetMap contributors, ODbL 1.0. Made by "
        "`python -m hakuba_pipeline.parchment fetch`; see DATA-LICENSES.md.",
        "peaks": places(tagged("natural", "peak"), "ele"),
        "huts": places(tagged("tourism", "alpine_hut")),
        "trailheads": places(heads) + [ends[k] for k in sorted(NAMED_AFTER_TRAIL)],
        "liftStations": places(tagged("aerialway", "station")),
        "railStations": places(tagged("railway", "station")),
        "lakes": [
            {"id": _key(e), **lake_names(e["tags"]), "rings": _rings(e)}
            for e in sorted(tagged("natural", "water"), key=_key)
        ],
        "rivers": [
            {"id": _key(e), **_names(e["tags"]), "line": _line(e["geometry"])}
            for e in sorted(tagged("waterway", "river"), key=_key)
        ],
        "rail": [
            {"id": _key(e), "line": _line(e["geometry"])}
            for e in sorted(tagged("railway", "rail"), key=_key)
        ],
        "trails": [
            {
                "from": ends[a],
                "to": ends[b],
                "line": shortest(paths, ends[a]["at"], ends[b]["at"]),
            }
            for a, b in TRAILS
        ],
        "walks": walks,
    }


# --- build: the lines ---


def simplify(line: Line, off: float) -> Line:
    """Douglas-Peucker: no dropped point was further than `off` from what is left."""
    if len(line) < 3:
        return line
    (ax, ay), (bx, by) = line[0], line[-1]
    dx, dy = bx - ax, by - ay
    long = math.hypot(dx, dy)

    def away(p: Point) -> float:
        if not long:
            return math.hypot(p[0] - ax, p[1] - ay)
        t = min(1, max(0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / long**2))
        return math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)

    i = max(range(1, len(line) - 1), key=lambda i: away(line[i]))
    if away(line[i]) <= off:
        return [line[0], line[-1]]
    return simplify(line[: i + 1], off)[:-1] + simplify(line[i:], off)


def _n(v: float) -> str:
    return f"{round(v, 1):g}" if round(v, 1) else "0"


def path_of(line: Line) -> str:
    """An SVG path to a tenth of a unit (a metre). Steps from point to point make a smaller file."""
    points = [(round(x, 1), round(y, 1)) for x, y in line]
    x, y = points[0]
    steps = [f"{_n(q[0] - p[0])} {_n(q[1] - p[1])}" for p, q in pairwise(points)]
    return f"M{_n(x)} {_n(y)}" + (f"l{' '.join(steps)}" if steps else "").replace(" -", "-")


def drawn(line: Iterable[Sequence[float]], off: float) -> Line:
    return simplify([to_sheet(p[0], p[1]) for p in line], off)


CJK = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")


def both_names(name: str | None) -> Json:
    """OpenSkiMap joins a line's names with commas, in no fixed order."""
    parts = [p.strip() for p in (name or "").split(",") if p.strip()]
    ja = next((p for p in parts if CJK.search(p)), None)
    en = next((p for p in parts if not CJK.search(p)), None)
    return {"ja": ja or en, "en": en or ja} if parts else {}


LINK_REACH = 45.0  # units each way from where the two resorts' runs meet


def clip_from(line: Line, i: int, reach: float) -> Line:
    """The part of a line within `reach` along it of its point i."""

    def one_way(points: Line) -> Line:
        out, left = [points[0]], reach
        for a, b in pairwise(points):
            leg = math.dist(a, b)
            if leg >= left:
                t = left / leg
                return [*out, (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)]
            out.append(b)
            left -= leg
        return out

    return one_way(line[i::-1])[::-1] + one_way(line[i:])[1:]


def links(features: list[Json]) -> list[Json]:
    """Where runs of two resorts share a point of the map: one can ski from one to the other.

    Runs alone count; that a lift starts at the other's run says less.
    """
    runs = [
        f
        for f in features
        if f["properties"]["kind"] == "run" and f["geometry"]["type"] == "LineString"
    ]
    at: dict[Point, list[tuple[Json, int]]] = defaultdict(list)
    for f in runs:
        for i, c in enumerate(f["geometry"]["coordinates"]):
            at[(c[0], c[1])].append((f, i))
    found: list[Json] = []
    for where, here in sorted(at.items()):
        ids = sorted({f["properties"]["resortId"] for f, _ in here})
        if len(ids) != 2:
            continue
        found.append(
            {
                "resorts": ids,
                "at": to_sheet(*where),
                "parts": [
                    clip_from(
                        [to_sheet(c[0], c[1]) for c in f["geometry"]["coordinates"]], i, LINK_REACH
                    )
                    for f, i in here
                ],
            }
        )
    return found


# --- build: the ground ---


class Ground:
    """Heights of the committed terrain, smoothed to about 60 m, by sheet position."""

    ZOOM = 12

    def __init__(self, path: Path = DEM) -> None:
        header, _, tiles = read_pmtiles(path)
        self.bounds = header["bounds"]
        own = {(x, y): body for (z, x, y), body in tiles.items() if z == self.ZOOM}
        self.x0, self.y0 = min(x for x, _ in own), min(y for _, y in own)
        across = max(x for x, _ in own) - self.x0 + 1
        down = max(y for _, y in own) - self.y0 + 1
        heights = np.zeros((down * SIZE, across * SIZE))
        for (x, y), body in own.items():
            r, c = (y - self.y0) * SIZE, (x - self.x0) * SIZE
            with Image.open(io.BytesIO(body)) as im:
                rgb = np.asarray(im.convert("RGB"), dtype=float)
            heights[r : r + SIZE, c : c + SIZE] = rgb @ (256, 1, 1 / 256) - 32768
        for _ in range(3):
            p = np.pad(heights, 1, mode="edge")
            heights = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 8 + p[
                1:-1, 1:-1
            ] / 2
        self.heights = heights
        lat = math.radians((SOUTH + NORTH) / 2)
        # units a pixel
        self.step = 40075016.686 * math.cos(lat) / (2**self.ZOOM * SIZE) / 10
        self.dy, self.dx = np.gradient(heights, self.step * 10)

    def _pixel(self, p: Point) -> tuple[float, float]:
        lng, lat = WEST + p[0] / PER_LNG, NORTH - p[1] / PER_LAT
        n = 2**self.ZOOM * SIZE
        x = (lng + 180) / 360 * n - self.x0 * SIZE - 0.5
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
        return y - self.y0 * SIZE - 0.5, x

    def _read(self, grid: Array, p: Point) -> float:
        r, c = self._pixel(p)
        i, j = int(r), int(c)
        u, v = r - i, c - j
        g = grid[i : i + 2, j : j + 2]
        return float(
            (g[0, 0] * (1 - v) + g[0, 1] * v) * (1 - u) + (g[1, 0] * (1 - v) + g[1, 1] * v) * u
        )

    def holds(self, p: Point) -> bool:
        west, south, east, north = self.bounds
        lng, lat = WEST + p[0] / PER_LNG, NORTH - p[1] / PER_LAT
        edge = 0.0012  # about 100 m: past it the smoothing has mixed in the cut's zeros
        return west + edge < lng < east - edge and south + edge < lat < north - edge

    def height(self, p: Point) -> float:
        return self._read(self.heights, p)

    def fall(self, p: Point) -> Point:
        """Metres down per metre, towards the east and the south of the sheet."""
        return -self._read(self.dx, p), -self._read(self.dy, p)


def lerp(v: float, lo: float, hi: float, at_lo: float, at_hi: float) -> float:
    t = min(1, max(0, (v - lo) / (hi - lo)))
    return at_lo + (at_hi - at_lo) * t


FLAT_DEG, STEEP_DEG = 11.0, 42.0
WEIGHTS = (24.0, 36.0)  # slopes, in degrees, where a stroke gets heavier
SHADE_DEG = 9.0  # the light is in the north-west: a slope facing away is inked as if this steeper
CELL = 300  # units: strokes are kept in squares, so that a browser skips the ones out of view

Stroke = tuple[Point, Point, float]  # from the contour, downhill, and how steep it is inked


def hachures(
    ground: Ground,
    interval_m: float,
    close: float,
    wide: float,
    inside: Callable[[Point], bool] | None = None,
) -> list[Stroke]:
    """Strokes straight down the slope, in rows along the contour lines: close together where it is
    steep, far apart where it is gentle, none on the flat. The side away from the light is a
    little darker, so that a ridge reads as one.
    """
    rng = np.random.default_rng(1)  # the same hand every time
    step = close * 0.8
    grid: dict[tuple[int, int], list[Point]] = defaultdict(list)
    strokes: list[Stroke] = []
    for row in range(int(HEIGHT / step)):
        jitter = rng.random((int(WIDTH / step), 2))
        for col, (jx, jy) in enumerate(jitter):
            p = ((col + jx) * step, (row + jy) * step)
            if not ground.holds(p) or (inside is not None and not inside(p)):
                continue
            # onto the nearest contour
            level = round(ground.height(p) / interval_m) * interval_m
            for _ in range(3):
                fx, fy = ground.fall(p)
                g2 = fx * fx + fy * fy
                if g2 < 0.01:
                    break
                k = (ground.height(p) - level) / g2 / 10
                p = (p[0] + fx * k, p[1] + fy * k)
                if not ground.holds(p) or not on_sheet(p):
                    break
            else:
                fx, fy = ground.fall(p)
                g = math.hypot(fx, fy)
                deg = math.degrees(math.atan(g))
                if deg < FLAT_DEG or abs(ground.height(p) - level) > interval_m / 8:
                    continue
                # +1 where the ground falls to the south-east, -1 to the north-west
                deg += SHADE_DEG * (fx + fy) / g / math.sqrt(2)
                apart = lerp(deg, FLAT_DEG, STEEP_DEG, wide, close)
                cx, cy = int(p[0] // wide), int(p[1] // wide)
                if any(
                    math.dist(p, q) < apart
                    for i in (cx - 1, cx, cx + 1)
                    for j in (cy - 1, cy, cy + 1)
                    for q in grid.get((i, j), ())
                ):
                    continue
                grid[cx, cy].append(p)
                # most of the way to the next contour
                run = min(interval_m / g / 10 * 0.78, wide * 1.5) * (0.85 + 0.3 * float(jx))
                end = (p[0] + fx / g * run, p[1] + fy / g * run)
                # the slope may end sooner, at a stream: no stroke goes up the other side
                while run > 1 and (
                    not ground.holds(end)
                    or ground.height(p) - ground.height(end) < run * 10 * g * 0.4
                ):
                    run *= 0.7
                    end = (p[0] + fx / g * run, p[1] + fy / g * run)
                if run <= 1:
                    continue
                strokes.append((p, end, deg))
    return strokes


def inked(strokes: list[Stroke]) -> list[Json]:
    """The strokes as SVG paths: one for each square and weight."""
    squares: dict[tuple[int, int, int], list[Stroke]] = defaultdict(list)
    for s in strokes:
        (x, y), _, deg = s
        squares[int(y // CELL), int(x // CELL), sum(deg >= w for w in WEIGHTS)].append(s)
    out: list[Json] = []
    for (_, _, weight), own in sorted(squares.items()):
        # neighbours after each other: short steps, and a smaller file
        own.sort(key=lambda s: (int(s[0][1] // 20), s[0][0]))
        px = py = 0
        d: list[str] = []
        for a, b, _ in own:
            (ax, ay), (bx, by) = ((round(v[0]), round(v[1])) for v in (a, b))
            if (ax, ay) == (bx, by):
                continue
            d.append(f"m{ax - px} {ay - py}l{bx - ax} {by - ay}".replace(" -", "-"))
            px, py = bx, by
        if d:
            out.append({"w": weight, "d": "".join(d)})
    return out


# --- build: all of it ---

NEAR = 150.0  # units round a ski line where the close-up strokes are drawn


def near_lines(features: list[Json]) -> Callable[[Point], bool]:
    size = 20
    marked: set[tuple[int, int]] = set()
    reach = int(NEAR // size)
    for f in features:
        g = f["geometry"]
        line = g["coordinates"] if g["type"] == "LineString" else g["coordinates"][0]
        for c in line:
            x, y = to_sheet(c[0], c[1])
            for i in range(-reach, reach + 1):
                for j in range(-reach, reach + 1):
                    if i * i + j * j <= reach * reach:
                        marked.add((int(x // size) + i, int(y // size) + j))

    def near(p: Point) -> bool:
        return (int(p[0] // size), int(p[1] // size)) in marked

    return near


def _place(p: Json, kind: str) -> Json:
    x, y = to_sheet(*p["at"])
    out = {"id": p["id"], "kind": kind, "ja": p["ja"], "en": p["en"], "x": round(x), "y": round(y)}
    if ele := re.match(r"\d+", p.get("ele", "")):
        out["m"] = int(ele[0])
    return out


def build_places(osm: Json) -> list[Json]:
    out: list[Json] = []
    seen: list[Json] = []
    kinds = {
        "peaks": "peak",
        "huts": "hut",
        "trailheads": "trailhead",
        "liftStations": "station",
        "railStations": "rail",
    }
    for key, kind in kinds.items():
        for p in osm[key]:
            place = _place(p, kind)
            if not on_sheet((place["x"], place["y"])):
                continue
            # a hut mapped as two houses is one hut
            if any(q["ja"] == place["ja"] and math.dist(q["at"], p["at"]) < 0.002 for q in seen):
                continue
            seen.append({"ja": place["ja"], "at": p["at"]})
            out.append(place)
    return out


def build_lines(osm: Json, features: list[Json], ground: Ground) -> Json:
    ski: list[Json] = []
    for f in features:
        p, g = f["properties"], f["geometry"]
        area = g["type"] == "Polygon"
        line = drawn(g["coordinates"][0] if area else g["coordinates"], 0.15)
        if p["kind"] == "lift" and ground.height(line[0]) > ground.height(line[-1]):
            line.reverse()  # from the bottom station up
        ski.append(
            {
                "id": p["id"][:7],
                "resort": p["resortId"],
                "kind": p["kind"],
                **({"type": p["liftType"]} if p["liftType"] else {}),
                **({"level": p["difficulty"]} if p["difficulty"] else {}),
                **both_names(p["name"]),
                "d": path_of(line) + ("Z" if area else ""),
            }
        )
    rivers: dict[str, Json] = {}
    for r in osm["rivers"]:
        line = [p for p in drawn(r["line"], 0.6) if on_sheet(p, 60)]
        if len(line) < 2:
            continue
        own = rivers.setdefault(r["ja"], {"ja": r["ja"], "en": r["en"], "long": 0.0, "lines": []})
        own["en"] = r["en"] if r["en"] != r["ja"] else own["en"]
        own["long"] += sum(math.dist(a, b) for a, b in pairwise(line))
        own["lines"].append(line)
    return {
        "ski": ski,
        "links": [
            {
                "resorts": k["resorts"],
                "x": round(k["at"][0]),
                "y": round(k["at"][1]),
                "d": "".join(path_of(p) for p in k["parts"]),
            }
            for k in links(features)
        ],
        "trails": [
            {
                "from": _place(t["from"], "end"),
                "to": _place(t["to"], "end"),
                "d": path_of(drawn(t["line"], 0.5)),
            }
            for t in osm["trails"]
        ],
        "walks": [
            {
                "from": w["from"],
                "to": w["to"],
                "m": w["distanceM"],
                "d": path_of(drawn(w["line"], 0.1)),
            }
            for w in osm["walks"]
        ],
        "lakes": [
            {
                "ja": k["ja"],
                "en": k["en"],
                **dict(zip("xy", map(round, _middle(k["rings"][0])), strict=True)),
                "size": round(_size(k["rings"][0])),
                "d": "".join(path_of(drawn(r, 0.3)) + "Z" for r in k["rings"]),
            }
            for k in osm["lakes"]
            if on_sheet(_middle(k["rings"][0]))
        ],
        # the ones a map this size would show
        "rivers": [
            {
                "ja": r["ja"],
                "en": r["en"],
                "long": round(r["long"]),
                "d": "".join(path_of(p) for p in r["lines"]),
            }
            for r in rivers.values()
            if r["long"] >= 300
        ],
        "rail": "".join(path_of(drawn(r["line"], 0.4)) for r in osm["rail"]),
    }


def _middle(ring: Line) -> Point:
    points = [to_sheet(*p) for p in ring]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2


def _size(ring: Line) -> float:
    points = [to_sheet(*p) for p in ring]
    return math.sqrt(abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in pairwise(points))) / 2)


def build(osm: Json, features: list[Json], ground: Ground) -> dict[str, Json]:
    """The files of ink/, by name."""
    near = near_lines(features)
    far = hachures(ground, 100, 6, 30)
    return {
        "lines": build_lines(osm, features, ground),
        "places": {
            "sheet": {"width": WIDTH, "height": HEIGHT},
            "origin": {"west": WEST, "north": NORTH, "perLng": PER_LNG, "perLat": PER_LAT},
            "places": build_places(osm),
        },
        "ground": {
            "away": inked([s for s in far if not near(s[0])]),
            "near": inked([s for s in far if near(s[0])]),
        },
        "ground-close": {"near": inked(hachures(ground, 40, 3.8, 12, near))},
    }


def text(data: Json) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hakuba_pipeline.parchment")
    steps = parser.add_subparsers(dest="step", required=True)
    get = steps.add_parser("fetch", help="ask Overpass, write data/parchment_osm.json")
    get.add_argument("--tiles", type=Path, required=True, help="Valhalla's tile archive")
    steps.add_parser("build", help="write apps/web/src/components/parchment/ink/")
    args = parser.parse_args(argv)
    if args.step == "fetch":
        osm = snapshot(fetch_overpass(QUERY)["elements"], base_walks(args.tiles))
        SNAPSHOT.write_text(text(osm).replace('},{"', '},\n{"'))
        print({k: len(v) for k, v in osm.items() if k != "_doc"})
        return 0
    features = json.loads((data_dir() / "ski_lines.json").read_text())["features"]
    OUT.mkdir(exist_ok=True)
    for name, data in build(json.loads(SNAPSHOT.read_text()), features, Ground()).items():
        body = text(data)
        (OUT / f"{name}.json").write_text(body)
        print(f"{name}.json: {len(body.encode()) / 1000:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
