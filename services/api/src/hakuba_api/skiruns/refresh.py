"""Refresh data/ski_lines.json from OpenSkiMap: `python -m hakuba_api.skiruns.refresh`.

Run by hand, at most once a day (openskidata.org terms for automated downloads). Requests
never reach OpenSkiMap: the app reads this snapshot. See SPEC-ski-runs.md.
"""

import json
import math
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any, Literal

import httpx
from pydantic import BaseModel

from hakuba_api.catalog import load_resorts
from hakuba_api.common import HAKUBA_BBOX, USER_AGENT, Coord, data_dir, km
from hakuba_api.skiruns.models import Difficulty, LiftType, SkiLine, SkiLines
from hakuba_api.validate import validate_ski_lines

API = "https://api.openskimap.org/features.geojson"
Kind = Literal["run", "lift"]

# OpenSkiMap ski-area name → our resort id. Typed out, not fuzzy-matched, so a renamed area
# fails the refresh instead of silently dropping a resort. Exact match only: Cortina's name
# contains 白馬岩岳, which is Iwatake's. (Sakka's runs sit under Happo One.)
OPENSKIMAP_NAMES = {
    "爺ガ岳スキー場, Jiigatake Snow Resort": "jigatake",
    "鹿島槍スキー場, Kashimayari Snow Resort": "kashimayari",
    "白馬さのさか, Hakuba Sanosaka Snow Resort": "sanosaka",
    "白馬五竜, Hakuba Goryu": "goryu",
    "白馬47, Hakuba 47": "hakuba47",
    "白馬八方尾根, Hakuba Happo One": "happo-one",
    "白馬白馬岩岳, Hakuba Iwatake, 白馬岩岳": "iwatake",
    "栂池高原, Tsugaike Kogen": "tsugaike",
    "白馬乗鞍スキー場, Hakuba Norikura Onsen Ski Resort, はくばのりくらスキーじょう": "norikura",
    "白馬コルチナ, Hakuba Cortina, 白馬岩岳コルチナ": "cortina",
}
RUN_USES = {"downhill", "snow_park"}  # nordic and connection paths are out (v1)


# The OpenSkiMap answer, only the fields we keep. No defaults: OpenSkiMap warns its format may
# change, and a missing field must fail the refresh with its name, not write nulls.
class AreaProps(BaseModel):
    id: str
    name: str | None


class Area(BaseModel):
    properties: AreaProps


class _Profile(BaseModel):
    heights: list[float]
    resolution: float  # m on the ground between two heights


class _RunProps(BaseModel):
    id: str
    name: str | None
    status: str
    uses: list[str]
    difficulty: Difficulty | None
    elevationProfile: _Profile | None  # noqa: N815
    skiAreas: list[Area]  # noqa: N815 (OpenSkiMap's spelling)


class _LiftProps(BaseModel):
    id: str
    name: str | None
    status: str
    liftType: LiftType  # noqa: N815
    duration: float | None  # seconds, OSM's `duration`
    skiAreas: list[Area]  # noqa: N815


class _Feature(BaseModel):
    properties: dict[str, Any]
    geometry: dict[str, Any]


class _Answer(BaseModel):
    features: list[dict[str, Any]]


def fetch(kind: Kind) -> dict[str, Any]:
    b = HAKUBA_BBOX
    bbox = f"{b['west']},{b['south']},{b['east']},{b['north']}"
    response = httpx.get(
        API, params={"bbox": bbox, "types": kind}, headers={"User-Agent": USER_AGENT}, timeout=60
    )
    response.raise_for_status()
    return response.json()


def _round(coords: Any) -> Any:
    """Round to 5 dp (~1 m) and drop OpenSkiMap's third value, elevation."""
    if isinstance(coords[0], float | int):
        return [round(c, 5) for c in coords[:2]]
    return [_round(c) for c in coords]


