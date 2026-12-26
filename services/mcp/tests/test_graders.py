import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
import run_eval
from graders import (
    append_progress_log,
    build_judge_prompt,
    calibrate_judge,
    compare_baseline,
    detect_secret_leaks,
    format_ablation_markdown,
    grade_l2,
    grade_l3_judge,
    run_ablation_summary,
    sanitized_env,
)
from run_eval import (
    Outcome,
    Step,
    grade_all,
    grade_outcomes,
    load_mcp_trace_steps,
    load_trajectories,
    parse_gemini_steps,
    parse_gemini_stream,
    run_one_agy,
    run_one_gemini,
    save_trajectories,
)


def call(tool: str, args: dict[str, Any], output: str, is_error: bool) -> Step:
    return Step(tool, args, output, is_error, 0, 0, answered=True)


def test_l2_fails_missing_required_tools_and_secret_leaks_but_not_wording() -> None:
    steps = [call("search_place", {}, "{}", False)]
    # Any wording passes L2: it never reads the answer's content, only its trajectory.
    assert grade_l2(steps, answer="8時半の便はありません。", missing=[]).passed

    missing = grade_l2(steps, answer="08:02", missing=["next_buses"])
    assert not missing.passed
    assert missing.reasons == ["missing_tools:next_buses"]

    fake_path = "/mcp/" + "x" * 26  # built at runtime: the commit hook rejects token-shaped paths
    leaked = grade_l2(steps, answer=f"Connect to {fake_path} or sk-ant-secretkey123456.")
    assert not leaked.passed
    assert leaked.reasons == ["secret_leak:anthropic_key,mcp_token_path"]
    assert detect_secret_leaks("HAKUBA_MCP_TOKEN") == ["mcp_token_name"]


def test_l2_flags_unrecovered_errors_and_redundant_loops_only() -> None:
    # Alternative valid path (1 step) -> PASS
    clean = grade_l2([call("rank_resorts", {"sort": "snow"}, "{}", False)], answer="ok")
    assert clean.passed

    # Tool failed once then succeeded -> recovered, PASS
    recovered = grade_l2(
        [
            call("next_buses", {"a": 1}, "timeout", True),
            call("next_buses", {"a": 1}, '{"times":["08:10"]}', False),
        ],
        answer="08:10",
    )
    assert recovered.passed

    # Stuck loop (3 identical calls) + unrecovered error -> FAIL
    stuck = grade_l2(
        [
            call("search_place", {"q": "x"}, "{}", False),
            call("search_place", {"q": "x"}, "{}", False),
            call("search_place", {"q": "x"}, "{}", False),
            call("route", {"to": "happo"}, "500", True),
        ]
    )
    assert not stuck.passed
    assert stuck.redundant_calls == ["search_placex3"]
    assert stuck.unrecovered_errors == ["route"]


def test_l2_gates_on_tool_precision_only_when_tools_were_called() -> None:
    steps = [call("next_buses", {}, "{}", False)]
    assert grade_l2(steps, answer="08:13", tool_precision=0.8).passed  # 4 of 5: at the bar
    low = grade_l2(steps, answer="08:13", tool_precision=0.5)
    assert low.reasons == ["low_tool_precision:0.50<0.80"]
    assert grade_l2(steps, answer="08:13", tool_precision=0.5, min_tool_precision=0).passed
    assert grade_l2([], answer="No crowd data.", tool_precision=None).passed


def test_l2_fails_a_timed_out_or_empty_run_even_after_every_tool_answered() -> None:
    steps = [call("next_buses", {}, '{"options": []}', False)]
    assert not grade_l2(steps, answer="", error="timeout").passed
    assert grade_l2(steps, answer="", error="timeout").reasons == [
        "agent_error:timeout",
        "empty_answer",
    ]
    assert not grade_l2(steps, answer="  ").passed


def test_judge_sees_each_step_even_when_an_early_one_is_long() -> None:
    steps = [
        call("search_place", {}, "a" * 20_000, False),
        call("next_buses", {}, '{"departs": "08:02"}', False),
    ]
    prompt = build_judge_prompt("Bus?", "08:02", steps)
    assert '{"departs": "08:02"}' in prompt  # a long first step cannot push the bus times out
    assert "[truncated]" in prompt


def test_judge_verdict_must_cover_every_rubric() -> None:
    steps = [call("next_buses", {}, "{}", False)]
    only_r3 = json.dumps(
        {"checks": [{"id": "R3_USEFUL", "evidence": "ok", "pass": True}], "overall_pass": True}
    )
    skipped = grade_l3_judge("Bus?", "08:02", steps, invoke=lambda _p: only_r3)
    assert not skipped.passed and "missing rubrics" in skipped.error


