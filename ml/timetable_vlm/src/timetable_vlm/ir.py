"""Tri-state Canonical Intermediate Representation (IR) for timetable extraction."""

from __future__ import annotations

import re
from typing import Literal

from hakuba_api.bus.models import Direction, Trip
from pydantic import BaseModel, Field, field_validator

DASH_TOKENS = frozenset({"-", "—", "–", "ー", "skip", "SKIP"})
TIME_RE = re.compile(r"^\s*(\d{1,2})[:：](\d{2})\s*$")


def normalize_cell(value: object) -> str | None:
    """Normalize a raw extracted cell into 'HH:MM', 'skip', or None (blank served)."""
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    if s in DASH_TOKENS:
        return "skip"
    if m := TIME_RE.fullmatch(s):
        hour, minute = int(m[1]), int(m[2])
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return f"{hour:02d}:{minute:02d}"
    raise ValueError(f"invalid timetable cell value: {value!r}")


class CanonicalTrip(BaseModel):
    n: int
    cells: list[str | None]

    @field_validator("cells")
    @classmethod
    def _validate_cells(cls, cells: list[str | None]) -> list[str | None]:
        return [normalize_cell(c) for c in cells]


class CanonicalDirection(BaseModel):
    id: str
    stops: list[str]
    trips: list[CanonicalTrip]
    board_only: list[int] = Field(default_factory=list[int])
    alight_only: list[int] = Field(default_factory=list[int])


class CanonicalRoute(BaseModel):
    route_id: str
    directions: list[CanonicalDirection]


def check_monotonic(route: CanonicalRoute) -> list[str]:
    """Reject trips whose printed HH:MM times decrease along travel order."""
    errors: list[str] = []
    for d in route.directions:
        for tr in d.trips:
            if len(tr.cells) != len(d.stops):
                msg = (
                    f"{route.route_id}/{d.id} trip {tr.n}: "
                    f"{len(tr.cells)} cells for {len(d.stops)} stops"
                )
                errors.append(msg)
                continue
            last: str | None = None
            has_time = False
            for idx, cell in enumerate(tr.cells):
                if cell is None or cell == "skip":
                    continue
                has_time = True
                if last is not None and cell < last:
                    stop_name = d.stops[idx] if idx < len(d.stops) else str(idx)
                    errors.append(
                        f"{route.route_id}/{d.id} trip {tr.n}: {cell} at '{stop_name}' < {last}"
                    )
                last = cell
            if not has_time:
                errors.append(f"{route.route_id}/{d.id} trip {tr.n}: no printed times")
    return errors


def to_directions(route: CanonicalRoute) -> tuple[list[Direction], bool]:
    """Convert tri-state CanonicalRoute into API Direction objects and blank_times_are_served."""
    directions: list[Direction] = []
    has_served_blanks = False
    for d in route.directions:
        trips: list[Trip] = []
        for tr in d.trips:
            skips = [i for i, cell in enumerate(tr.cells) if cell == "skip"]
            times = [None if cell == "skip" else cell for cell in tr.cells]
            printed_count = sum(1 for t in times if t is not None)
            blank_served = sum(1 for i, t in enumerate(times) if t is None and i not in skips)
            if printed_count == 1 and blank_served > 0:
                has_served_blanks = True
            trips.append(Trip(n=tr.n, times=times, skips=skips))
        directions.append(
            Direction(
                id=d.id,
                stops=list(d.stops),
                trips=trips,
                board_only=list(d.board_only),
                alight_only=list(d.alight_only),
            )
        )
    return directions, has_served_blanks


CellStatus = Literal["printed", "blank", "skip"]


def cell_status(cell: str | None) -> CellStatus:
    if cell == "skip":
        return "skip"
    if cell is None:
        return "blank"
    return "printed"
