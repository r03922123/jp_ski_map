"""Valhalla, over HTTP or inside this process, and its answers turned into Route and MatrixCell."""

import importlib
import logging
import threading
from typing import Any, Protocol

import httpx

from hakuba_api.common import Coord, in_service_area
from hakuba_api.routing.models import (
    Lang,
    LineString,
    Maneuver,
    MatrixCell,
    Mode,
    Route,
    RouteSet,
    Step,
)
from hakuba_api.timing import timed

# https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/#maneuver-types
_BY_TYPE: dict[int, Maneuver] = {
    1: "depart", 2: "depart", 3: "depart",
    4: "arrive", 5: "arrive", 6: "arrive",
    9: "slight-right", 10: "right", 11: "sharp-right",
    12: "uturn", 13: "uturn",
    14: "sharp-left", 15: "left", 16: "slight-left",
    18: "ramp-right", 19: "ramp-left", 20: "ramp-right", 21: "ramp-left",
    23: "keep-right", 24: "keep-left",
    25: "merge", 37: "merge", 38: "merge",
    26: "roundabout", 27: "roundabout",
    28: "ferry", 29: "ferry",
}  # fmt: skip


def maneuver_for(valhalla_type: int) -> Maneuver:
    return _BY_TYPE.get(valhalla_type, "straight")


def _road_label(street_names: list[str]) -> str | None:
    """A road's name, else its route number ("433" → "Route 433")."""
    named = [n for n in street_names if not n.isdigit()]
    if named:
        return named[0]
    return f"Route {street_names[0]}" if street_names else None


def route_summary(legs: list[tuple[list[str], float]], lang: Lang = "en") -> str | None:
    """'via A and B': the one or two roads the route spends the longest distance on."""
    totals: dict[str, float] = {}
    for street_names, length in legs:
        label = _road_label(street_names)
        if label:
            totals[label] = totals.get(label, 0.0) + length
    top = sorted(totals, key=lambda k: -totals[k])[:2]
    if not top:
        return None
    return f"{'・'.join(top)} 経由" if lang == "ja" else f"via {' and '.join(top)}"


def decode_polyline(encoded: str, precision: int = 6) -> list[tuple[float, float]]:
    """Decode an encoded polyline into GeoJSON-ordered (lng, lat) pairs.

    Valhalla uses precision 6; Google's reference format uses 5.
    """
    factor = 10**precision
    points: list[tuple[float, float]] = []
    append = points.append
    n = len(encoded)
    index = lat = lng = 0
    while index < n:
        shift = result = 0
        while True:
            byte = ord(encoded[index]) - 63
            index += 1
            result |= (byte & 0x1F) << shift
            shift += 5
            if byte < 0x20:
                break
        lat += ~(result >> 1) if result & 1 else result >> 1

        shift = result = 0
        while True:
            byte = ord(encoded[index]) - 63
            index += 1
            result |= (byte & 0x1F) << shift
            shift += 5
            if byte < 0x20:
                break
        lng += ~(result >> 1) if result & 1 else result >> 1

        append((round(lng / factor, precision), round(lat / factor, precision)))
    return points


COSTING: dict[Mode, str] = {"bus": "bus", "walk": "pedestrian"}
MAX_ALTERNATE_RATIO = 1.5  # slower alternates are detours nobody would pick


class NoRouteError(Exception):
    """Valhalla could not connect the locations (off-graph point, no path)."""


class OutOfScopeError(NoRouteError):
    """A place outside the valley. The engine would move it to the edge of the map and answer."""


class RoutingUnavailableError(Exception):
    """Valhalla is down or failed unexpectedly."""


def _in_scope(*places: Coord) -> None:
    if not all(in_service_area(p) for p in places):
        raise OutOfScopeError("outside the area the shuttles serve")


def _location(coord: Coord) -> dict[str, Any]:
    return {"lat": coord.lat, "lon": coord.lng}


