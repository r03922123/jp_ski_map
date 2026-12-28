"""/parchment's static ink: made from committed files alone, and true to them."""

import json
import math
import re
from itertools import pairwise
from typing import Any

import pytest
from hakuba_api.common import data_dir

from hakuba_pipeline import parchment as p

Json = dict[str, Any]


@pytest.fixture(scope="module")
def ground() -> p.Ground:
    return p.Ground()


@pytest.fixture(scope="module")
def osm() -> Json:
    return json.loads(p.SNAPSHOT.read_text())


@pytest.fixture(scope="module")
def features() -> list[Json]:
    return json.loads((data_dir() / "ski_lines.json").read_text())["features"]


@pytest.mark.parametrize("name", ["lines", "places"])
def test_the_committed_ink_is_what_the_sources_give(
    name: str, ground: p.Ground, osm: Json, features: list[Json]
):
    built = {
        "lines": lambda: p.build_lines(osm, features, ground),
        "places": lambda: (
            json.loads((p.OUT / "places.json").read_text()) | {"places": p.build_places(osm)}
        ),
    }[name]()
    assert p.text(built) == (p.OUT / f"{name}.json").read_text(), "run parchment build"


def test_heights_are_the_mountains(ground: p.Ground, osm: Json):
    """The smoothed ground at named summits, against the heights OpenStreetMap has for them."""
    known = {k["ja"]: k for k in osm["peaks"]}
    for name in ("白馬岳", "五竜岳", "鹿島槍ヶ岳", "唐松岳"):
        height = ground.height(p.to_sheet(*known[name]["at"]))
        assert height == pytest.approx(float(known[name]["ele"]), abs=90)


def strokes(name: str, part: str) -> list[tuple[p.Point, p.Point]]:
    out: list[tuple[p.Point, p.Point]] = []
    for path in json.loads((p.OUT / f"{name}.json").read_text())[part]:
        x = y = 0
        for step in re.findall(r"m(-?\d+)[ ]?(-?\d+)l(-?\d+)[ ]?(-?\d+)", path["d"]):
            dx, dy, lx, ly = map(int, step)
            x, y = x + dx, y + dy
            out.append(((x, y), (x + lx, y + ly)))
            x, y = x + lx, y + ly
    return out


@pytest.mark.parametrize(
    ("name", "part"), [("ground", "away"), ("ground", "near"), ("ground-close", "near")]
)
def test_strokes_run_downhill_and_leave_the_flat_alone(name: str, part: str, ground: p.Ground):
    drawn = strokes(name, part)
    assert len(drawn) > 2000
    falls = [ground.height(a) - ground.height(b) for a, b in drawn if ground.holds(b)]
    assert sum(f > 0 for f in falls) / len(falls) > 0.98
    # the valley floor beside Hakuba station is left as paper
    x, y = p.to_sheet(137.8637, 36.6958)
    assert not [a for a, _ in drawn if math.dist(a, (x, y)) < 25]


def test_strokes_are_closer_where_it_is_steeper(ground: p.Ground):
    size = 60
    count: dict[tuple[int, int], int] = {}
    for part in ("away", "near"):
        for (x, y), _ in strokes("ground", part):
            cell = int(x // size), int(y // size)
            count[cell] = count.get(cell, 0) + 1
    gentle: list[int] = []
    steep: list[int] = []
    for i in range(p.WIDTH // size):
        for j in range(p.HEIGHT // size):
            spots = [
                ((i + u) * size, (j + v) * size) for u in (0.2, 0.5, 0.8) for v in (0.2, 0.5, 0.8)
            ]
            if not all(ground.holds(s) for s in spots):
                continue
            slope = sum(math.degrees(math.atan(math.hypot(*ground.fall(s)))) for s in spots) / 9
            if slope < 14:
                gentle.append(count.get((i, j), 0))
            elif slope > 30:
                steep.append(count.get((i, j), 0))
    assert sum(steep) / len(steep) > 2.5 * sum(gentle) / len(gentle)


def test_a_link_is_a_point_both_resorts_runs_have(osm: Json, features: list[Json]):
    runs: dict[str, set[tuple[float, float]]] = {}
    for f in features:
        if f["properties"]["kind"] == "run" and f["geometry"]["type"] == "LineString":
            own = runs.setdefault(f["properties"]["resortId"], set())
            own.update(
                (round(x), round(y))
                for x, y in (p.to_sheet(*c[:2]) for c in f["geometry"]["coordinates"])
            )
    found = p.links(features)
    assert {tuple(k["resorts"]) for k in found} == {("goryu", "hakuba47"), ("cortina", "norikura")}
    for k in found:
        at = round(k["at"][0]), round(k["at"][1])
        assert all(at in runs[r] for r in k["resorts"])


def test_a_trail_starts_and_ends_at_its_named_places(osm: Json):
    assert len(osm["trails"]) == len(p.TRAILS)
    for t in osm["trails"]:
        assert p.metres(t["line"][0], t["from"]["at"]) <= p.SNAP_M
        assert p.metres(t["line"][-1], t["to"]["at"]) <= p.SNAP_M
        assert max(p.metres(a, b) for a, b in pairwise(t["line"])) < 400


def way(i: int, *nodes: tuple[int, float, float]) -> Json:
    return {
        "type": "way",
        "id": i,
        "nodes": [n for n, _, _ in nodes],
        "geometry": [{"lon": lng, "lat": lat} for _, lng, lat in nodes],
    }


def test_a_trail_that_no_paths_connect_stops_the_fetch():
    paths = [
        way(1, (1, 137.80, 36.70), (2, 137.81, 36.70)),
        way(2, (2, 137.81, 36.70), (3, 137.81, 36.71)),
        way(3, (8, 137.90, 36.70), (9, 137.91, 36.70)),
    ]
    assert len(p.shortest(paths, (137.80, 36.70), (137.81, 36.71))) == 3
    with pytest.raises(ValueError, match="don't connect"):
        p.shortest(paths, (137.80, 36.70), (137.91, 36.70))
    with pytest.raises(ValueError, match="no mapped path"):
        p.shortest(paths, (137.70, 36.60), (137.81, 36.71))


def test_names_are_told_apart_by_script():
    assert p.both_names("アダム, Adam") == {"ja": "アダム", "en": "Adam"}
    assert p.both_names("Line C") == {"ja": "Line C", "en": "Line C"}
    assert p.both_names(None) == {}


def test_a_lake_has_its_own_english_name_and_its_station_keeps_its_own(osm: Json):
    assert {x["id"]: x["en"] for x in osm["lakes"]}["way/62133531"] == "Hakuba Oike Pond"
    assert p.lake_names({"name": "白馬大池"}) == {"ja": "白馬大池", "en": "Hakuba Oike Pond"}
    assert '"ja":"白馬大池","en":"Hakubaōike"' in p.text(osm)


def test_paths_come_back_as_drawn():
    line = [(1.04, 2.0), (3.0, 1.5), (3.0, -4.25)]
    assert p.path_of(line) == "M1 2l2-0.5 0-5.7"
    assert p.simplify([(0, 0), (1, 0.01), (2, 0)], 0.1) == [(0, 0), (2, 0)]
