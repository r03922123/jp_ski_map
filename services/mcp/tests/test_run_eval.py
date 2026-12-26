import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
import run_eval
from graders import L2Result
from run_eval import (
    Grade,
    Outcome,
    Step,
    api_label,
    grade_one,
    parse_steps,
    parse_stream,
    redact,
    report,
    run_one,
    score,
    summarize,
    wilson,
)

Q = {
    "required": ["search_place", "rank_resorts"],
    "optional": ["route"],
}


def line(event: dict[str, object]) -> str:
    return json.dumps(event)


def test_parse_stream_collects_tool_calls_answer_and_auth_errors() -> None:
    lines = [
        line({"type": "system", "subtype": "init"}),
        line(
            {
                "type": "assistant",
                "message": {
                    "content": [
                        {"type": "text", "text": "Looking up"},
                        {"type": "tool_use", "name": "mcp__hakuba__search_place", "input": {}},
                    ]
                },
            }
        ),
        "not json",
        line(
            {
                "type": "result",
                "subtype": "success",
                "result": "Happo-One",
                "num_turns": 3,
                "total_cost_usd": 0.0421,
            }
        ),
    ]
    assert parse_stream(lines) == (["search_place"], "Happo-One", 3, "", 0.0421)
    failed = [line({"type": "result", "subtype": "success", "is_error": True, "result": "Login"})]
    assert parse_stream(failed)[3] == "Login"


def test_score_precision_recall_parts_and_missing() -> None:
    # every call counts: without the calls' arguments a second rank_resorts is not a repeat
    s = score(Q, ["search_place", "rank_resorts", "rank_resorts", "next_buses"])
    assert (s["hit"], s["required"], s["relevant"], s["calls"]) == (2, 2, 3, 4)
    assert (s["precision"], s["extra"], s["repeats"]) == (0.75, ["next_buses"], [])
    assert s["missing"] == []
    assert score(Q, ["rank_resorts"])["missing"] == ["search_place"]


def step(tool: str, args: dict[str, Any], *, ok: bool = True) -> Step:
    return Step(tool, args, "{}" if ok else "timeout", not ok, 1, 2, True)


def test_precision_counts_a_repeated_call_with_the_same_arguments_as_waste() -> None:
    q = {"required": ["search_place", "next_buses"], "optional": []}
    called = ["search_place", "next_buses", "next_buses"]
    at8, at9 = {"origin": "a", "at": "08:00"}, {"origin": "a", "at": "09:00"}
    same = score(
        q,
        called,
        [
            step("search_place", {"q": "x"}),
            step("next_buses", at8),
            step("next_buses", dict(reversed(at8.items()))),
        ],
    )
    assert (same["relevant"], same["calls"], same["repeats"]) == (2, 3, ["next_buses"])
    assert same["precision"] == 2 / 3
    # other arguments are another question to the tool, not a repeat
    other = score(
        q,
        called,
        [step("search_place", {"q": "x"}), step("next_buses", at8), step("next_buses", at9)],
    )
    assert (other["relevant"], other["repeats"]) == (3, [])
    # a retry after the same call failed is the recovery L2 wants, not waste
    retry = score(
        q,
        called,
        [
            step("search_place", {"q": "x"}),
            step("next_buses", at8, ok=False),
            step("next_buses", at8),
        ],
    )
    assert (retry["relevant"], retry["repeats"]) == (3, [])
    # recall stays by tool name
    assert (same["hit"], same["required"], same["missing"]) == (2, 2, [])
    assert score(q, [])["precision"] is None


def test_l2_fails_a_question_below_the_precision_bar_but_not_a_decline() -> None:
    q = {"id": "a", "required": ["search_place", "next_buses"], "optional": [], "check": "x"}
    at8 = {"origin": "a", "at": "08:00"}
    steps = [step("search_place", {"q": "x"}), step("next_buses", at8), step("next_buses", at8)]
    o = Outcome("a", "en", [s.tool for s in steps], "08:13", 3, 1.0, steps=steps)
    g = grade_one(q, o)
    assert not g.passed and g.l2.reasons == ["low_tool_precision:0.67<0.80"]
    assert g.l2.tool_precision == 2 / 3
    assert grade_one(q, o, min_tool_precision=0.6).passed
    # a question the agent rightly answered without a tool has no precision to gate
    decline: dict[str, Any] = {"id": "d", "required": [], "optional": [], "check": "no data"}
    none = grade_one(decline, Outcome("d", "en", [], "I have no crowd data.", 1, 1.0))
    assert none.passed and none.l2.tool_precision is None


