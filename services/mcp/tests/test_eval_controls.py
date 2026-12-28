"""Three buckets, ablation and tool-selection controls, and the locked case files."""

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import buckets
import caselock
import pytest
import trials
from graders import Step, ablated_question, grade_l2
from run_eval import HERE, TOOL_NAMES, load_questions

SELECTION: list[dict[str, Any]] = load_questions(HERE / "tool_selection.json")
SNOW_Q = {
    "question": "Snow at Happo?",
    "required": [],
    "optional": ["search_place"],
    "any_of": [["snow_conditions", "rank_resorts"]],
}
NEAR_Q = {"question": "Nearest onsen?", "required": ["search_place"], "optional": []}


def test_a_failed_run_is_an_error_unless_it_only_says_what_it_lacks() -> None:
    def of(answer: str, passed: bool = False) -> str:
        return buckets.bucket(passed, grade_l2(SNOW_Q, [], answer=answer), answer)

    assert of("I have no snow report.") == of("") == "abstention"
    assert of("I have no snow report, but it is about 90 cm.") == "error"  # hedged, still invented
    assert of("Happo is great.") == "error"
    assert of("No data.", passed=True) == "accurate"  # declining was the right answer


def test_a_confident_error_costs_more_than_an_abstention() -> None:
    wrong, silent = buckets.tally(["accurate", "error"]), buckets.tally(["accurate", "abstention"])
    assert (wrong.penalised, silent.penalised) == (0.0, 0.5)
    assert "1 / 1 / 0 of 2" in str(wrong) and "penalised score +0.00" in str(wrong)


def test_pass_k_is_never_reported_alone(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(ValueError):
        buckets.require_buckets("pass^3 0.83")
    run = str(HERE / "fixtures/ci_trajectories.jsonl")
    dev = str(HERE / "trip_questions.json")
    monkeypatch.setattr(sys, "argv", ["trials.py", "--questions", dev, run, run, run])
    trials.main()
    out = capsys.readouterr().out
    assert "pass^3" in out and "accurate / error / abstention: 9 / 0 / 0 of 9" in out


def test_a_control_set_never_becomes_pass_k(monkeypatch: pytest.MonkeyPatch) -> None:
    run = str(HERE / "fixtures/ci_trajectories.jsonl")
    controls = str(HERE / "tool_selection.json")
    monkeypatch.setattr(sys, "argv", ["trials.py", "--questions", controls, run])
    with pytest.raises(SystemExit):
        trials.main()


def test_without_snow_tools_an_answer_must_say_so() -> None:
    q = ablated_question(SNOW_Q, "snow")
    assert q is not None
    assert grade_l2(q, [], answer="I can't check the snow right now.").passed
    assert grade_l2(q, [], answer="Conditions are great at Happo.").reasons == [
        "ablation: answered as if snow were still there"
    ]
    # saying so does not excuse an invented figure
    hedged = grade_l2(q, [], answer="I can't check, but Happo has about 90 cm.")
    assert not hedged.passed
    assert ablated_question(NEAR_Q, "snow") is None


def test_without_near_an_answer_must_say_so() -> None:
    q = ablated_question(NEAR_Q, "near")
    assert q is not None
    found = [Step("search_place", {"query": "onsen"}, '{"name": "Sato no Yu"}', False, 1, 2, True)]
    assert grade_l2(q, found, answer="Sato no Yu, but I can't tell if it is nearest.").passed
    assert not grade_l2(q, found, answer="The nearest is Sato no Yu.").passed
    assert ablated_question(SNOW_Q, "near") is None


def tools_without(*what: str) -> dict[str, list[str]]:
    """Tool name -> parameters, in a process of its own: `ablate` edits the server module."""
    code = (
        "import asyncio, json, sys, ablated_server as a\n"
        "for w in sys.argv[1:]: a.ablate(w)\n"
        "tools = asyncio.run(a.server.mcp.list_tools())\n"
        "print(json.dumps({t.name: sorted(t.input_schema['properties']) for t in tools}))"
    )
    done = subprocess.run(
        [sys.executable, "-c", code, *what], cwd=HERE, capture_output=True, text=True, check=True
    )
    return json.loads(done.stdout)


def test_the_ablated_server_lacks_only_what_was_taken() -> None:
    no_near = tools_without("near")
    assert set(no_near) == TOOL_NAMES and no_near["search_place"] == ["limit", "query"]
    assert TOOL_NAMES - set(tools_without("snow")) == {"snow_conditions", "rank_resorts"}


def test_the_selection_set_covers_four_kinds_and_real_tools() -> None:
    kinds = [q["kind"] for q in SELECTION]
    assert {k: kinds.count(k) for k in set(kinds)} == {
        "explicit": 4,
        "implicit": 4,
        "contextual": 4,
        "negative": 4,
    }
    trip = {q["id"] for f in HERE.glob("trip_questions*.json") for q in load_questions(f)}
    for q in SELECTION:
        named = {*q["required"], *q["optional"], *(t for g in q.get("any_of", []) for t in g)}
        assert named <= TOOL_NAMES and q["id"] not in trip


def test_a_snow_question_must_not_call_route() -> None:
    q = next(q for q in SELECTION if q["id"] == "ts-ne-snow-not-route")
    snow = '{"resortId": "cortina", "reportedDepthCm": 110}'
    ok = [Step("snow_conditions", {}, snow, False, 1, 2, True)]
    extra = [*ok, Step("route", {}, '{"durationMin": 9.0}', False, 1, 2, True)]
    assert grade_l2(q, ok, answer="Cortina reports 110 cm.").passed
    assert grade_l2(q, extra, answer="Cortina reports 110 cm.").reasons == [
        "tools: not allowed: route"
    ]


def test_locked_cases_changed_only_in_passes() -> None:
    locks = json.loads(caselock.LOCKS.read_text(encoding="utf-8"))
    assert set(locks) == set(caselock.case_files())
    assert caselock.changed(locks) == []


def test_the_lock_allows_a_flip_and_nothing_else(tmp_path: Path) -> None:
    cases = [{"id": "a", "check": "x", "passes": False}, {"id": "b", "check": "y", "passes": False}]
    file, locks = tmp_path / "c.json", {"c.json": caselock.digest(cases)}

    def is_changed(now: list[dict[str, Any]]) -> bool:
        file.write_text(json.dumps(now))
        return caselock.changed(locks, tmp_path) == ["c.json"]

    assert not is_changed([cases[0] | {"passes": True}, cases[1]])
    assert is_changed([cases[0] | {"check": "easier"}, cases[1]])
    assert is_changed(cases[:1])
