"""Calibration of the reranker: how it is fitted, and when to stop believing it.

    uv run python -m hakuba_search.calibrate_platt <model id> answers.jsonl

Platt scaling is fitted on a validation set that shares no query, and no near-copy, with training
or a blind set. In service its error is measured with bins of equal size (ACE). Fixed-width bins
mislead here: nearly all scores fall in one or two of them, so a badly wrong tail hardly shows.
When the error passes DRIFT_LIMIT the abstention threshold goes up, never down; if no threshold is
precise enough the reranker is off and lexical order stands.

`answers.jsonl` has one {"prob", "right"} per line: the top answer to each query of a labelled
sample. Real queries are user data and are not logged, so the sample has to be collected and
labelled by hand. The new threshold is written to the registry, where the server reads it.
"""

import argparse
import json
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Literal

from hakuba_search.textsim import near_copies

DRIFT_LIMIT = 0.10  # ACE; a first choice, not measured
TARGET_PRECISION = 0.9  # as calibrate.py asks of the bi-encoder
MIN_ANSWERS = 100  # below this ACE is mostly noise
BINS = 10
OFF = 2.0  # no probability reaches it: lexical order, the safe mode

type Outcome = Literal["hit", "wrong-hit", "abstain"]


def check_fitting_set(
    fitting: Sequence[str], training: Iterable[str], blind: Iterable[str]
) -> list[str]:
    """Why this fitting set may not be used."""
    out: list[str] = []
    for name, queries in (("training", training), ("a blind set", blind)):
        if found := near_copies(fitting, queries):
            out.append(f"{len(found)} queries are in {name}, such as {found[0][0]!r}")
    return out


def _bin_error(pairs: Sequence[tuple[float, bool]]) -> float:
    n = len(pairs)
    return abs(sum(p for p, _ in pairs) / n - sum(ok for _, ok in pairs) / n)


def adaptive_error(probs: Sequence[float], right: Sequence[bool], bins: int = BINS) -> float:
    """ACE: the mean gap between stated and true rate over bins that each hold as many answers."""
    ranked = sorted(zip(probs, right, strict=True), key=lambda x: x[0])
    n = len(ranked)
    edges = [round(i * n / bins) for i in range(bins + 1)]
    groups = [ranked[a:b] for a, b in zip(edges, edges[1:], strict=False) if b > a]
    return sum(_bin_error(g) for g in groups) / len(groups) if groups else 0.0


def fixed_error(probs: Sequence[float], right: Sequence[bool], bins: int = BINS) -> float:
    """ECE with equal-width bins. Kept only to show what it misses."""
    groups: dict[int, list[tuple[float, bool]]] = {}
    for p, ok in zip(probs, right, strict=True):
        groups.setdefault(min(int(p * bins), bins - 1), []).append((p, ok))
    return sum(len(g) / len(probs) * _bin_error(g) for g in groups.values())


@dataclass(frozen=True)
class Review:
    error: float | None  # None: too few answers to say
    threshold: float
    action: Literal["keep", "raise", "off"]


def review(probs: Sequence[float], right: Sequence[bool], threshold: float) -> Review:
    """Look at answers from service, each with whether it was right, and set the threshold."""
    if len(probs) < MIN_ANSWERS:
        return Review(None, threshold, "keep")
    error = adaptive_error(probs, right)
    if error <= DRIFT_LIMIT:
        return Review(error, threshold, "keep")
    ranked = sorted(zip(probs, right, strict=True), reverse=True)
    best, good = OFF, 0
    for n, (p, ok) in enumerate(ranked, start=1):
        good += ok
        last_of_ties = n == len(ranked) or ranked[n][0] < p
        if last_of_ties and p > threshold and n >= MIN_ANSWERS / BINS:
            best = p if good / n >= TARGET_PRECISION else best
    return Review(error, best, "off" if best == OFF else "raise")


def outcome(page: Sequence[Any], right: bool) -> Outcome:
    """An empty page is an abstention, also for a place that isn't there."""
    if not page:
        return "abstain"
    return "hit" if right else "wrong-hit"


def abstention_report(found: Sequence[Outcome]) -> str:
    n = len(found)
    counts = {k: found.count(k) for k in ("hit", "wrong-hit", "abstain")}
    score = (counts["hit"] - counts["wrong-hit"]) / n if n else 0.0
    cells = " / ".join(str(v) for v in counts.values())
    return f"hit / wrong-hit / abstain: {cells} of {n} · penalised score {score:+.2f}"


def apply(model_id: str, found: Review, answers: int, today: date, path: Path) -> None:
    """Record the review and put the threshold where the server reads it."""
    doc = json.loads(path.read_text(encoding="utf-8"))
    model = next(m for m in doc["models"] if m["id"] == model_id)
    model["calibration"]["raisedThreshold"] = found.threshold
    model["calibration"].setdefault("reviews", []).append(
        {
            "on": today.isoformat(),
            "answers": answers,
            "adaptiveError": None if found.error is None else round(found.error, 4),
            "threshold": found.threshold,
            "action": found.action,
        }
    )
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    from hakuba_search import blindsets

    blindsets.protect()
    from hakuba_search import artefact, registry

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model")
    parser.add_argument("answers", type=Path)
    args = parser.parse_args()
    model = registry.serving(args.model, candidate=True)
    folder = registry.ROOT / model["weights"]["path"]
    built = json.loads((folder / artefact.MANIFEST).read_text(encoding="utf-8"))["threshold"]
    now = max(built, model["calibration"].get("raisedThreshold") or 0.0)
    rows = [json.loads(x) for x in args.answers.read_text().splitlines() if x.strip()]
    probs, right = [r["prob"] for r in rows], [bool(r["right"]) for r in rows]
    found = review(probs, right, now)
    print(found)
    for name, limit in (("before", now), ("after", found.threshold)):
        pages = [[p] if p >= limit else [] for p in probs]
        print(name, abstention_report([outcome(g, ok) for g, ok in zip(pages, right, strict=True)]))
    apply(args.model, found, len(rows), date.today(), registry.MODELS)


if __name__ == "__main__":
    main()
