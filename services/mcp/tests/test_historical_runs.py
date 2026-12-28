"""The 9 runs the old strict grader failed on 2026-12-09, 8 of them with a correct answer.

The saved trajectories are on the owner's machine, so the fixture is rebuilt from the report
(docs/experiments/2026-12-09-agent-pass-k.md) on the tool output of the same calls, and says so.
To grade the original files: `run_eval.py --grade-only <file> --questions <set>`."""

import json
from typing import Any

import pytest
from graders import L3Result, Step, grade_l2
from run_eval import HERE, Grade

RUNS: list[dict[str, Any]] = [
    json.loads(line)
    for line in (HERE / "fixtures/historical_failed_runs.jsonl").read_text("utf-8").splitlines()
]


def grade(run: dict[str, Any]) -> Grade:
    t = run["trajectory"]
    steps = [Step(**s) for s in t["steps"]]
    l2 = grade_l2(run["question"], steps, answer=t["answer"], called=t["called"])
    # the outcome is the 2026-12-09 reading, not a judge; "unclear" is not a pass
    return Grade(l2, L3Result(run["humanLabel"] == "correct"))


def test_the_fixture_is_the_nine_runs_and_says_it_is_rebuilt() -> None:
    assert len(RUNS) == 9
    assert [r["humanLabel"] for r in RUNS].count("correct") == 8
    assert {r["provenance"] for r in RUNS} == {"reconstructed"}


@pytest.mark.parametrize("run", RUNS, ids=[f"{r['question']['id']}-{r['run']}" for r in RUNS])
def test_the_new_grader_passes_the_correct_runs(run: dict[str, Any]) -> None:
    g = grade(run)
    assert g.l2.reasons == []
    assert g.passed is (run["humanLabel"] == "correct")
    assert len(g.l2.findings) == 6 and all(f.evidence for f in g.l2.findings)


def test_the_bus_runs_were_really_read() -> None:
    """ "No time in the answer" would pass too: the old full-width colon bug was exactly that."""
    for run in RUNS:
        if run["trajectory"]["steps"]:
            times = next(f for f in grade(run).l2.findings if f.name == "bus_times")
            assert times.status == "ok" and not times.evidence.startswith("0 "), run["question"]


@pytest.mark.parametrize("run", [r for r in RUNS if r["trajectory"]["steps"]])
def test_the_same_runs_fail_once_a_time_is_invented(run: dict[str, Any]) -> None:
    broken = json.loads(json.dumps(run))
    broken["trajectory"]["answer"] += "\n次：05:55"
    assert any("05:55" in r for r in grade(broken).l2.reasons)