def test_any_of_needs_one_tool_of_the_group() -> None:
    # snow can come from either tool; requiring one of them would fail the other path
    q = {
        "required": ["search_place", "next_buses"],
        "any_of": [["snow_conditions", "rank_resorts"]],
        "optional": ["route"],
    }
    via_rank = score(q, ["search_place", "rank_resorts", "next_buses"])
    assert not via_rank["missing"] and (via_rank["hit"], via_rank["required"]) == (3, 3)
    assert via_rank["relevant"] == via_rank["calls"] == 3
    neither = score(q, ["search_place", "next_buses"])
    assert neither["missing"] == ["rank_resorts|snow_conditions"]


def test_report_gives_the_pass_rate_with_its_error_and_the_cost() -> None:
    questions = [Q | {"id": i, "check": "names Happo"} for i in ("a", "b", "c", "d")]
    tools = ["search_place", "rank_resorts"]
    outcomes = [
        Outcome("a", "en", tools, "Happo", 3, 40.0, cost_usd=0.04),
        Outcome("b", "en", tools, "Happo", 3, 60.0, cost_usd=0.06),
        Outcome("c", "ja", tools, "Happo", 4, 50.0, cost_usd=0.05),
        Outcome("d", "zh", ["search_place"], "Goryu", 2, 90.0, cost_usd=0.05),  # no ranking
    ]
    lines = report(questions, outcomes).splitlines()
    # 3 of 4: sample sd 0.5 / sqrt(4) = 0.25, the same formula as the search eval
    assert "**3/4 passed** (0.75 ± 0.25 SE, 95% interval 0.30–0.95)" in lines[0]
    assert "cost $0.20 ($0.050 per question, 4 of 4 reported)" in lines[0]
    assert "median 55 s" in lines[0]
    assert lines[4].endswith("| 3 | 40 | 0.040 |")  # question a's own row


def test_report_counts_passes_by_language_and_capability() -> None:
    langs = {"a": "en", "b": "ja", "c": "zh-TW", "d": "zh-CN"}
    questions = [
        Q | {"id": i, "lang": lang, "capability": "rank", "check": "names Happo"}
        for i, lang in langs.items()
    ]
    tools = ["search_place", "rank_resorts"]
    outcomes = [Outcome(i, lang, tools, "Happo", 3, 40.0) for i, lang in langs.items()]
    outcomes[3] = Outcome("d", "zh-CN", ["search_place"], "Goryu", 2, 40.0)  # no ranking
    lines = report(questions, outcomes).splitlines()
    assert "Passed by language: en 1/1 · ja 1/1 · zh-CN 0/1 · zh-TW 1/1" in lines
    assert "Passed by capability: rank 3/4" in lines


def test_a_run_that_reported_no_cost_is_left_out_of_the_average() -> None:
    questions = [Q | {"id": i, "check": "names Happo"} for i in ("a", "b", "c")]
    tools = ["search_place", "rank_resorts"]
    outcomes = [
        Outcome("a", "en", tools, "Happo", 3, 40.0, cost_usd=0.10),
        Outcome("b", "en", tools, "Happo", 3, 60.0, cost_usd=0.10),
        Outcome("c", "en", [], "", 0, 420.0, "timeout"),  # the longest run, and no cost
    ]
    lines = report(questions, outcomes).splitlines()
    # not $0.067 each: the timed-out run cost something, we just don't know what
    assert "cost $0.20 ($0.100 per question, 2 of 3 reported)" in lines[0]
    assert lines[6].endswith("| 0 | 420 | - |")


def test_the_interval_keeps_its_width_when_every_question_passes() -> None:
    # at 8 of 8 the standard error is 0, which would read as certain
    low, high = wilson(8, 8)
    assert (round(low, 2), high) == (0.68, 1.0)
    assert tuple(round(x, 2) for x in wilson(7, 8)) == (0.53, 0.98)
    assert tuple(round(x, 2) for x in wilson(0, 8)) == (0.0, 0.32)
    assert wilson(0, 0) == (0.0, 1.0)  # no questions: nothing is known


def test_report_of_no_questions_does_not_divide_by_zero() -> None:
    first = report([], []).splitlines()[0]
    assert first.startswith("**0/0 passed** (0.00 ± 0.00 SE, 95% interval 0.00–1.00)")
    assert "0 of 0 reported" in first


