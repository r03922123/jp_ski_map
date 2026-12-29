"""Which label set is right? Score the old and the new labels against a blind reference.

Run: uv run python -m timetable_vlm.compare
Reads out/reference/<route>.json: a transcription made from the crop alone (gitignored: it copies
the poster). Writes label_comparison.json (committed: numbers only).

- old: the app record (to_target), the label the vision data used before. Where a route has
  several records (V2 has one per period), the best-scoring one counts.
- new: the printed label (from_printed).
- perfect_cell_acc: the cell_acc a perfect reading of the image (the reference) gets against the
  label. Below 1.0 means the label marks a correct reading wrong.
- perfect_stop_acc: the same for stop names (case and punctuation ignored).
- fact_f1: (stop, time) pairs, order ignored, against the reference: is the content right at all.
"""

import json
import math
from collections import Counter
from statistics import mean, stdev
from typing import Any

from timetable_vlm.metric import norm_time, score, stop_key
from timetable_vlm.paths import MANIFEST, OUT, PKG
from timetable_vlm.printed import APP_ID
from timetable_vlm.target import app_targets, printed_target

REFERENCE = OUT / "reference"
RESULT = PKG / "label_comparison.json"


def reference(route: str) -> dict:
    """The reference as a target: a printed dash is null there, as the prompt asks."""
    ref = json.loads((REFERENCE / f"{route}.json").read_text())
    for d in ref["directions"]:
        for t in d["trips"]:
            t["times"] = [None if x == "-" else x for x in t["times"]]
    return ref


def facts(target: dict) -> Counter:
    return Counter(
        (stop_key(s), norm_time(x))
        for d in target["directions"]
        for t in d["trips"]
        for s, x in zip(d["stops"], t["times"], strict=False)
        if x is not None
    )


def fact_metrics(label: dict[str, Any], ref: dict[str, Any]) -> dict[str, float]:
    a, b = facts(label), facts(ref)
    hit = sum((a & b).values())
    predicted, expected = a.total(), b.total()
    return {
        "precision": hit / predicted if predicted else float(not expected),
        "recall": hit / expected if expected else float(not predicted),
        "f1": 2 * hit / (predicted + expected) if predicted or expected else 1.0,
    }


def fact_f1(label: dict, ref: dict) -> float:
    return fact_metrics(label, ref)["f1"]


def judge(label: dict, ref: dict) -> dict:
    s = score(json.dumps(ref), label)
    return {
        "perfect_cell_acc": round(s["cell_acc"], 4),
        "perfect_stop_acc": round(s["stop_acc"], 4),
        "fact_f1": round(fact_f1(label, ref), 4),
    }


def paired(rows: list[dict], key: str) -> dict:
    diffs = [r["new"][key] - r["old"][key] for r in rows]
    return {
        "old_mean": round(mean(r["old"][key] for r in rows), 4),
        "new_mean": round(mean(r["new"][key] for r in rows), 4),
        "diff_mean": round(mean(diffs), 4),
        "diff_se": round(stdev(diffs) / math.sqrt(len(diffs)), 4),
        "new_better": sum(d > 0 for d in diffs),
        "tie": sum(d == 0 for d in diffs),
        "old_better": sum(d < 0 for d in diffs),
    }


def main() -> None:
    apps = app_targets()
    rows = []
    for r in json.loads(MANIFEST.read_text())["routes"]:
        route = r["route"]
        ref = reference(route)
        new = printed_target(route)
        olds = [judge(a, ref) for a in apps[APP_ID.get(route, route)]]
        rows.append(
            {
                "route": route,
                "split": r["split"],
                "old": max(olds, key=lambda j: j["perfect_cell_acc"]),
                "new": judge(new, ref),
            }
        )
    summary = {
        "n_routes": len(rows),
        **{key: paired(rows, key) for key in ("perfect_cell_acc", "perfect_stop_acc", "fact_f1")},
        "without_v2": paired([r for r in rows if r["route"] != "v2"], "perfect_cell_acc"),
    }
    RESULT.write_text(json.dumps({"summary": summary, "routes": rows}, indent=1) + "\n")
    print(json.dumps(summary, indent=1))
    for r in rows:
        print(r["route"], r["split"], r["old"], r["new"])


if __name__ == "__main__":
    main()
