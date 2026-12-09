"""Grade k saved runs of the same questions: pass@1, pass^k and pass@k, as tau-bench and Codex do.

One run per question (run_eval.py) shows whether the agent can answer; k runs show whether it
answers every time. Run run_eval.py k times with --save-trajectories, then (from services/mcp):

    uv run python evals/trials.py --questions evals/trip_questions_heldout.json \
        t1.jsonl t2.jsonl t3.jsonl
"""

import argparse
import math
import statistics
from dataclasses import dataclass
from pathlib import Path

from graders import ToolStepRecord, grade_l1, grade_l2
from run_eval import Outcome, load_questions, load_trajectories, score, wilson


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


def records(o: Outcome) -> list[ToolStepRecord]:
    return [ToolStepRecord(s.tool, s.input, s.output, s.is_error, s.answered) for s in o.steps]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--questions", type=Path, required=True)
    parser.add_argument("runs", type=Path, nargs="+", help="one --save-trajectories file per trial")
    args = parser.parse_args()

    questions = load_questions(args.questions)
    runs = [{o.id: o for o in load_trajectories(p)} for p in args.runs]
    questions = [q for q in questions if all(q["id"] in r for r in runs)]
    grid: list[list[bool]] = []
    l1_grid: list[list[bool]] = []
    rows: list[str] = []
    l2_warn = 0
    for q in questions:
        outs = [r[q["id"]] for r in runs]
        passed = [score(q, o.called, o.answer)["passed"] for o in outs]
        abstain = bool(q.get("abstention_expected", False))
        l1_row = [
            grade_l1(q["question"], o.answer, records(o), abstention_expected=abstain).passed
            for o in outs
        ]
        l2_warn += sum(not grade_l2(records(o)).passed for o in outs)
        grid.append(passed)
        l1_grid.append(l1_row)
        if not all(passed):
            marks = " ".join("P" if p else "F" for p in passed)
            rows.append(f"| {q['id']} | {marks} | {q['check']} |")

    s, l1 = summary(grid), summary(l1_grid)
    k, n = s.k, s.n_questions
    first = round(s.single_runs[0] * n)
    low, high = wilson(first, n)
    outs = [o for r in runs for o in r.values()]
    costs = [o.cost_usd for o in outs if o.cost_usd]
    print(
        f"# {k} trials x {n} questions ({args.questions.name})\n\n"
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
        f"| {k} trials | L1 no-made-up-facts pass^{k} | {l1.pass_hat_k:.3f} |\n"
        f"| {k} trials | L2 tool-path warnings (runs) | {l2_warn}/{n * k} |\n"
        f"| both | reported cost, all runs | ${sum(costs):.2f} "
        f"({len(costs)}/{len(outs)} reported) |\n"
        f"| both | median seconds per run | {statistics.median(o.seconds for o in outs):.0f} |\n\n"
        "Questions that failed at least once:\n\n| id | trials | check |\n|---|---|---|\n"
        + "\n".join(rows)
    )


if __name__ == "__main__":
    main()
