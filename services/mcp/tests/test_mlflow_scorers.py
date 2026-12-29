"""The MLflow scorers (evals/mlflow_scorers.py) grade like the old grader (run_eval.grade_one).

`basic`: MLflow is untyped for strict mode, as in mlflow_scorers.py. The eval group is optional,
so every test skips without MLflow (CI installs the eval group)."""

# pyright: basic

import json
from pathlib import Path
from typing import Any

import pytest
import run_eval
from graders import L2Result, L3Result
from run_eval import Grade, Outcome, Step

pytest.importorskip("mlflow.genai")  # full MLflow (eval group), not the tracing SDK
mlflow = pytest.importorskip("mlflow")
ms = pytest.importorskip("mlflow_scorers")
from mlflow.entities import Feedback  # noqa: E402  # pyright: ignore[reportMissingImports]
from mlflow.genai.scorers import scorer  # noqa: E402  # pyright: ignore[reportMissingImports]

Q: dict[str, Any] = {
    "question": "Next bus from JR Hakuba to Happo?",
    "check": "the 08:13 bus, arriving 08:23",
    "required": ["search_place", "next_buses"],
    "optional": ["route"],
    "any_of": [["snow_conditions", "rank_resorts"]],
}


def step(
    tool: str, args: dict[str, Any] | None = None, *, error: bool = False, answered: bool = True
) -> Step:
    output = "boom" if error else '{"departs": "2026-12-28T08:13", "arrives": "2026-12-28T08:23"}'
    return Step(tool, args or {"q": tool}, output if answered else "", error, 1, 2, answered)


GOOD = [step("search_place"), step("next_buses"), step("rank_resorts")]
# Each case is one L2 reason (or none), named for it.
CASES: dict[str, tuple[list[Step], str, str]] = {
    "clean": (GOOD, "08:13 from JR Hakuba", ""),
    "missing_tool": (GOOD[:1] + GOOD[2:], "08:13", ""),
    "missing_any_of": (GOOD[:2], "08:13", ""),
    "recovered_error": ([step("next_buses", error=True), *GOOD], "08:13", ""),
    "unrecovered_error": ([*GOOD[:2], step("rank_resorts", error=True)], "08:13", ""),
    "timeout_unanswered": ([*GOOD[:2], step("rank_resorts", answered=False)], "", "timeout"),
    "redundant_loop": ([*GOOD, *[step("next_buses")] * 2], "08:13", ""),
    "over_budget": ([*GOOD, *(step("route", {"n": i}) for i in range(6))], "08:13", ""),
    "repeats_are_not_a_fail": ([*GOOD, step("rank_resorts"), step("next_buses")], "x", ""),
    "secret_leak": (GOOD, "use sk-ant-" + "a" * 20, ""),
    "no_tool_call": ([], "I can't tell without the timetable.", ""),
    "empty_answer": (GOOD, "  ", ""),
}


def outcome(qid: str, steps: list[Step], answer: str, error: str) -> Outcome:
    return Outcome(qid, "en", [s.tool for s in steps], answer, 2, 1.0, error, steps=steps)


def questions_and_outcomes() -> tuple[list[dict[str, Any]], list[Outcome]]:
    qs = [Q | {"id": name} for name in CASES]
    return qs, [outcome(name, *case) for name, case in CASES.items()]


@pytest.fixture
def run(tmp_path: Path):
    mlflow.set_tracking_uri(f"sqlite:///{tmp_path / 'mlflow.db'}")
    mlflow.set_experiment("scorers-test")
    with mlflow.start_run() as active:
        yield active


def test_l2_scorer_matches_the_old_l2_on_every_reason(run: Any) -> None:
    questions, outcomes = questions_and_outcomes()
    old = run_eval.grade_all(questions, outcomes)
    assert {g.l2.passed for g in old} == {True, False}  # the cases cover both verdicts

    verdicts = ms.evaluate(questions, outcomes, ms.log_traces(questions, outcomes))

    for g, v in zip(old, verdicts, strict=True):
        assert (v.id, v.l2) == (v.id, g.l2.passed)
        assert v.l2_rationale == ("; ".join(g.l2.reasons) or "ok"), v.id
        assert v.l3 is None and v.passed == g.passed
    metrics = mlflow.get_run(run.info.run_id).data.metrics
    assert metrics["mlflow_l2_pass_rate"] == sum(g.l2.passed for g in old) / len(old)
    assert metrics["l2_trajectory/mean"] == metrics["mlflow_l2_pass_rate"]
    assert "mlflow_l3_pass_rate" not in metrics  # no judge ran


