"""How far do the old labels mislead about a model? Score the same outputs against both label sets.

Run after evaluate.py: uv run python -m timetable_vlm.label_effect TAG [TAG ...]
Reads out/pred-<tag>/<route>.txt; writes label_effect.json (committed: numbers only).

The model's text is fixed and only the label changes, so a difference comes from the label alone.
The protocol was committed before any model ran on the 2026-27 crops (docs/experiments/
2026-12-23-timetable-labels.md). "perfect" is a perfect reading, i.e. the printed label scored as
if a model had written it: under the old labels it shows the highest score a model could get.
"""

import argparse
import json
import math
from itertools import combinations
from statistics import mean, stdev

from hakuba_api.bus.models import Timetable

from timetable_vlm.metric import score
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
            rows[name][route] = {k: round(v, 4) for k, v in both(text, new, olds).items()}
    result = {**summarize(rows), "routes": rows}
    RESULT.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps({k: result[k] for k in ("systems", "model_gap")}, indent=1))


if __name__ == "__main__":
    main()