def _stats(geometry: dict[str, Any]) -> dict[str, int | float | None]:
    """OpenSkiMap's numbers for a line: length along the slope, lowest and highest point,
    average slope. Measured before rounding drops the elevations."""
    kind = geometry["type"]
    if kind not in ("LineString", "Polygon"):
        return {}  # the SkiLine model rejects it, naming the type
    rings = geometry["coordinates"] if kind == "Polygon" else [geometry["coordinates"]]
    heights = [p[2] for ring in rings for p in ring if len(p) > 2]
    low = round(min(heights)) if heights else None
    high = round(max(heights)) if heights else None
    stats: dict[str, int | float | None] = {
        "distanceM": None,
        "minElevationM": low,
        "maxElevationM": high,
        "slopePct": None,
    }
    line = geometry["coordinates"]
    if kind != "LineString" or len(heights) != len(line):
        return stats  # an area, or a line with a point missing its elevation
    ground = [
        km(Coord(lat=a[1], lng=a[0]), Coord(lat=b[1], lng=b[0])) * 1000
        for a, b in zip(line, line[1:], strict=False)
    ]
    rises = [b[2] - a[2] for a, b in zip(line, line[1:], strict=False)]
    stats["distanceM"] = round(sum(map(math.hypot, ground, rises)))
    if sum(ground) > 0 and low is not None and high is not None:
        # from the rounded heights the card shows, so "Vertical 0 m" never sits next to a
        # slope; one decimal, so the degrees made from it match OpenSkiMap's
        stats["slopePct"] = round(100 * (high - low) / sum(ground), 1)
    return stats


def _resort(areas: list[Area]) -> str | None:
    """The resort of the first ski area: None when there is none or it has no name."""
    name = areas[0].properties.name if areas else None
    if name is None:
        return None
    if name not in OPENSKIMAP_NAMES:
        raise ValueError(f"unknown OpenSkiMap ski area {name!r}: add it to OPENSKIMAP_NAMES")
    return OPENSKIMAP_NAMES[name]


def line_of(
    kind: Kind, feature: dict[str, Any], resort_of: Callable[[list[Area]], str | None]
) -> SkiLine | None:
    """One OpenSkiMap run or lift as we keep it; None when it isn't one we draw."""
    f = _Feature.model_validate(feature)
    if kind == "run":
        p = _RunProps.model_validate(f.properties)
        keep = p.status == "operating" and bool(RUN_USES & set(p.uses))
        difficulty, lift_type, duration = p.difficulty, None, None
        e = p.elevationProfile
        profile = (
            {"heightsM": [round(h) for h in e.heights], "resolutionM": round(e.resolution, 2)}
            if e is not None
            else None
        )
    else:
        p = _LiftProps.model_validate(f.properties)
        keep = p.status == "operating"
        difficulty, lift_type = None, p.liftType
        duration = round(p.duration) if p.duration is not None else None
        profile = None
    resort_id = resort_of(p.skiAreas) if keep else None
    if resort_id is None:
        return None
    props = {
        "id": p.id,
        "kind": kind,
        "name": p.name,
        "difficulty": difficulty,
        "liftType": lift_type,
        "resortId": resort_id,
        **_stats(f.geometry),
        "durationS": duration,
        # an area's profile would run along its outline, not down the slope
        "profile": profile if f.geometry["type"] == "LineString" else None,
    }
    geometry = {"type": f.geometry["type"], "coordinates": _round(f.geometry["coordinates"])}
    return SkiLine.model_validate({"properties": props, "geometry": geometry})


def build(runs: dict[str, Any], lifts: dict[str, Any]) -> SkiLines:
    """Trim the two OpenSkiMap answers to the lines we draw."""
    answers: list[tuple[Kind, dict[str, Any]]] = [("run", runs), ("lift", lifts)]
    lines = [
        line
        for kind, answer in answers
        for f in _Answer.model_validate(answer).features
        if (line := line_of(kind, f, _resort)) is not None
    ]
    lines.sort(key=lambda line: (line.properties.kind, line.properties.id))
    return SkiLines(features=lines)


def write_lines(path: Path, lines: SkiLines) -> None:
    """One feature per line of text: a refresh diff shows which runs changed."""
    rows = [f.model_dump(by_alias=True) for f in lines.features]
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows)
    path.write_text(
        '{"type":"FeatureCollection","features":[\n' + body + "\n]}\n", encoding="utf-8"
    )


def main() -> None:
    lines = build(fetch("run"), fetch("lift"))
    errors = validate_ski_lines(lines, [r.id for r in load_resorts()])
    if errors:
        raise SystemExit("\n".join(errors))
    path = data_dir() / "ski_lines.json"
    write_lines(path, lines)
    counts = Counter((f.properties.resort_id, f.properties.kind) for f in lines.features)
    for resort_id in sorted({r for r, _ in counts}):
        print(f"{resort_id}: {counts[resort_id, 'run']} runs, {counts[resort_id, 'lift']} lifts")
    print(f"wrote {len(lines.features)} lines to {path}")


if __name__ == "__main__":
    main()
