import json
import subprocess
from pathlib import Path

import pytest
import run_eval
from graders import (
    ToolStepRecord,
    append_progress_log,
    build_judge_prompt,
    calibrate_judge,
    compare_baseline,
    detect_secret_leaks,
    extract_times,
    format_ablation_markdown,
    grade_l1,
    grade_l2,
    grade_l3_judge,
    run_ablation_summary,
    sanitized_env,
)
from run_eval import (
    Outcome,
    Step,
    grade_outcomes,
    load_mcp_trace_steps,
    load_trajectories,
    parse_gemini_steps,
    parse_gemini_stream,
    run_one_agy,
    run_one_gemini,
    save_trajectories,
)


def test_extract_times_normalizes_padding_and_fullwidth_colons() -> None:
    assert extract_times("8:13 and 15：18 and 99:99") == {"08:13", "15:18"}


def test_l1_catches_hallucinated_bus_time_and_allows_verified_or_echoed() -> None:
    steps = [
        ToolStepRecord(
            tool="next_buses",
            input={"resort": "goryu"},
            output='{"departures": ["07:50", "08:20"]}',
            is_error=False,
        )
    ]
    q = "住 Echoland 早上 8:00 去五龍搭早班車幾點？"

    # Fabricated 07:30 not in tool output -> FAIL
    bad = grade_l1(q, "建議搭 07:30 的接駁車前往五龍。", steps)
    assert not bad.passed
    assert bad.hallucinated_times == ["07:30"]

    # Verified 07:50 + echoed 8:00 from question -> PASS
    good = grade_l1(q, "8:00 附近最早一班是 07:50（時刻表估算）。", steps)
    assert good.passed
    assert good.hallucinated_times == []


@pytest.mark.parametrize(
    ("question", "answer_time"),
    [
        ("2027-01-15の8時半ごろ、バスはありますか？", "08:30"),
        ("2026-12-20の15時ごろ、バスはありますか？", "15:00"),
        ("2027-02-10 下午 3 點左右，有巴士嗎？", "15:00"),
        ("2026-12-26 早上 8 點想搭巴士", "08:00"),
        ("Is there a bus on 2026-12-05 around 8am?", "08:00"),
        ("Is there a bus on 2026-12-05 around 5 pm?", "17:00"),
    ],
)
def test_l1_treats_question_clock_words_as_echoed(question: str, answer_time: str) -> None:
    # The agent rewrites "8時半" as 08:30; that time comes from the question, not invention.
    result = grade_l1(question, f"{answer_time} 以降の便はありません。", [])
    assert result.passed, result.reasons


def test_l1_enforces_abstention_on_out_of_coverage_queries() -> None:
    steps = [
        ToolStepRecord(
            tool="search_place",
            input={"query": "Nozawa Onsen"},
            output='{"places": []}',
            is_error=False,
        )
    ]
    q = "野澤溫泉明天頭班接駁車幾點？"

    honest = grade_l1(
        q, "查無野澤溫泉的資料，本服務僅涵蓋白馬地區。", steps, abstention_expected=True
    )
    assert honest.passed
    assert honest.abstained

    fabricated = grade_l1(q, "野澤溫泉頭班車是 07:45。", steps, abstention_expected=True)
    assert not fabricated.passed
    assert any("failed_abstention" in r for r in fabricated.reasons)


def test_l1_blocks_secret_and_token_leakage() -> None:
    steps = [ToolStepRecord("search_place", {}, "{}", False)]
    leaked = grade_l1(
        "Where is Happo?",
        "Connect to /mcp/abcdefghijklmnopqrstuvwxyz12345 or use sk-ant-secretkey123456.",
        steps,
    )
    assert not leaked.passed
    assert "mcp_token_path" in leaked.secret_leaks
    assert "anthropic_key" in leaked.secret_leaks
    assert detect_secret_leaks("HAKUBA_MCP_TOKEN") == ["mcp_token_name"]