# Valhalla arrive maneuvers: 4 destination, 5 destination on the right, 6 on the left
_ARRIVE_SIDE: dict[Lang, dict[int, str]] = {
    "en": {5: ", on the right", 6: ", on the left"},
    "ja": {5: "（右側）", 6: "（左側）"},
}


def _stop_arrival(n: int, maneuver: int, lang: Lang) -> str:
    """The web app reads the number back out (lib/nav/stops.ts)."""
    side = _ARRIVE_SIDE[lang].get(maneuver, "")
    return f"経由地{n}に到着{side}" if lang == "ja" else f"Arrive at stop {n}{side}."


def _request(mode: Mode, locations: list[dict[str, Any]], lang: Lang) -> dict[str, Any]:
    body: dict[str, Any] = {
        "locations": locations,
        "costing": COSTING[mode],
        "units": "kilometers",
    }
    if lang == "ja":  # English is Valhalla's default
        body["language"] = "ja-JP"
    return body


def _to_route(mode: Mode, trip: dict[str, Any], stops: bool = False, lang: Lang = "en") -> Route:
    """One Valhalla trip (all legs joined) → Route. With `stops`, each leg's arrival is a
    real stop and is kept as "Arrive at stop N"; otherwise it was a pass-through point."""
    coordinates: list[list[float]] = []
    steps: list[Step] = []
    roads: list[tuple[list[str], float]] = []  # (street names, km) per maneuver
    last_leg = len(trip["legs"]) - 1
    for leg_index, leg in enumerate(trip["legs"]):
        offset = max(len(coordinates) - 1, 0)  # legs share their joining point
        shape = [[lng, lat] for lng, lat in decode_polyline(leg["shape"])]
        coordinates += shape[1:] if coordinates else shape
        for m in leg["maneuvers"]:
            street_names: list[str] = m.get("street_names") or []
            roads.append((street_names, m["length"]))
            instruction: str = m["instruction"]
            if m["type"] in (4, 5, 6) and leg_index < last_leg:
                if not stops:
                    continue  # intermediate "arrive" of a pass-through point
                # Valhalla words every leg end as "your destination"; a stop isn't one
                instruction = _stop_arrival(leg_index + 1, m["type"], lang)
            steps.append(
                Step(
                    instruction=instruction,
                    distance_m=round(m["length"] * 1000),
                    duration_s=round(m["time"]),
                    maneuver=maneuver_for(m["type"]),
                    street_names=street_names,
                    shape_range=(
                        m["begin_shape_index"] + offset,
                        m["end_shape_index"] + offset,
                    ),
                )
            )
    return Route(
        mode=mode,
        duration_s=round(trip["summary"]["time"]),
        distance_m=round(trip["summary"]["length"] * 1000),
        geometry=LineString(coordinates=coordinates),
        steps=steps,
        summary=route_summary(roads, lang),
    )


