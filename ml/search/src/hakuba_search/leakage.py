"""Does training data hold what a blind set asks? (SPEC-model-registry, "Clean training data")

    uv run python -m hakuba_search.leakage pairs.jsonl [--write <dataset id>]

Two checks, and a dataset needs both that apply to it:

- **Content:** no training query equals or nearly copies a query of any hand-written eval set.
- **Time:** where the data has dates (timetables, snow), all of training is strictly earlier than
  all of the test. A new season's poster repeats most of the old one, so a random split leaks.

A third check is on the negatives: a wrong answer from another part of the valley is too easy, and
a score earned against such negatives says nothing. `pairs.jsonl` holds one {"query", "positive",
"negative"} per line, the last two being place ids. Exit 1 when anything fails.
"""

import argparse
import hashlib
import json
import sys
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from hakuba_api.common import km
from hakuba_api.places.index import Entry, normalize

from hakuba_search.blindsets import ROOT
from hakuba_search.textsim import near_copies, similarity

DATASETS = ROOT / "ml" / "registry" / "datasets.json"
AREA_KM = 3.0  # one village: Happo to Echoland, not Goryu to Tsugaike
SAME_PLACE_KM = 0.15
MIN_HARD_SHARE = 0.9


@dataclass(frozen=True)
class Triple:
    query: str
    positive: str
    negative: str | None


def names(e: Entry) -> list[str]:
    return [n for n in (e.name, e.name_ja) if n]


def alike(a: Entry, b: Entry) -> float:
    return max(similarity(x, y) for x in names(a) for y in names(b))


def same_place(a: Entry, b: Entry) -> bool:
    """One property listed twice (OSM and Overture), which must never be a "wrong" answer."""
    if a.id == b.id or {normalize(n) for n in names(a)} & {normalize(n) for n in names(b)}:
        return True
    return km(a.coord, b.coord) <= SAME_PLACE_KM and alike(a, b) >= 0.3


def hard_negative(positive: Entry, entries: Iterable[Entry]) -> Entry | None:
    """The most alike other place of the same kind in the same area. None when it has no
    neighbour that looks like it at all."""
    near = [
        (alike(positive, e), e.id, e)
        for e in entries
        if e.kind == positive.kind
        and km(positive.coord, e.coord) <= AREA_KM
        and not same_place(positive, e)
    ]
    score, _, best = max(near, default=(0.0, "", None), key=lambda x: x[:2])
    return best if score > 0 else None


def is_hard(positive: Entry, negative: Entry) -> bool:
    return (
        positive.kind == negative.kind
        and km(positive.coord, negative.coord) <= AREA_KM
        and not same_place(positive, negative)
        and alike(positive, negative) > 0
    )


def time_leak(train: Sequence[date], test: Sequence[date]) -> str | None:
    if not train or not test:
        return "no dates: a dataset with seasons or days needs them on both sides"
    if max(train) >= min(test):
        return f"training reaches {max(train)}, the test starts {min(test)}"
    return None


def problems(
    triples: Sequence[Triple], entries: Sequence[Entry], blind: Iterable[str]
) -> dict[str, list[str]]:
    index = {e.id: e for e in entries}
    leaks = near_copies([t.query for t in triples], blind)
    negatives: list[str] = []
    easy = 0
    for t in triples:
        p, n = index.get(t.positive), index.get(t.negative or "")
        if p is None:
            negatives.append(f"{t.query}: unknown place {t.positive}")
        elif n is not None and same_place(p, n):
            negatives.append(f"{t.query}: the negative {n.name} is the right place")
        elif n is None or not is_hard(p, n):
            easy += 1
    if triples and 1 - easy / len(triples) < MIN_HARD_SHARE:
        negatives.append(f"{easy} of {len(triples)} have no hard negative")
    return {
        "content": [f"{q} ~ {b} ({s})" for q, b, s in leaks],
        "negatives": negatives,
    }


def digest(triples: Sequence[Triple]) -> str:
    lines = sorted(json.dumps([t.query, t.positive, t.negative]) for t in triples)
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def read(path: Path) -> list[Triple]:
    from hakuba_search.blindsets import refuse_sealed

    refuse_sealed(path)
    rows = [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    return [Triple(r["query"], r["positive"], r.get("negative")) for r in rows]


def write(path: Path, triples: Sequence[Triple]) -> None:
    rows = (json.dumps(vars(t), ensure_ascii=False) for t in triples)
    path.write_text("\n".join(rows) + "\n", encoding="utf-8")


def record(
    dataset: str, triples: Sequence[Triple], found: dict[str, list[str]], path: Path = DATASETS
) -> dict[str, Any]:
    """Keep the result beside the dataset's hash, so a model can point at exactly this data."""
    doc = json.loads(path.read_text(encoding="utf-8"))
    entry = {
        "id": dataset,
        "for": "place-search",
        "rows": len(triples),
        "sha256": digest(triples),
        "timeBased": False,
        "checks": {name: "pass" if not bad else f"{len(bad)} found" for name, bad in found.items()},
        "state": "invalid" if any(found.values()) else "clean",
        "note": "Written by hakuba_search.leakage.",
    }
    doc["datasets"] = [d for d in doc["datasets"] if d["id"] != dataset] + [entry]
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return entry


def registry_problems(datasets: Iterable[dict[str, Any]]) -> list[str]:
    """A dataset may say it is clean only when each check it needs has passed."""
    out: list[str] = []
    for d in datasets:
        need = {"content", "negatives"} if d["for"] == "place-search" else {"content"}
        need |= {"time"} if d["timeBased"] else set()
        failed = sorted(n for n in need if d["checks"].get(n) != "pass")
        if d["state"] == "clean" and (failed or not d["sha256"]):
            out.append(f"{d['id']} says clean, but not passed: {', '.join(failed) or 'its hash'}")
        if "split" in d:
            train, test = (
                [date.fromisoformat(x) for x in d["split"][side]] for side in ("train", "test")
            )
            passed = time_leak(train, test) is None
            if passed != (d["checks"].get("time") == "pass"):
                out.append(f"{d['id']}: the time check does not follow from its dates")
    return out


def main() -> None:
    from hakuba_search import blindsets

    blindsets.protect()
    from hakuba_api.places.suggest import load_index

    from hakuba_search.synth import held_out

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs", type=Path)
    parser.add_argument("--write", metavar="DATASET", help="record the result in datasets.json")
    args = parser.parse_args()
    triples = read(args.pairs)
    found = problems(triples, load_index(), held_out())
    for name, bad in found.items():
        print(f"{name}: {len(bad) or 'ok'}")
        print("".join(f"  {b}\n" for b in bad[:20]), end="")
    if args.write:
        record(args.write, triples, found)
    sys.exit(any(found.values()))


if __name__ == "__main__":
    main()
