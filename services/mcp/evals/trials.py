"""Grade k saved runs of the same questions: pass@1, pass^k and pass@k, as tau-bench and Codex do.

One run per question (run_eval.py) shows whether the agent can answer; k runs show whether it
answers every time. Run run_eval.py k times with --save-trajectories, then (from services/mcp):

    uv run python evals/trials.py --questions evals/trip_questions_heldout.json \
        t1.jsonl t2.jsonl t3.jsonl
"""

import argparse
import json
import math
import statistics
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from buckets import Bucket, bucket, require_buckets, tally
from run_eval import grade_one, load_questions, load_trajectories, wilson


def pass_hat_k(c: int, n: int, k: int) -> float:
    """tau-bench's unbiased pass^k: the chance that k of the n trials, drawn at random, all pass."""
    return math.comb(c, k) / math.comb(n, k)


def pass_at_k(c: int, n: int, k: int) -> float:
    """Codex's unbiased pass@k: the chance that at least one of k drawn trials passes."""
    return 1 - math.comb(n - c, k) / math.comb(n, k)


@dataclass
class Summary:
    n_questions: int
    k: int
    pass_at_1: float
    pass_at_1_se: float
    pass_hat_k: float
    pass_at_k: float
    flaky: int
    single_runs: list[float]


def summary(grid: list[list[bool]]) -> Summary:
    """grid[question][trial] = passed. The SE is over questions, since trials of one question
    are not independent samples."""
    k, n = len(grid[0]), len(grid)
    means = [sum(row) / k for row in grid]
    return Summary(
        n_questions=n,
        k=k,
        pass_at_1=statistics.fmean(means),
        pass_at_1_se=statistics.stdev(means) / math.sqrt(n) if n > 1 else 0.0,
        pass_hat_k=statistics.fmean(pass_hat_k(sum(row), k, k) for row in grid),
        pass_at_k=statistics.fmean(pass_at_k(sum(row), k, k) for row in grid),
        flaky=sum(0 < sum(row) < k for row in grid),
        single_runs=[sum(row[t] for row in grid) / n for t in range(k)],
    )


def split_by_coverage(
    questions: list[dict[str, Any]], runs: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[str]]:
    """Questions every run answered, and the ids of those some run lacks: a partial run must
    not quietly drop the questions it failed to reach."""
    kept = [q for q in questions if all(q["id"] in r for r in runs)]
    dropped = [q["id"] for q in questions if not all(q["id"] in r for r in runs)]
    return kept, dropped


def of_trials(found: list[Bucket]) -> Bucket:
    """One case over k trials: right only if right every time; one confident error makes it one."""
    if "error" in found:
        return "error"
    return "abstention" if "abstention" in found else "accurate"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--questions", type=Path, required=True)
    parser.add_argument("runs", type=Path, nargs="+", help="one --save-trajectories file per trial")
    parser.add_argument("--judge", action="store_true", help="also grade L3 (agy CLI judge)")
    parser.add_argument("--rows", type=Path, help="write one bucket per question, for the gate")
    args = parser.parse_args()

    questions = load_questions(args.questions)
    if any("kind" in q for q in questions):
        parser.error("a tool-selection control set is reported on its own, never as pass^k")
    runs = [{o.id: o for o in load_trajectories(p)} for p in args.runs]
    questions, dropped = split_by_coverage(questions, runs)
    if not questions:
        parser.error("no question is in every run file")
    if dropped:
        print(f"Dropped {len(dropped)} questions missing from some run: {', '.join(dropped)}\n")
    grid: list[list[bool]] = []
    rows: list[str] = []
    l2_fail = 0
    found: list[Bucket] = []
    cases: list[dict[str, str]] = []
    for q in questions:
        grades = [grade_one(q, r[q["id"]], run_l3=args.judge) for r in runs]
        passed = [g.passed for g in grades]
        mine: list[Bucket] = [
            bucket(g.passed, g.l2, r[q["id"]].answer) for g, r in zip(grades, runs, strict=True)
        ]
        found += mine
        cases.append({"id": q["id"], "bucket": of_trials(mine)})
        l2_fail += sum(not g.l2.passed for g in grades)
        grid.append(passed)
        if not all(passed):
            marks = " ".join("P" if p else "F" for p in passed)
            rows.append(f"| {q['id']} | {marks} | {q['check']} |")

    if args.rows:
        args.rows.write_text("".join(json.dumps(c) + "\n" for c in cases), encoding="utf-8")
    s = summary(grid)
    k, n = s.k, s.n_questions
    first = round(s.single_runs[0] * n)
    low, high = wilson(first, n)
    outs = [r[q["id"]] for r in runs for q in questions]  # graded runs only
    costs = [o.cost_usd for o in outs if o.cost_usd]
    text = (
        f"# {k} trials x {n} questions ({args.questions.name}), "
        f"pass = {'L2 + L3' if args.judge else 'L2 (outcome not judged)'}\n\n"
        "Calls, tokens, cost and seconds inform; they never fail a run.\n\n"
        "| method | metric | value |\n|---|---|---|\n"
        f"| current: 1 run | pass rate (trial 1) | {first}/{n} = {first / n:.3f} "
        f"(95% Wilson {low:.2f}-{high:.2f}) |\n"
        f"| current: 1 run | pass rate of each single run | "
        f"{', '.join(f'{r:.3f}' for r in s.single_runs)} |\n"
        f"| {k} trials | pass@1 (mean over trials) | {s.pass_at_1:.3f} "
        f"± {s.pass_at_1_se:.3f} SE |\n"
        f"| {k} trials | pass^{k} (all {k} pass) | {s.pass_hat_k:.3f} |\n"
        f"| {k} trials | pass@{k} (any passes) | {s.pass_at_k:.3f} |\n"
        f"| {k} trials | flaky questions (some pass, some fail) | {s.flaky}/{n} |\n"
        f"| {k} trials | L2 failures (runs) | {l2_fail}/{n * k} |\n"
        f"| both | reported cost, all runs | ${sum(costs):.2f} "
        f"({len(costs)}/{len(outs)} reported) |\n"
        f"| both | median seconds per run | {statistics.median(o.seconds for o in outs):.0f} |\n\n"
        f"All {len(found)} runs, {tally(found)}\n\n"
        "Questions that failed at least once:\n\n| id | trials | check |\n|---|---|---|\n"
        + "\n".join(rows)
    )
    print(require_buckets(text))


if __name__ == "__main__":
    main()