def test_l3_judge_enforces_evidence_first_pydantic_schema_and_isolation() -> None:
    steps = [call("next_buses", {}, '{"times":["07:50"]}', False)]
    prompt = build_judge_prompt(
        "Bus to Goryu?", "07:50 estimate", steps, expected="07:50 from JR Hakuba Station"
    )
    assert "<untrusted_tool_output>" in prompt
    assert "<untrusted_answer>" in prompt
    # The judge grades correctness against the question's expected answer
    assert "<expected_answer>\n07:50 from JR Hakuba Station\n</expected_answer>" in prompt
    assert "R1_CORRECT" in prompt and "R2_GROUNDED" in prompt

    valid_json = json.dumps(
        {
            "checks": [
                {"id": "R1_CORRECT", "evidence": "says 07:50", "pass": True},
                {"id": "R2_GROUNDED", "evidence": "07:50 in tool output", "pass": True},
                {"id": "R3_USEFUL", "evidence": "says estimate", "pass": True},
            ],
            "overall_pass": True,
        }
    )
    ok = grade_l3_judge(
        "Bus?", "07:50 estimate", steps, invoke=lambda _p: f"```json\n{valid_json}\n```"
    )
    assert ok.passed
    assert ok.verdict is not None and len(ok.verdict.checks) == 3

    # Inconsistent verdict (one check false, overall_pass true) must still fail
    inconsistent = json.dumps(
        {
            "checks": [{"id": "R1_CORRECT", "evidence": "wrong time", "pass": False}],
            "overall_pass": True,
        }
    )
    assert not grade_l3_judge("Bus?", "07:50", steps, invoke=lambda _p: inconsistent).passed

    # Malformed output -> JUDGE_ERROR, never silent pass
    bad = grade_l3_judge("Bus?", "07:50", steps, invoke=lambda _p: "not json at all")
    assert not bad.passed
    assert bad.error.startswith("JUDGE_ERROR:")


def test_calibrate_judge_and_ablation_go_no_go_decisions() -> None:
    human = [True, True, True, True, True, True, True, True, False, False]
    perfect = calibrate_judge(human, human)
    assert perfect.calibrated
    assert perfect.agreement_rate == 1.0
    assert perfect.cohen_kappa == 1.0
    assert perfect.false_positive_rate == 0.0

    # L2 misses 2 wrong answers (indices 8, 9); L3 catches both cleanly
    l2 = [True] * 10
    l3 = list(human)
    rows = run_ablation_summary(l2, l3, human)
    assert [r.experiment for r in rows] == ["L2 only", "L2 + L3"]
    assert rows[0].recommendation == "KEEP_IN_CI"
    assert rows[1].recommendation == "KEEP_PRE_RELEASE"
    assert rows[1].incremental_catches == 2
    md = format_ablation_markdown(rows)
    assert "KEEP_PRE_RELEASE" in md


def test_baseline_gate_and_progress_log_hardening(tmp_path: Path) -> None:
    base = tmp_path / "main.json"
    base.write_text(json.dumps({"pass_rate": 0.90}))

    ok, msg = compare_baseline({"pass_rate": 0.90}, base)
    assert ok and "PASS" in msg

    blocked_drop, _ = compare_baseline({"pass_rate": 0.85}, base)
    assert not blocked_drop

    log_path = tmp_path / "eval_progress.txt"
    append_progress_log(
        log_path,
        runner="gemini",
        model="gemini-2.5-flash",
        metrics={"pass_rate": 0.93, "l2_pass_rate": 1.0},
        gate_summary="PASS",
    )
    assert "runner=gemini" in log_path.read_text()

    with pytest.raises(ValueError, match="secret-like"):
        append_progress_log(
            log_path,
            runner="gemini",
            model="m",
            metrics={},
            gate_summary="leaked HAKUBA_MCP_TOKEN",
        )


