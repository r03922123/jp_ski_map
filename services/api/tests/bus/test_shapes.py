"""Line shapes for the map and GTFS shapes.txt (SPEC-bus-schedules v1.5)."""

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from hakuba_api.bus import shapes
from hakuba_api.common.geo import Coord
from hakuba_api.main import app


def test_each_direction_becomes_one_coloured_line_through_its_located_stops() -> None:
    tables = shapes.season_tables("2026-27")
    stops = shapes.located_stops()
    seen: list[list[Coord]] = []

    def path(points: list[Coord]) -> list[list[float]]:
        seen.append(points)
        return [[p.lng, p.lat] for p in points]

    collection = shapes.build(tables[:1], stops, path)
    p, t = tables[0]
    features = collection["features"]
    assert [f["properties"]["shapeId"] for f in features] == [
        f"{p.stem}-{d.id}" for d in t.directions
    ]
    assert all(f["properties"]["color"] == f"#{shapes.LINE_COLORS[t.line_id]}" for f in features)
    assert all(len(points) >= 2 for points in seen)
    # repeated stops in a row (a loop's turnaround) are routed once
    assert all(a != b for points in seen for a, b in zip(points, points[1:], strict=False))


def test_a_direction_with_fewer_than_two_located_stops_is_left_out() -> None:
    p, t = shapes.season_tables("2026-27")[0]
    one = {t.directions[0].stops[0]: shapes.located_stops()[t.directions[0].stops[0]]}
    assert shapes.build([(p, t)], one, lambda pts: [[0.0, 0.0]])["features"] == []


def test_unknown_line_gets_the_default_colour() -> None:
    assert shapes.line_color("line-zz") == shapes.DEFAULT_COLOR


def test_committed_shapes_cover_every_gtfs_shape_id() -> None:
    root = Path(__file__).parents[4] / "data" / "bus"
    trips = (root / "gtfs" / "2026-27" / "trips.txt").read_text().splitlines()
    col = trips[0].split(",").index("shape_id")
    used = {row.split(",")[col] for row in trips[1:]} - {""}
    committed = json.loads((root / "shapes" / "2026-27.geojson").read_text())
    assert used <= {f["properties"]["shapeId"] for f in committed["features"]}


def test_map_endpoint_serves_lines_and_stops() -> None:
    body: Any = TestClient(app).get("/api/bus/map").json()
    kinds = {f["geometry"]["type"] for f in body["features"]}
    assert kinds == {"LineString", "Point"}
    stop = next(f for f in body["features"] if f["geometry"]["type"] == "Point")
    assert set(stop["properties"]) == {"stopId", "name", "nameJa"}


def _luminance(hex_color: str) -> float:
    rgb = [int(hex_color[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def test_white_line_badges_are_readable() -> None:
    for color in [*shapes.LINE_COLORS.values(), shapes.DEFAULT_COLOR]:
        assert 1.05 / (_luminance(color) + 0.05) >= 4.5, color
