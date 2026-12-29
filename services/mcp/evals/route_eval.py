"""Score the question router (hakuba_mcp.routing) by itself, apart from pass^3.

    python evals/route_eval.py [--write]    # --write flips `passes` in routing_cases.json

Three buckets: `right` is the expected intent and path; `abstain` sent a routable question to the
agent, which still answers it; `error` fixed a path that can't answer the question. An error costs
as much as a right answer earns, and an abstention nothing.

The 100 dev questions check it a second time. Their labels were written before the router: a path
is an error there when it lacks a tool the question needs or has one it may not use.
"""

import json
import sys
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Literal

from hakuba_mcp.routing import Route, classify

HERE = Path(__file__).resolve().parent
CASES = HERE / "routing_cases.json"
DEV = HERE / "trip_questions.json"

Bucket = Literal["right", "abstain", "error"]


def judge(case: dict[str, Any], got: Route) -> Bucket:
    if got.intent == case["intent"] and list(got.path) == (case["path"] or []):
        return "right"
    return "abstain" if got.intent == "open" else "error"


def judge_dev(q: dict[str, Any], got: Route) -> Bucket:
    """Only an error can be told from the old labels; `open` is never wrong."""
    if got.intent == "open":
        return "abstain"
    allowed = set(q["required"]) | set(q.get("optional", []))
    allowed |= {t for g in q.get("any_of", []) for t in g}
    fits = set(q["required"]) <= set(got.path) and got.path[-1] in allowed
    return "right" if fits else "error"


def line(name: str, found: Sequence[Bucket]) -> str:
    n = Counter(found)
    score = (n["right"] - n["error"]) / len(found)
    return (
        f"{name}: right {n['right']} / error {n['error']} / abstain {n['abstain']} of {len(found)}"
        f" · penalised score {score:+.2f}"
    )


def passes(found: Sequence[Bucket], dev: Sequence[Bucket]) -> bool:
    return (
        len(found) == found.count("right") == 48
        and len(dev) == 100
        and dev.count("right") >= 27
        and "error" not in dev
    )


def main() -> None:
    cases: list[dict[str, Any]] = json.loads(CASES.read_text(encoding="utf-8"))
    dev: list[dict[str, Any]] = json.loads(DEV.read_text(encoding="utf-8"))
    routed = [(c, classify(c["question"])) for c in cases]
    found: list[Bucket] = [judge(c, r) for c, r in routed]
    on_dev = [(q, classify(q["question"])) for q in dev]
    print(line("routing cases", found))
    dev_found: list[Bucket] = [judge_dev(q, r) for q, r in on_dev]
    print(line("dev questions", dev_found))
    for (c, r), b in zip(routed, found, strict=True):
        if b != "right":
            print(f"  {b}: {c['id']} {c['question']} -> {r.intent}")
    for q, r in on_dev:
        if judge_dev(q, r) == "error":
            print(f"  error: {q['id']} {q['question']} -> {r.intent}, needs {q['required']}")
    if "--gate" in sys.argv[1:] and (
        not passes(found, dev_found)
        or any(c["passes"] != (b == "right") for c, b in zip(cases, found, strict=True))
    ):
        sys.exit("routing regression or incomplete coverage")
    if "--write" in sys.argv[1:]:
        for c, b in zip(cases, found, strict=True):
            c["passes"] = b == "right"
        CASES.write_text(json.dumps(cases, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