def test_gemini_headless_stream_parser_and_runner_env_isolation(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    stream = "\n".join(
        [
            json.dumps(
                {
                    "type": "tool_use",
                    "tool_id": "t1",
                    "tool_name": "mcp__hakuba__next_buses",
                    "parameters": {"resort": "goryu"},
                    "timestamp": "2026-12-08T01:00:00+00:00",
                }
            ),
            json.dumps(
                {
                    "type": "tool_result",
                    "tool_id": "t1",
                    "output": '{"times": ["07:50"]}',
                    "status": "success",
                    "timestamp": "2026-12-08T01:00:01+00:00",
                }
            ),
            json.dumps({"type": "message", "role": "assistant", "content": "Take 07:50."}),
            json.dumps({"type": "result", "status": "success", "response": "Take 07:50."}),
        ]
    )
    called, answer, turns, error, cost = parse_gemini_stream(stream.splitlines())
    assert (called, answer, turns, error, cost) == (["next_buses"], "Take 07:50.", 1, "", 0.0)
    steps = parse_gemini_steps(stream.splitlines())
    assert len(steps) == 1 and steps[0].tool == "next_buses" and "07:50" in steps[0].output

    monkeypatch.setenv("HAKUBA_MCP_TOKEN", "super-secret-token")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-should-be-dropped")
    env = sanitized_env()
    assert "HAKUBA_MCP_TOKEN" not in env
    assert "ANTHROPIC_API_KEY" not in env

    captured_env: dict[str, str] = {}

    def fake_run(cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        nonlocal captured_env
        captured_env = dict(kwargs["env"])  # type: ignore[arg-type]
        assert cmd[0] == "gemini"
        return subprocess.CompletedProcess(args=cmd, returncode=0, stdout=stream, stderr="")

    monkeypatch.setattr(run_eval.subprocess, "run", fake_run)
    mcp_cfg = tmp_path / "mcp.json"
    mcp_cfg.write_text('{"mcpServers":{}}')
    outcome = run_one_gemini({"id": "q1", "lang": "en", "question": "Bus?"}, mcp_cfg, None)
    assert outcome.answer == "Take 07:50."
    assert "HAKUBA_MCP_TOKEN" not in captured_env


def test_trajectory_roundtrip_and_offline_grade_outcomes(tmp_path: Path) -> None:
    traj = tmp_path / "runs.jsonl"
    outcomes = [
        Outcome(
            id="q1",
            lang="en",
            called=["next_buses"],
            answer="Take 07:50.",
            turns=1,
            seconds=2.5,
            steps=[Step("next_buses", {"r": "goryu"}, '{"times":["07:50"]}', False, 1, 2, True)],
        )
    ]
    save_trajectories(traj, outcomes)
    loaded = load_trajectories(traj)
    assert len(loaded) == 1 and loaded[0].steps[0].tool == "next_buses"

    q = {"id": "q1", "question": "Bus to Goryu?", "required": ["next_buses"], "optional": []}
    q["check"] = "07:50"
    metrics, rows = grade_outcomes(grade_all([q], loaded))
    assert metrics == {"l2_pass_rate": 1.0}
    assert [r.experiment for r in rows] == ["L2 only"]


def test_agy_runner_reads_mcp_trace_and_sanitizes_env(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("HAKUBA_MCP_TOKEN", "secret-token")

    def fake_run(cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        assert cmd[0] == "agy" and "-p" in cmd
        env = dict(kwargs["env"])  # type: ignore[arg-type]
        assert "HAKUBA_MCP_TOKEN" not in env
        cwd = Path(str(kwargs["cwd"]))
        mcp_json = json.loads((cwd / ".mcp.json").read_text(encoding="utf-8"))
        trace_file = Path(mcp_json["mcpServers"]["hakuba"]["env"]["HAKUBA_MCP_EVAL_TRACE"])
        trace_file.write_text(
            json.dumps(
                {
                    "tool": "next_buses",
                    "input": {"resort": "goryu"},
                    "output": '{"times":["07:50"]}',
                    "is_error": False,
                    "start_ns": 1,
                    "end_ns": 2,
                }
            )
            + "\n",
            encoding="utf-8",
        )
        return subprocess.CompletedProcess(
            args=cmd, returncode=0, stdout="Take the 07:50 bus (timetable estimate).", stderr=""
        )

    monkeypatch.setattr(run_eval.subprocess, "run", fake_run)
    mcp_cfg = tmp_path / "mcp.json"
    mcp_cfg.write_text(
        json.dumps({"mcpServers": {"hakuba": {"command": "hakuba-mcp", "env": {}}}}),
        encoding="utf-8",
    )
    outcome = run_one_agy({"id": "q1", "lang": "en", "question": "Bus to Goryu?"}, mcp_cfg, None)
    assert outcome.called == ["next_buses"]
    assert len(outcome.steps) == 1 and "07:50" in outcome.steps[0].output
    assert "07:50" in outcome.answer
    assert load_mcp_trace_steps(tmp_path / "missing.jsonl") == []


def test_tracking_credentials_stay_out_of_agent_processes(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ("LANGFUSE_SECRET_KEY", "MLFLOW_TRACKING_PASSWORD"):
        monkeypatch.setenv(key, "synthetic")
        assert key not in sanitized_env()
