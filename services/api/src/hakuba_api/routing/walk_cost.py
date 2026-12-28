"""How long a walk takes with its slope, as a range (SPEC-routing, "Walking time with slope").

The pace is a table people can read and correct, `data/walk_pace.json`. Pure except the loaders.
"""

import hashlib
from functools import cache
from itertools import pairwise
from typing import Self

from pydantic import Field, model_validator

from hakuba_api.bus.models import BusStop
from hakuba_api.common import ApiModel, data_dir


class PaceRow(ApiModel):
    grade_percent: float  # rise over run; above 0 is uphill
    fast: float = Field(gt=0)  # s/km
    slow: float = Field(gt=0)


class PaceTable(ApiModel):
    about: str
    rows: list[PaceRow] = Field(min_length=2)

    @model_validator(mode="after")
    def _is_a_curve(self) -> Self:
        if any(a.grade_percent >= b.grade_percent for a, b in pairwise(self.rows)):
            raise ValueError("grades must rise from row to row")
        if any(r.fast > r.slow for r in self.rows):
            raise ValueError("fast must not be slower than slow")
        return self

    def at(self, grade_percent: float) -> tuple[float, float]:
        """Seconds per km, fast and slow: a straight line between rows, flat beyond the ends."""
        rows = self.rows
        g = min(max(grade_percent, rows[0].grade_percent), rows[-1].grade_percent)
        a, b = next((a, b) for a, b in pairwise(rows) if g <= b.grade_percent)
        part = (g - a.grade_percent) / (b.grade_percent - a.grade_percent)
        return a.fast + part * (b.fast - a.fast), a.slow + part * (b.slow - a.slow)


def walk_seconds(heights_m: list[float], spacing_m: float, pace: PaceTable) -> tuple[int, int]:
    """Fast and slow, along ground whose height is known every `spacing_m`."""
    fast = slow = 0.0
    for a, b in pairwise(heights_m):
        f, s = pace.at((b - a) / spacing_m * 100)
        fast += f * spacing_m / 1000
        slow += s * spacing_m / 1000
    return round(fast), round(slow)


class Footpath(ApiModel):
    """One way only: the way back climbs what this one drops, and has its own entry."""

    distance_m: int
    climb_m: int
    drop_m: int
    fast_s: int
    slow_s: int


class FootpathFile(ApiModel):
    """What `hakuba_pipeline.footpaths` wrote, and the exact inputs it was made from."""

    stops_sha256: str
    pace_sha256: str
    tiles_sha256: str
    dem_sha256: dict[str, str]
    paths: dict[str, dict[str, Footpath]]  # from stop -> to stop


def stops_digest(stops: list[BusStop]) -> str:
    """Of the stops' places only, so a new name needs no rebuild."""
    lines = sorted(f"{s.id} {s.coord.lat} {s.coord.lng}" for s in stops if s.coord)
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def pace_digest() -> str:
    return hashlib.sha256((data_dir() / "walk_pace.json").read_bytes()).hexdigest()


def errors_in(file: FootpathFile, stops: list[BusStop], pace_sha256: str) -> list[str]:
    errors: list[str] = []
    rebuild = "run hakuba_pipeline.footpaths again"
    if file.stops_sha256 != stops_digest(stops):
        errors.append(f"footpaths.json: a stop moved, {rebuild}")
    if file.pace_sha256 != pace_sha256:
        errors.append(f"footpaths.json: walk_pace.json changed, {rebuild}")
    known = {s.id for s in stops}
    for a, ends in file.paths.items():
        errors += [f"footpaths.json: unknown stop {x}" for x in {a, *ends} - known]
        for b, p in ends.items():
            if a == b or not 0 <= p.fast_s <= p.slow_s:
                errors.append(f"footpaths.json: bad path {a} -> {b}")
            if a not in file.paths.get(b, {}):
                errors.append(f"footpaths.json: {a} -> {b} has no way back")
    return errors


@cache
def load_pace() -> PaceTable:
    return PaceTable.model_validate_json((data_dir() / "walk_pace.json").read_bytes())


@cache
def load_footpaths() -> FootpathFile:
    return FootpathFile.model_validate_json((data_dir() / "bus" / "footpaths.json").read_bytes())


def slow_seconds(file: FootpathFile) -> dict[str, dict[str, int]]:
    """What a change between buses is planned with: a fast walker's time would miss buses."""
    return {a: {b: p.slow_s for b, p in ends.items()} for a, ends in file.paths.items()}
