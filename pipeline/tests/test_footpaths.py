"""Walks between stops: how the ground's height is read along a route (SPEC-routing)."""

import json

import numpy as np
import pytest
from hakuba_api.routing.walk_cost import FootpathFile, load_pace

from hakuba_pipeline import footpaths as f
from hakuba_pipeline.terrain import Grid


def plane(rise_per_degree: float) -> Grid:
    """0.6 degrees around Hakuba, rising to the east."""
    n = 360
    lng = 137.5 + (np.arange(n) + 0.5) / 600
    heights = np.tile(1000 + (lng - 137.8) * rise_per_degree, (n, 1))
    return Grid(heights.astype(np.float32), 137.5, 37.0, 1 / 600)


EAST = [(137.80, 36.70), (137.805, 36.70), (137.81, 36.70)]  # about 890 m


def test_points_are_evenly_spaced_and_keep_both_ends() -> None:
    (lat, lng), step = f.along(EAST, 30)
    assert (lng[0], lng[-1]) == (137.80, 137.81)
    assert 28 < step <= 30
    assert np.diff(lng) == pytest.approx(np.full(len(lng) - 1, 0.01 / (len(lng) - 1)))
    assert (lat == 36.70).all()


def test_a_slope_is_climbed_one_way_and_dropped_the_other() -> None:
    grid = plane(8900)  # 89 m over the walk: 10%
    up = f.footpath(grid, EAST, load_pace())
    down = f.footpath(grid, EAST[::-1], load_pace())
    assert (up.climb_m, up.drop_m) == (down.drop_m, down.climb_m) == (89, 0)
    fast, slow = load_pace().at(10)
    assert up.fast_s == pytest.approx(fast * up.distance_m / 1000, rel=0.02)
    assert up.slow_s == pytest.approx(slow * up.distance_m / 1000, rel=0.02)
    assert down.fast_s < up.fast_s


def test_one_roof_beside_the_road_is_not_a_hill() -> None:
    level = np.full(20, 700.0)
    level[9] += 10
    smoothed = f.smooth(level)
    assert np.abs(np.diff(smoothed)).max() == pytest.approx(10 / f.SMOOTH)
    assert (smoothed[0], smoothed[-1]) == (700, 700)


def test_two_stops_at_one_place_take_no_time() -> None:
    here = f.footpath(plane(0), [EAST[0], EAST[0]], load_pace())
    assert (here.distance_m, here.fast_s, here.slow_s) == (0, 0, 0)


def test_the_file_reads_back_with_one_walk_a_line() -> None:
    walk = f.footpath(plane(0), EAST, load_pace())
    file = FootpathFile(
        stops_sha256="a",
        pace_sha256="b",
        tiles_sha256="c",
        dem_sha256={"x.tif": "d"},
        paths={"p": {"q": walk, "r": walk}, "q": {"p": walk}},
    )
    out = f.text(file)
    assert FootpathFile.model_validate(json.loads(out)) == file
    assert sum("distanceM" in line for line in out.splitlines()) == 3
