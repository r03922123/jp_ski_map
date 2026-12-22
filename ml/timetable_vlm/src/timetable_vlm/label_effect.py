"""How far do the old labels mislead about a model? Score the same outputs against both label sets.

Run after evaluate.py: uv run python -m timetable_vlm.label_effect TAG [TAG ...]
Reads out/pred-<tag>/<route>.txt; writes label_effect.json (committed: numbers only).

The model's text is fixed and only the label changes, so a difference comes from the label alone.
The protocol was committed before any model ran on the 2026-27 crops (docs/experiments/
2026-12-23-timetable-labels.md). "perfect" is a perfect reading, i.e. the printed label scored as
if a model had written it: under the old labels it shows the highest score a model could get.
Added after the first run, to explain it, and deciding nothing: times_f1, and old_turned, the score
under the old labels once the output's upward columns are turned into travel order.
"""

import argparse
import json
import math
import re
from collections import Counter
from itertools import combinations
from statistics import mean, stdev

from hakuba_api.bus.models import Timetable

from timetable_vlm.metric import norm_time, parse_output, score
from timetable_vlm.paths import GOLD_DIR, MANIFEST, OUT, PKG, PRINTED
from timetable_vlm.printed import APP_ID
from timetable_vlm.target import from_printed, to_target

RESULT = PKG / "label_effect.json"


def both(text: str, new: dict, olds: list[dict]) -> dict:
    """cell_acc of one output under each label. Several old records: the kindest one counts."""
    return {
        "old": max(score(text, o)["cell_acc"] for o in olds),
        "new": score(text, new)["cell_acc"],
    }


def travel_order(target: dict) -> dict:
    """Blocks whose times run up the page turned over, as the app stores them."""
    dirs = []
    for d in target["directions"]:
        cols = [[x for x in t["times"] if x] for t in d["trips"]]
        up = sum((c[-1] < c[0]) - (c[-1] > c[0]) for c in cols if c) > 0  # it may loop on the way
        k = -1 if up else 1
        trips = [t | {"times": t["times"][::k]} for t in d["trips"]]
        dirs.append(d | {"stops": d["stops"][::k], "trips": trips})
    return {"directions": dirs}


def turned(text: str) -> str:
    """travel_order on a model's text; one that does not have the shape stays as it is."""
    try:
        pred = parse_output(text) or {}
        for d in pred["directions"]:
            for t in d["trips"]:
                t["times"] = [norm_time(x) for x in t["times"]]
        return json.dumps(travel_order(pred))
    except (KeyError, TypeError, AttributeError):
        return text


def times_f1(text: str, new: dict) -> float:
    """Times read right, wherever they were put: tells misread digits from a misread layout."""

    def times(target: dict | None) -> Counter:
        return Counter(
            str(norm_time(m)) for m in re.findall(r"\d{1,2}:\d{2}", json.dumps(cells(target)))
        )

    def cells(target: dict | None) -> list:
        dirs = (target or {}).get("directions") or []
        return [t.get("times") for d in dirs for t in d.get("trips") or []]

    a, b = times(parse_output(text)), times(new)
    return 2 * (a & b).total() / (a.total() + b.total())


def paired(diffs: list[float]) -> dict:
    return {
        "mean": round(mean(diffs), 3),
        "se": round(stdev(diffs) / math.sqrt(len(diffs)), 3),
        "up": sum(d > 0 for d in diffs),
        "same": sum(d == 0 for d in diffs),
        "down": sum(d < 0 for d in diffs),
    }


def summarize(rows: dict[str, dict[str, dict]]) -> dict:
    """rows[system][route] = {"old": .., "new": ..}, the same routes for every system."""
    out: dict = {"systems": {}, "model_gap": {}}
    for name, by_route in rows.items():
        out["systems"][name] = {
            "n": len(by_route),
            "old": round(mean(r["old"] for r in by_route.values()), 3),
            "new": round(mean(r["new"] for r in by_route.values()), 3),
            "new_minus_old": paired([r["new"] - r["old"] for r in by_route.values()]),
            "old_turned": round(mean(r["old_turned"] for r in by_route.values()), 3),
            "times_f1": round(mean(r["times_f1"] for r in by_route.values()), 3),
        }
    for a, b in combinations([s for s in rows if s != "perfect"], 2):
        out["model_gap"][f"{b} - {a}"] = {
            key: paired([rows[b][r][key] - rows[a][r][key] for r in rows[a]])
            for key in ("old", "new")
        }
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("tags", nargs="+")
    tags = ap.parse_args().tags
    apps: dict[str, list[dict]] = {}
    for f in sorted(GOLD_DIR.glob("*.json")):
        t = Timetable.model_validate_json(f.read_bytes())
        apps.setdefault(t.route_id, []).append(to_target(t))
    routes = [
        r["route"] for r in json.loads(MANIFEST.read_text())["routes"] if r["split"] == "test"
    ]
    rows: dict[str, dict[str, dict]] = {s: {} for s in ("perfect", *tags)}
    for route in routes:
        new = from_printed(json.loads((PRINTED / f"{route}.json").read_text())["tables"])
        olds = apps[APP_ID.get(route, route)]
        texts = {t: (OUT / f"pred-{t}" / f"{route}.txt").read_text() for t in tags}
        for name, text in {"perfect": json.dumps(new), **texts}.items():
            got = both(text, new, olds) | {
                "old_turned": both(turned(text), new, olds)["old"],
                "times_f1": times_f1(text, new),
            }
            rows[name][route] = {k: round(v, 4) for k, v in got.items()}
    result = {**summarize(rows), "routes": rows}
    RESULT.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps({k: result[k] for k in ("systems", "model_gap")}, indent=1))


if __name__ == "__main__":
    main()