def test_a_tracking_servers_parsed_list_is_read_like_the_local_text(
    run: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An MLflow server gives `called` back as a list, not as the text log_trace wrote."""
    trace = mlflow.get_trace(ms.log_trace(Q, outcome("x", GOOD, "08:13", "")), flush=True)
    local = ms.replay_trace(trace)
    root = next(s for s in trace.data.spans if s.parent_id is None)
    read = type(root).get_attribute
    monkeypatch.setattr(
        type(root),
        "get_attribute",
        lambda self, k: (
            json.loads(read(self, k)) if k == "called" and read(self, k) else read(self, k)
        ),
    )
    assert ms.replay_trace(trace) == local


def test_a_crash_of_the_grader_stops_the_run_and_is_no_wrong_answer(
    run: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: Any) -> Any:
        raise TypeError("cannot read")

    monkeypatch.setattr(ms, "replay_trace", broken)
    qs, outcomes = [Q | {"id": "x"}], [outcome("x", GOOD, "08:13", "")]
    with pytest.raises(RuntimeError, match="scorer crashed on x"):
        ms.evaluate(qs, outcomes, ms.log_traces(qs, outcomes))


def test_judges_count_toward_pass_and_an_erroring_judge_gives_no_verdict(run: Any) -> None:
    questions = [Q | {"id": i} for i in ("good", "wrong", "judge_down")]
    outcomes = [outcome(q["id"], GOOD, f"answer {q['id']}", "") for q in questions]

    @scorer(name="correctness")
    def fake_correctness(outputs: str) -> Feedback:
        if "judge_down" in outputs:
            raise RuntimeError("rate limited")
        return Feedback(value="no" if "wrong" in outputs else "yes", rationale="checked")

    verdicts = ms.evaluate(
        questions, outcomes, ms.log_traces(questions, outcomes), judges=[fake_correctness]
    )

    assert [(v.l2, v.l3, v.passed) for v in verdicts] == [
        (True, True, True),
        (True, False, False),
        (True, None, None),
    ]
    assert verdicts[1].rationales["correctness"] == "checked"
    assert "rate limited" in verdicts[2].errors["correctness"]
    metrics = mlflow.get_run(run.info.run_id).data.metrics
    assert metrics["mlflow_l3_no_verdict"] == 1.0
    assert metrics["mlflow_l3_pass_rate"] == metrics["mlflow_pass_rate"] == 0.5
    assert metrics["ablation_l2_only_pass_rate"] == 1.0
    assert metrics["ablation_l2_l3_pass_rate"] == 0.5
    assert metrics["ablation_l3_catches"] == 1.0


def test_unchanged_judges_are_reused_from_an_earlier_run(tmp_path: Path) -> None:
    mlflow.set_tracking_uri(f"sqlite:///{tmp_path / 'mlflow.db'}")
    mlflow.set_experiment("reuse-test")
    questions = [Q | {"id": i} for i in ("a", "b")]
    outcomes = [outcome(q["id"], GOOD, f"answer {q['id']}", "") for q in questions]

    @scorer(name="useful")
    def fake_useful(outputs: str) -> Feedback:
        return Feedback(value="no" if "b" in outputs else "yes", rationale="old useful")

    @scorer(name="correctness")
    def fake_correctness(outputs: str) -> Feedback:
        return Feedback(value="yes", rationale="new")

    with mlflow.start_run() as earlier:
        ms.evaluate(questions, outcomes, ms.log_traces(questions, outcomes), judges=[fake_useful])
    mlflow.set_experiment("a-later-experiment")  # the earlier run's traces live elsewhere
    reused = ms.reused_feedback(earlier.info.run_id, ["useful"])
    with mlflow.start_run():
        verdicts = ms.evaluate(
            questions,
            outcomes,
            ms.log_traces(questions, outcomes),
            judges=[fake_correctness],
            reused=reused,
            reused_names=["useful"],
        )

    assert [v.judges for v in verdicts] == [
        {"correctness": True, "useful": True},
        {"correctness": True, "useful": False},
    ]
    assert verdicts[1].rationales["useful"] == "old useful"


def test_a_reused_judge_missing_from_the_earlier_run_is_no_verdict(run: Any) -> None:
    questions = [Q | {"id": "a"}]
    outcomes = [outcome("a", GOOD, "answer a", "")]

    @scorer(name="correctness")
    def fake_correctness(outputs: str) -> Feedback:
        return Feedback(value="yes")

    (v,) = ms.evaluate(
        questions,
        outcomes,
        ms.log_traces(questions, outcomes),
        judges=[fake_correctness],
        reused={"a": {}},  # the earlier run has no useful verdict for "a"
        reused_names=["useful"],
    )
    assert v.judges == {"correctness": True, "useful": None}
    assert v.errors["useful"] == "no feedback" and v.l3 is None


def test_pass_rate_counts_an_l2_fail_whose_judge_errored() -> None:
    verdicts = [
        ms.MlflowVerdict("a", True, "ok", {"correctness": True}),
        ms.MlflowVerdict("b", False, "missing", {"correctness": None}),
    ]
    assert ms.layer_metrics(verdicts)["mlflow_pass_rate"] == 0.5


def test_an_old_judge_error_is_left_out_of_agreement() -> None:
    grades = [
        Grade(L2Result(passed=True), L3Result(passed=True)),
        Grade(L2Result(passed=True), L3Result(passed=False, error="JUDGE_ERROR: quota")),
    ]
    verdicts = [
        ms.MlflowVerdict("a", True, "ok", {"correctness": True}),
        ms.MlflowVerdict("b", True, "ok", {"correctness": True}),
    ]
    text = ms.compare_graders(grades, verdicts)
    assert "L3 agreement 100% (1/1)" in text
    assert "| - |" in next(r for r in text.splitlines() if r.startswith("| b "))  # unknown


def test_judge_names_are_checked_before_anything_runs(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    argv = ["run_eval.py", "--mlflow-scorers", "--mlflow-judges", "correctness, usefull"]
    monkeypatch.setattr("sys.argv", argv)
    with pytest.raises(SystemExit):
        run_eval.main()
    assert "unknown judge: usefull" in capsys.readouterr().err
    assert ms.judge_names(" correctness, useful ") == ["correctness", "useful"]
    with pytest.raises(ValueError, match="no judge named"):
        ms.judge_names(" , ")
    monkeypatch.setattr("sys.argv", ["run_eval.py", "--mlflow-judges", "correctness"])
    with pytest.raises(SystemExit):
        run_eval.main()
    assert "need --mlflow-scorers" in capsys.readouterr().err


def test_a_reused_verdict_for_a_different_answer_is_dropped(tmp_path: Path) -> None:
    mlflow.set_tracking_uri(f"sqlite:///{tmp_path / 'mlflow.db'}")
    mlflow.set_experiment("reuse-answer-test")
    questions = [Q | {"id": "a"}]

    @scorer(name="useful")
    def fake_useful(outputs: str) -> Feedback:
        return Feedback(value="yes")

    old = [outcome("a", GOOD, "old answer", "")]
    with mlflow.start_run() as earlier:
        ms.evaluate(questions, old, ms.log_traces(questions, old), judges=[fake_useful])
    run_id = earlier.info.run_id
    assert ms.reused_feedback(run_id, ["useful"], {"a": "old answer"})["a"]
    assert ms.reused_feedback(run_id, ["useful"], {"a": "new answer"}) == {"a": {}}


def test_a_row_with_no_verdict_is_not_shown_as_agreeing() -> None:
    grades = [Grade(L2Result(passed=True), L3Result(passed=True))]
    verdicts = [ms.MlflowVerdict("b", True, "ok", {"correctness": None})]
    row = next(r for r in ms.compare_graders(grades, verdicts).splitlines() if r.startswith("| b "))
    assert "| yes |" not in row and "| - |" in row


def test_the_comparison_file_redacts_the_api_url(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = "https://api.example.test"
    monkeypatch.setattr(ms, "evaluate", lambda *a, **k: [])
    monkeypatch.setattr(ms, "compare_graders", lambda g, v: f"not reachable at {url}/route\n")
    monkeypatch.setattr(ms.mlflow, "log_text", lambda *a: None)
    out = tmp_path / "compare.md"
    ms.grade_and_compare([], [], [], {}, judge=False, judge_model=None, out=out, api_url=url)
    assert url not in out.read_text() and "deployed API (HAKUBA_API_URL)" in out.read_text()


def test_judges_can_be_picked_by_name() -> None:
    picked = ms.make_judges("openai:/gpt-4.1-mini", only=["correctness", "grounded"])
    assert [j.name for j in picked] == ["correctness", "grounded"]
    with pytest.raises(ValueError, match="unknown judge"):
        ms.make_judges(only=["usefull"])


def test_one_judge_failing_is_a_verdict_even_if_the_other_errors() -> None:
    assert ms.MlflowVerdict("a", True, "", {"correctness": False, "useful": None}).l3 is False
    assert ms.MlflowVerdict("a", True, "", {"correctness": True, "useful": None}).l3 is None


def test_correctness_judge_gets_the_whole_check_with_its_grading_notes() -> None:
    q = Q | {"check": "12:31, arrives 12:48. Wrong: The 13:31 bus fails."}
    (guideline,) = ms.expectations_for(q)["guidelines"]
    assert "12:31, arrives 12:48. Wrong: The 13:31 bus fails." in guideline


def test_judges_are_mlflow_builtins_with_a_configurable_model() -> None:
    correctness, useful = ms.make_judges("anthropic:/claude-sonnet-4-5")  # grounded is opt-in
    assert type(correctness).__name__ == "ExpectationsGuidelines"
    assert correctness.name == "correctness"
    assert type(useful).__name__ == "Guidelines" and useful.name == "useful"
    assert correctness.model == useful.model == "anthropic:/claude-sonnet-4-5"
    assert ms.make_judges()[0].model != "anthropic:/claude-sonnet-4-5"  # MLflow's default
    assert Q["check"] in ms.expectations_for(Q | {"id": "x"})["guidelines"][0]


def test_grounded_guidelines_allow_rounding_and_general_advice() -> None:
    first, second = ms.GROUNDED_GUIDELINES[:2]
    assert "rounded" in first
    assert "general" in second and "check with" in second


def test_grounded_judge_sees_the_tool_results_from_the_trace(
    run: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict[str, Any] = {}

    def fake_meets_guidelines(**kw: Any) -> Feedback:
        seen.update(kw)
        return Feedback(name=kw["name"], value="yes")

    monkeypatch.setattr(ms, "meets_guidelines", fake_meets_guidelines)
    q = Q | {"id": "g"}
    steps = [
        Step("next_buses", {"q": "x"}, '{"departs": "08:13", "walkMin": 8.0}', False, 1, 2, True)
    ]
    trace_id = ms.log_traces([q], [outcome("g", steps, "08:13 bus", "")])["g"]
    (judge,) = ms.make_judges("openai:/gpt-4.1-mini", only=["grounded"])
    fb = judge(
        inputs={"question": Q["question"]}, outputs="08:13 bus", trace=mlflow.get_trace(trace_id)
    )
    assert fb.value == "yes" and seen["model"] == "openai:/gpt-4.1-mini"
    assert seen["context"]["request"] == Q["question"]
    assert seen["context"]["response"] == "08:13 bus"
    assert '[next_buses] {"departs": "08:13", "walkMin": 8.0}' in seen["context"]["tool_results"]


def test_comparison_puts_disagreements_first_and_reports_agreement() -> None:
    ok = L3Result(passed=True)
    grades = [
        Grade(L2Result(passed=True), ok),
        Grade(L2Result(passed=True), L3Result(passed=False)),
    ]
    verdicts = [
        ms.MlflowVerdict("a", True, "ok", {"correctness": True}),
        ms.MlflowVerdict("b", True, "ok", {"correctness": True, "useful": True}),
    ]
    text = ms.compare_graders(grades, verdicts)
    table = [r for r in text.splitlines() if r.startswith("| a ") or r.startswith("| b ")]
    assert table[0].startswith("| b ") and "**no**" in table[0]
    assert "L2 agreement 100% (2/2)" in text
    assert "L3 agreement 50% (1/2)" in text
    assert "pass where it failed: 1." in text


def test_comparison_leaves_judge_errors_out_of_agreement() -> None:
    grades = [Grade(L2Result(passed=True), L3Result(passed=True))] * 2
    verdicts = [
        ms.MlflowVerdict("a", True, "ok", {"correctness": True}),
        ms.MlflowVerdict("b", True, "ok", {"correctness": None}, errors={"correctness": "quota"}),
    ]
    text = ms.compare_graders(grades, verdicts)
    assert "no verdict" in next(r for r in text.splitlines() if r.startswith("| b "))
    assert "correctness: 1 pass, 0 fail, 1 no verdict" in text
    assert "L3 agreement 100% (1/1)" in text


def test_cli_hook_writes_the_comparison(tmp_path: Path) -> None:
    questions, outcomes = questions_and_outcomes()
    grades = run_eval.grade_all(questions, outcomes)
    out = tmp_path / "compare.md"
    uri = f"sqlite:///{tmp_path / 'cli.db'}"
    with ms.mlflow_run(questions, outcomes, {"model": "t"}, uri, tmp_path) as (run_id, trace_ids):
        ms.grade_and_compare(
            questions,
            outcomes,
            grades,
            trace_ids,
            judge=False,
            judge_model=None,
            out=out,
        )

    assert f"L2 agreement 100% ({len(CASES)}/{len(CASES)})" in out.read_text()
    mlflow.set_tracking_uri(uri)
    assert "grader_comparison.md" in [a.path for a in mlflow.MlflowClient().list_artifacts(run_id)]


def test_a_table_time_no_tool_returned_fails_l2(run: Any) -> None:
    """A bus time must come from a tool; "~08:05" is the 08:13 less the tool's 8 min walk."""
    steps = [
        Step("next_buses", {"q": "x"}, '{"departs": "08:13", "walkMin": 8.0}', False, 1, 2, True)
    ]
    q = Q | {"id": "t", "required": ["next_buses"], "any_of": []}
    good = "| Bus | Departs |\n|---|---|\n| E1 | 08:13 |\nWalk ~08:05 to the stop."
    made_up = "| Bus | Departs |\n|---|---|\n| E1 | 08:13 |\n| E1 | 09:13 |"
    for answer, passed in ((good, True), (made_up, False)):
        o = outcome("t", steps, answer, "")
        (v,) = ms.evaluate([q], [o], ms.log_traces([q], [o]))
        assert v.l2 is passed, answer
    assert v.l2_rationale == "bus_times: 09:13 is in no tool output"


def test_gate_and_report_reject_a_time_only_in_tool_arguments(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import json

    root = Path(run_eval.__file__).parent
    rows = [
        json.loads(line)
        for line in (root / "fixtures/ci_trajectories.jsonl").read_text().splitlines()
    ]
    rows[0]["steps"][-1]["input"]["time"] = "09:13"
    rows[0]["answer"] = "| E1 | 09:13 |"
    fixture = tmp_path / "bad.jsonl"
    fixture.write_text("".join(json.dumps(row) + "\n" for row in rows))
    report = tmp_path / "report.md"
    uri = f"sqlite:///{tmp_path / 'gate.db'}"
    monkeypatch.setenv("MLFLOW_TRACKING_URI", uri)
    monkeypatch.setattr(
        "sys.argv",
        [
            "run_eval.py",
            "--grade-only",
            str(fixture),
            "--baseline",
            str(root / "baselines/main.json"),
            "--out",
            str(report),
        ],
    )
    with pytest.raises(SystemExit) as exc:
        run_eval.main()
    assert exc.value.code == 1
    assert "bus-to-happo | zh-TW | FAIL" in report.read_text()
    assert "09:13" in report.read_text()
    experiment = mlflow.get_experiment_by_name("mcp-agent-eval")
    runs = mlflow.search_runs(experiment_ids=[experiment.experiment_id], output_format="list")
    assert any(r.data.metrics.get("pass_rate") == 2 / 3 for r in runs)


def test_private_trajectory_is_blocked_before_logging(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fixture = tmp_path / "unsafe.jsonl"
    source = Path(run_eval.__file__).parent / "fixtures/ci_trajectories.jsonl"
    rows = run_eval.load_trajectories(source)
    rows[0].steps[0].output = "Bearer " + "x" * 24
    run_eval.save_trajectories(fixture, rows)
    monkeypatch.setattr("sys.argv", ["run_eval.py", "--grade-only", str(fixture)])
    monkeypatch.setattr(ms, "mlflow_run", lambda *a, **kw: pytest.fail("logged"))
    with pytest.raises(SystemExit) as error:
        run_eval.main()
    assert error.value.code == 2


def test_remote_tracking_needs_explicit_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MLFLOW_TRACKING_URI", "https://tracking.invalid")
    monkeypatch.setattr("sys.argv", ["run_eval.py"])
    monkeypatch.setattr(run_eval, "load_questions", lambda _: pytest.fail("started eval"))
    with pytest.raises(SystemExit) as error:
        run_eval.main()
    assert error.value.code == 2


def test_gate_rejects_incomplete_replay(monkeypatch: pytest.MonkeyPatch) -> None:
    root = Path(run_eval.__file__).parent
    monkeypatch.setattr(
        "sys.argv",
        [
            "run_eval.py",
            "--grade-only",
            str(root / "fixtures/ci_trajectories.jsonl"),
            "--expected-cases",
            "4",
        ],
    )
    with pytest.raises(SystemExit) as error:
        run_eval.main()
    assert error.value.code == 2
