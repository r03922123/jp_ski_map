"""How far places are on foot, for every "nearest first" in search (SPEC-place-search v1.18).

In a valley the straight line misleads: Cortina's nearest hotel by it is 2.7 km away and 7.6 km on
foot. So the straight line only picks who is measured, and the walking network decides the order.
"""

import logging
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Literal, Protocol

from hakuba_api.common import Coord, in_hakuba, km
from hakuba_api.routing.client import NoRouteError, RoutingUnavailableError
from hakuba_api.routing.models import MatrixCell, Mode

log = logging.getLogger(__name__)

SHORTLIST = 100  # one matrix call, 4 to 13 ms for this many (measured 2026-12-27)

DistanceKind = Literal["walk", "straight-line"]


class Matrix(Protocol):
    def matrix(
        self, mode: Mode, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]: ...


@dataclass(frozen=True)
class Distances:
    """Metres from one point. `walk` holds only the places that were measured and reached."""

    origin: Coord
    walk: dict[str, int] = field(default_factory=dict[str, int])

    def of(self, place_id: str, coord: Coord) -> tuple[int, DistanceKind]:
        if place_id in self.walk:
            return self.walk[place_id], "walk"
        return round(km(self.origin, coord) * 1000), "straight-line"

    def order(self, place_id: str, coord: Coord) -> tuple[bool, int]:
        """Sort key: what can be walked to comes first, so the two kinds are never compared."""
        metres, kind = self.of(place_id, coord)
        return kind != "walk", metres


def distances(
    origin: Coord, places: Iterable[tuple[str, Coord]], routing: Matrix | None
) -> Distances:
    """Walking distances to the SHORTLIST places closest in a straight line. Straight lines alone
    without `routing` (evals), from outside the valley, or when routing is down."""
    if routing is None or not in_hakuba(origin):
        return Distances(origin)
    shortlist = sorted(dict(places).items(), key=lambda p: km(origin, p[1]))[:SHORTLIST]
    if not shortlist:
        return Distances(origin)
    try:
        cells = routing.matrix("walk", origin, shortlist)
    except (NoRouteError, RoutingUnavailableError) as e:
        log.error("near ranking fell back to straight lines: %s", type(e).__name__)
        return Distances(origin)
    return Distances(origin, {c.id: c.distance_m for c in cells if c.distance_m is not None})