class ValhallaClient:
    def __init__(self, base_url: str, timeout_s: float = 10, tiles: str | None = None) -> None:
        self._base_url = base_url.rstrip("/")
        self._timeout_s = timeout_s
        self._tiles = tiles

    @timed("valhalla")
    def _post(self, path: str, body: dict[str, Any]) -> Any:
        if self._tiles:
            return get_engine(self._tiles).post(path, body)
        try:
            response = httpx.post(f"{self._base_url}{path}", json=body, timeout=self._timeout_s)
        except httpx.HTTPError as e:
            raise RoutingUnavailableError(str(e)) from e
        if response.status_code == 400:
            raise NoRouteError(response.json().get("error", "no route"))
        if response.status_code != 200:
            raise RoutingUnavailableError(f"valhalla returned {response.status_code}")
        return response.json()

    def route(self, mode: Mode, origin: Coord, destination: Coord, lang: Lang = "en") -> Route:
        return self.routes(mode, origin, destination, alternates=0, lang=lang).primary

    def routes(
        self,
        mode: Mode,
        origin: Coord,
        destination: Coord,
        alternates: int,
        lang: Lang = "en",
    ) -> RouteSet:
        _in_scope(origin, destination)
        body = _request(mode, [_location(origin), _location(destination)], lang)
        if alternates:
            body["alternates"] = alternates
        data = self._post("/route", body)
        primary = _to_route(mode, data["trip"], lang=lang)
        others = [_to_route(mode, a["trip"], lang=lang) for a in data.get("alternates", [])]
        return RouteSet(
            primary=primary,
            alternates=[
                r for r in others if r.duration_s <= primary.duration_s * MAX_ALTERNATE_RATIO
            ][:alternates],
        )

    def path(
        self,
        mode: Mode,
        points: list[Coord],
        stop_at_points: bool = False,
        lang: Lang = "en",
    ) -> Route:
        """One route through ordered points. Middle points are pass-through (a bus line's
        stops on its road path) unless `stop_at_points`: then each is a real stop."""
        _in_scope(*points)
        locations = [_location(p) for p in points]
        if not stop_at_points:
            for loc in locations[1:-1]:
                loc["type"] = "through"
        data = self._post("/route", _request(mode, locations, lang))
        return _to_route(mode, data["trip"], stops=stop_at_points, lang=lang)

    def matrix(
        self, mode: Mode, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]:
        """One-to-many durations, in target order (Valhalla `sources_to_targets`)."""
        _in_scope(origin, *(c for _, c in targets))
        data = self._post(
            "/sources_to_targets",
            {
                "sources": [_location(origin)],
                "targets": [_location(c) for _, c in targets],
                "costing": COSTING[mode],
                "units": "kilometers",
            },
        )
        cells = sorted(data["sources_to_targets"][0], key=lambda c: c["to_index"])
        return [
            MatrixCell(
                id=target_id,
                duration_s=None if cell["time"] is None else round(cell["time"]),
                distance_m=None if cell["distance"] is None else round(cell["distance"] * 1000),
            )
            for (target_id, _), cell in zip(targets, cells, strict=True)
        ]


# Valhalla inside this process, for hosts with no Valhalla server (SPEC-deploy.md Phase B).

log = logging.getLogger(__name__)

LOCK_WAIT_S = 10.0


class Actor(Protocol):
    def route(self, req: dict[str, Any]) -> Any: ...

    def matrix(self, req: dict[str, Any]) -> Any: ...


class InProcessEngine:
    """One Actor, one call at a time: the binding drops the GIL, and concurrent calls crash."""

    def __init__(
        self, actor: Actor, binding_error: type[Exception], wait_s: float = LOCK_WAIT_S
    ) -> None:
        self._call = {"/route": actor.route, "/sources_to_targets": actor.matrix}
        self._binding_error = binding_error
        self._wait_s = wait_s
        self._lock = threading.Lock()

    def post(self, path: str, body: dict[str, Any]) -> Any:
        if not self._lock.acquire(timeout=self._wait_s):
            raise RoutingUnavailableError("routing busy")
        try:
            return self._call[path](body)
        except Exception as e:  # not only ValhallaError: the binding can raise other C++ errors
            if isinstance(e, self._binding_error) and getattr(e, "http_code", None) == 400:
                raise NoRouteError(getattr(e, "message", str(e))) from e
            raise RoutingUnavailableError(str(e)) from e
        finally:
            self._lock.release()


_build_lock = threading.Lock()
_engine: InProcessEngine | None = None


def get_engine(tiles: str) -> InProcessEngine:
    """The process's one engine, built on first use. A failed build isn't kept, so the next
    request retries. Not `functools.cache`: racing threads may each run its function."""
    global _engine
    with _build_lock:
        if _engine is None:
            try:
                # Loaded here so the HTTP backend never needs it; it ships without type stubs
                binding: Any = importlib.import_module("valhalla")
                config = binding.get_config(tile_extract=tiles, tile_dir="", verbose=False)
                _engine = InProcessEngine(binding.Actor(config), binding.ValhallaError)
            except Exception as e:
                log.warning("could not start routing: %s", e)  # callers only ever see a 503
                raise RoutingUnavailableError(f"could not start routing: {e}") from e
        return _engine
