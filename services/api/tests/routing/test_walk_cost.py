"""Walking time with slope (SPEC-routing): the pace table, and the stored walks between stops."""

from pathlib import Path

import pytest
from pydantic import ValidationError

from hakuba_api.bus.models import load_stops
from hakuba_api.routing.walk_cost import (
    Footpath,
    PaceTable,
    errors_in,
    load_footpaths,
    load_pace,
    pace_digest,
    walk_seconds,
)

PACE = PaceTable.model_validate(
    {
        "about": "test",
        "rows": [
            {"gradePercent": -10, "fast": 700, "slow": 900},
            {"gradePercent": 0, "fast": 800, "slow": 1000},
            {"gradePercent": 10, "fast": 1200, "slow": 2000},
        ],
    }
)


@pytest.mark.parametrize(
    ("grade", "pace"),
    [
        (0, (800, 1000)),
        (5, (1000, 1500)),
        (-5, (750, 950)),
        (40, (1200, 2000)),
        (-40, (700, 900)),
    ],
)
def test_pace_is_a_line_between_rows_and_level_beyond_them(
    grade: float, pace: tuple[float, float]
) -> None:
    assert PACE.at(grade) == pace


def test_up_and_down_differ_and_each_part_counts_by_its_own_slope() -> None:
    hill = [0.0, 0.0, 10.0]  # 100 m level, then 100 m at 10%
    assert walk_seconds(hill, 100, PACE) == (200, 300)
    assert walk_seconds(hill[::-1], 100, PACE) == (150, 190)
    assert walk_seconds([5.0], 30, PACE) == (0, 0)


@pytest.mark.parametrize("change", [{"gradePercent": 0}, {"fast": 2500}])
def test_a_table_that_is_no_curve_is_refused(change: dict[str, float]) -> None:
    table = PACE.model_dump(by_alias=True)
    table["rows"][2].update(change)
    with pytest.raises(ValidationError):
        PaceTable.model_validate(table)


def test_the_real_table_never_makes_a_steeper_climb_faster() -> None:
    up = [load_pace().at(g) for g in range(0, 40, 2)]
    assert up == sorted(up)


def test_the_stored_walks_fit_the_stops_the_table_and_the_route_tiles() -> None:
    file = load_footpaths()
    assert errors_in(file, load_stops(), pace_digest()) == []
    named = Path(__file__).parents[4] / "infra" / "valhalla" / "hakuba-tiles.sha256"
    assert file.tiles_sha256 == named.read_text().split()[0]
    there = file.paths["stop-la-naige"]["stop-the-happo"]
    back = file.paths["stop-the-happo"]["stop-la-naige"]
    assert back.climb_m > there.climb_m
    assert back.fast_s > there.fast_s and back.slow_s > there.slow_s


def test_stale_or_broken_walks_are_named() -> None:
    file = load_footpaths().model_copy(deep=True)
    stops = [s.model_copy(deep=True) for s in load_stops()]
    coord = next(s.coord for s in stops if s.coord)
    coord.lat += 0.001
    file.paths["nowhere"] = {
        "stop-the-happo": Footpath(distance_m=1, climb_m=0, drop_m=0, fast_s=9, slow_s=1)
    }
    found = "\n".join(errors_in(file, stops, "other"))
    for part in ("a stop moved", "walk_pace.json changed", "unknown stop", "bad", "no way back"):
        assert part in found