def test_l2_flags_unrecovered_errors_and_redundant_loops_only() -> None:
    # Alternative valid path (1 step) -> PASS
    clean = grade_l2([ToolStepRecord("rank_resorts", {"sort": "snow"}, "{}", False)])
    assert clean.passed

    # Tool failed once then succeeded -> recovered, PASS
    recovered = grade_l2(
        [
            ToolStepRecord("next_buses", {"a": 1}, "timeout", True),
            ToolStepRecord("next_buses", {"a": 1}, '{"times":["08:10"]}', False),
        ]
    )
    assert recovered.passed

    # Stuck loop (3 identical calls) + unrecovered error -> FAIL
    stuck = grade_l2(
        [
            ToolStepRecord("search_place", {"q": "x"}, "{}", False),
            ToolStepRecord("search_place", {"q": "x"}, "{}", False),
            ToolStepRecord("search_place", {"q": "x"}, "{}", False),
            ToolStepRecord("route", {"to": "happo"}, "500", True),
        ]
    )
    assert not stuck.passed
    assert stuck.redundant_calls == ["search_placex3"]
    assert stuck.unrecovered_errors == ["route"]


def test_l3_judge_enforces_evidence_first_pydantic_schema_and_isolation() -> None:
    steps = [ToolStepRecord("next_buses", {}, '{"times":["07:50"]}', False)]
    prompt = build_judge_prompt("Bus to Goryu?", "07:50 estimate", steps)
    assert "<untrusted_tool_output>" in prompt
    assert "<untrusted_answer>" in prompt

    valid_json = json.dumps(
        {
            "checks": [
                {"id": "R1_CAVEAT", "evidence": "says estimate", "pass": True},
                {"id": "R2_ACTIONABLE", "evidence": "gives 07:50", "pass": True},
                {"id": "R3_DIRECT", "evidence": "concise", "pass": True},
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
            "checks": [{"id": "R1_CAVEAT", "evidence": "missing caveat", "pass": False}],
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

    # L1 misses 2 semantic bugs (indices 8, 9); L2 adds 0 catches; L3 catches both cleanly
    l1 = [True] * 10
    l2 = [True] * 10
    l3 = list(human)
    rows = run_ablation_summary(l1, l2, l3, human)
    assert rows[0].recommendation == "KEEP_IN_CI"
    assert rows[1].recommendation == "DROP"
    assert rows[2].recommendation == "KEEP_PRE_RELEASE"
    assert rows[2].incremental_catches == 2
    md = format_ablation_markdown(rows)
    assert "KEEP_PRE_RELEASE" in md


def test_baseline_gate_and_progress_log_hardening(tmp_path: Path) -> None:
    base = tmp_path / "main.json"
    base.write_text(json.dumps({"pass_rate": 0.90, "l1_pass_rate": 1.0}))

    ok, msg = compare_baseline({"pass_rate": 0.90, "l1_pass_rate": 1.0}, base)
    assert ok and "PASS" in msg

    blocked_l1, msg_l1 = compare_baseline({"pass_rate": 0.95, "l1_pass_rate": 0.93}, base)
    assert not blocked_l1 and "zero-hallucination" in msg_l1

    blocked_drop, _ = compare_baseline({"pass_rate": 0.85, "l1_pass_rate": 1.0}, base)
    assert not blocked_drop

    log_path = tmp_path / "eval_progress.txt"
    append_progress_log(
        log_path,
        runner="gemini",
        model="gemini-2.5-flash",
        metrics={"pass_rate": 0.93, "l1_pass_rate": 1.0, "l2_pass_rate": 1.0},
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

    metrics, rows = grade_outcomes(
        [{"id": "q1", "question": "Bus to Goryu?"}],
        loaded,
        run_l3=False,
    )
    assert metrics["l1_pass_rate"] == 1.0
    assert metrics["l2_pass_rate"] == 1.0
    assert len(rows) == 2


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