def test_run_one_keeps_the_cost_the_cli_reported(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    stream = line(
        {
            "type": "result",
            "subtype": "success",
            "result": "Happo-One",
            "num_turns": 3,
            "total_cost_usd": 0.07,
        }
    )

    def fake_run(*_args: object, **_kwargs: object) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(args=[], returncode=0, stdout=stream, stderr="")

    monkeypatch.setattr(run_eval.subprocess, "run", fake_run)
    question = {"id": "a", "lang": "en", "question": "Where should I ski?"}

    outcome = run_one(question, tmp_path / "mcp.json", None)

    assert (outcome.answer, outcome.turns, outcome.error) == ("Happo-One", 3, "")
    assert outcome.cost_usd == 0.07


def tool_events() -> list[str]:
    use = {
        "type": "tool_use",
        "id": "t1",
        "name": "mcp__hakuba__route",
        "input": {"destination": "happo-one"},
    }
    bad: dict[str, object] = {
        "type": "tool_use",
        "id": "t2",
        "name": "mcp__hakuba__rank_resorts",
        "input": {},
    }
    return [
        line(
            {
                "type": "assistant",
                "timestamp": "2026-11-16T08:37:01.000Z",
                "message": {"content": [use]},
            }
        ),
        line(
            {
                "type": "assistant",
                "timestamp": "2026-11-16T08:37:01.500Z",
                "message": {"content": [bad]},
            }
        ),
        line(
            {
                "type": "user",
                "timestamp": "2026-11-16T08:37:02.250Z",
                "message": {
                    "content": [
                        {
                            "type": "tool_result",
                            "tool_use_id": "t1",
                            "content": '{"durationMin":7.7}',
                        },
                        {
                            "type": "tool_result",
                            "tool_use_id": "t2",
                            "is_error": True,
                            "content": [{"type": "text", "text": "Hakuba API 422"}],
                        },
                    ]
                },
            }
        ),
    ]


def test_parse_steps_pairs_each_tool_call_with_its_result_and_times() -> None:
    steps = parse_steps(tool_events())
    assert [(s.tool, s.input, s.output, s.is_error) for s in steps] == [
        ("route", {"destination": "happo-one"}, '{"durationMin":7.7}', False),
        ("rank_resorts", {}, "Hakuba API 422", True),
    ]
    assert steps[0].end_ns - steps[0].start_ns == 1_250_000_000
    # a call the CLI never answered (a timeout) keeps its start and an empty result
    unanswered = parse_steps(tool_events()[:1])[0]
    assert (unanswered.output, unanswered.end_ns) == ("", unanswered.start_ns)
    assert not unanswered.answered


def test_summary_numbers_match_the_report() -> None:
    questions = [Q | {"id": i, "check": "names Happo"} for i in ("a", "b")]
    tools = ["search_place", "rank_resorts"]
    outcomes = [
        Outcome("a", "en", tools, "Happo", 3, 40.0, cost_usd=0.04),
        Outcome("b", "en", ["search_place", "next_buses"], "Goryu", 2, 60.0),
    ]
    s = summarize(questions, outcomes)
    assert (s["passed"], s["n"], s["pass_rate"]) == (1, 2, 0.5)
    # b called next_buses, which is neither required nor optional: 3 of 4 calls relevant
    assert (s["hit"], s["required"], s["relevant"], s["calls"]) == (3, 4, 3, 4)
    assert (s["tool_recall"], s["tool_precision"]) == (0.75, 0.75)
    assert (s["cost_usd"], s["cost_reported"], s["median_seconds"]) == (0.04, 1, 50.0)
    assert s["tool_errors"] == 0
    outcomes[0].steps = parse_steps(tool_events())  # route ok, rank_resorts failed
    assert summarize(questions, outcomes)["tool_errors"] == 1
    assert report(questions, outcomes).splitlines()[0].endswith("· tool errors 1")


def test_the_report_never_names_a_deployed_api() -> None:
    assert api_label("http://127.0.0.1:8010") == "http://127.0.0.1:8010"
    assert api_label("https://example.vercel.app") == "deployed API (HAKUBA_API_URL)"
    # an agent can quote the URL from a "not reachable" tool error
    quoted = "Hakuba API not reachable at https://example.vercel.app (ConnectError)"
    assert redact(quoted, "https://example.vercel.app/") == (
        "Hakuba API not reachable at deployed API (HAKUBA_API_URL) (ConnectError)"
    )
    assert redact("at http://127.0.0.1:8010", "http://127.0.0.1:8010") == "at http://127.0.0.1:8010"


def test_a_timed_out_run_keeps_the_tool_calls_it_made(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def fake_run(*_args: object, **_kwargs: object) -> subprocess.CompletedProcess[str]:
        # the partial output arrives as bytes, even with text=True
        raise subprocess.TimeoutExpired("claude", 420, output="\n".join(tool_events()).encode())

    monkeypatch.setattr(run_eval.subprocess, "run", fake_run)
    outcome = run_one({"id": "a", "lang": "en", "question": "?"}, tmp_path / "mcp.json", None)
    assert (outcome.error, outcome.called) == ("timeout", ["route", "rank_resorts"])
    assert [s.tool for s in outcome.steps] == ["route", "rank_resorts"]
    assert outcome.started_ns > 0


def test_run_one_passes_the_parsed_steps_through(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def fake_run(*_args: object, **_kwargs: object) -> subprocess.CompletedProcess[str]:
        out = "\n".join(tool_events())
        return subprocess.CompletedProcess(args=[], returncode=0, stdout=out, stderr="")

    monkeypatch.setattr(run_eval.subprocess, "run", fake_run)
    outcome = run_one({"id": "a", "lang": "en", "question": "?"}, tmp_path / "mcp.json", None)
    assert [(s.tool, s.answered) for s in outcome.steps] == [
        ("route", True),
        ("rank_resorts", True),
    ]


def test_plain_string_content_is_skipped_not_a_crash() -> None:
    text = line(
        {"type": "user", "timestamp": "2026-11-16T08:37:01.000Z", "message": {"content": "hi"}}
    )
    assert parse_steps([text]) == []
    assert parse_stream([text])[0] == []


def test_mlflow_run_records_the_run_and_one_trace_per_question(tmp_path: Path) -> None:
    pytest.importorskip("mlflow.genai")  # full MLflow (eval group), not the tracing SDK
    mlflow = pytest.importorskip("mlflow")
    from mlflow_scorers import log_grades, mlflow_run

    uri = f"sqlite:///{tmp_path / 'mlflow.db'}"
    questions = [Q | {"id": i, "lang": "en", "question": "Where?", "check": "x"} for i in "ab"]
    steps = parse_steps(tool_events())
    outcomes = [
        Outcome("a", "en", ["search_place", "rank_resorts"], "Happo", 3, 4.0, steps=steps),
        Outcome("b", "en", ["route"], "Goryu", 2, 3.0, error="timeout"),
    ]

    # a's rank_resorts call failed, so its own L2 would fail; pass the grades to test logging only
    grades = [Grade(L2Result(passed=True)), Grade(L2Result(passed=False))]
    with mlflow_run(questions, outcomes, {"model": "test"}, uri, tmp_path) as (run_id, trace_ids):
        log_grades(questions, outcomes, grades, "report", trace_ids)

    mlflow.set_tracking_uri(uri)
    run = mlflow.get_run(run_id)
    assert run.data.metrics["pass_rate"] == 0.5
    assert run.data.params["model"] == "test"
    traces = mlflow.search_traces(run_id=run_id, return_type="list")
    assert sorted(t.info.request_preview or "" for t in traces) == ['{"question": "Where?"}'] * 2
    a = next(t for t in traces if t.info.tags.get("question_id") == "a")
    assert [s.name for s in a.data.spans] == ["a", "route", "rank_resorts"]
    assert a.data.spans[2].status.status_code == "ERROR"
    assert [(x.name, x.value) for x in a.info.assessments] == [("passed", True)]
    b = next(t for t in traces if t.info.tags.get("question_id") == "b")
    assert b.data.spans[0].status.status_code == "ERROR"  # the run timed out
    assert [(x.name, x.value) for x in b.info.assessments] == [("passed", False)]


QUESTIONS = [
    q
    for name in ("trip_questions.json", "trip_questions_heldout.json")
    for q in run_eval.load_questions(run_eval.HERE / name)
]
TOOLS = {
    "search_place",
    "rank_resorts",
    "next_buses",
    "route",
    "snow_conditions",
    "stop_lines",
    "line_stops",
}


def test_question_ids_are_unique_and_tools_are_real() -> None:
    ids = [q["id"] for q in QUESTIONS]
    assert len(ids) == len(set(ids))
    for q in QUESTIONS:
        named = {*q["required"], *q["optional"], *(t for g in q.get("any_of", []) for t in g)}
        assert named <= TOOLS, q["id"]
        assert q["lang"] in ("en", "ja", "zh-TW", "zh-CN"), q["id"]


@pytest.mark.parametrize("q", QUESTIONS, ids=[q["id"] for q in QUESTIONS])
def test_every_question_gives_the_judge_an_expected_answer(q: dict[str, Any]) -> None:
    # L3 grades correctness against `check`; an empty one would let any answer pass R1_CORRECT
    assert len(q["check"].split()) >= 3, q["id"]
