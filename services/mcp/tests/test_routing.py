"""Intent routing (SPEC-agent-tools): the classifier's own eval, the path Ask walks, its trace and
the invariant that checks it, and looking a session up by position."""

import asyncio
import json
from pathlib import Path
from typing import Any, cast

import pytest
import respx
import route_eval
import session
from anthropic import AsyncAnthropic
from invariants import Step, check
from run_eval import Outcome, load_trajectories, save_trajectories
from test_ask import API, FakeClient, msg, tool_use
from test_tracing import Sent, everything
from test_tracing import sent as sent  # the fixture

from hakuba_mcp import ask, routing, tracing
from hakuba_mcp.routing import classify
from hakuba_mcp.server import mcp

CASES: list[dict[str, Any]] = json.loads(route_eval.CASES.read_text(encoding="utf-8"))
DEV: list[dict[str, Any]] = json.loads(route_eval.DEV.read_text(encoding="utf-8"))
SNOW_Q = "How deep is the snow at Goryu right now?"
BUS_Q = "When is the next bus from Hakuba Alps Hotel to Tsugaike?"
INN = {
    "id": "x",
    "name": "Hakuba Alps Hotel",
    "kind": "lodging",
    "coord": {"lat": 36.7, "lng": 137.86},
}
DONE = msg([{"type": "text", "text": "80 cm.", "citations": None}])


def test_the_classifier_fixes_no_wrong_path() -> None:
    found = {c["id"]: route_eval.judge(c, classify(c["question"])) for c in CASES}
    assert "error" not in found.values()
    assert [route_eval.judge_dev(q, classify(q["question"])) for q in DEV].count("error") == 0
    # `passes` says which cases were right; one that was must stay so
    assert {c["id"] for c in CASES if c["passes"]} == {i for i, b in found.items() if b == "right"}


def test_three_buckets_and_a_penalised_score() -> None:
    line = route_eval.line("x", ["right", "right", "error", "abstain"])
    assert line == "x: right 2 / error 1 / abstain 1 of 4 · penalised score +0.25"
    bus = {"intent": "next_bus", "path": ["search_place", "next_buses"]}
    assert route_eval.judge(bus, routing.OPEN) == "abstain"
    assert route_eval.judge(bus, routing.Route("snow", ("snow_conditions",))) == "error"
    needs_rank = {"required": ["next_buses", "rank_resorts"]}
    path = routing.Route("next_bus", ("search_place", "next_buses"))
    assert route_eval.judge_dev(needs_rank, path) == "error"


def test_paths_use_real_tools_and_every_resort_has_a_name() -> None:
    names: set[str] = {t.name for t in cast(list[Any], asyncio.run(mcp.list_tools()))}
    assert {t for c in CASES for t in cast(list[str], c["path"] or [])} <= names
    resorts = json.loads((route_eval.HERE.parents[2] / "data" / "resorts.json").read_text())
    assert set(routing.RESORTS) == {r["id"] for r in resorts}
    for r in resorts:
        for name in r["name"].values():
            assert classify(f"{name}の積雪は何センチですか?").intent == "snow", name


def answer(fake: FakeClient, question: str) -> dict[str, Any]:
    return asyncio.run(ask.answer(cast(AsyncAnthropic, fake), question, None))


def choices(fake: FakeClient) -> list[Any]:
    return [r["tool_choice"].get("name", r["tool_choice"]["type"]) for r in fake.messages.requests]


@respx.mock
def test_routing_is_off_until_it_is_switched_on() -> None:
    respx.get(f"{API}/api/places/suggest").respond(json=[INN])
    fake = FakeClient([tool_use("search_place", {"query": "x"}), DONE])
    out = answer(fake, BUS_Q)
    assert choices(fake) == ["auto", "auto"]
    assert out["route"] == {"intent": "next_bus", "path": []}


@respx.mock
def test_a_fixed_path_is_walked_in_order_and_then_answered(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HAKUBA_ASK_ROUTING", "1")
    respx.get(f"{API}/api/places/suggest").respond(json=[INN])
    respx.get(f"{API}/api/bus/options").respond(
        json={"status": "ok", "basis": "published", "resorts": [BUS]}
    )
    fake = FakeClient(
        [
            tool_use("search_place", {"query": "Hakuba Alps Hotel"}),
            tool_use("next_buses", {"origin": "36.7,137.86"}),
            DONE,
        ]
    )
    out = answer(fake, BUS_Q)
    assert choices(fake) == ["search_place", "next_buses", "none"]
    assert out["route"] == {"intent": "next_bus", "path": ["search_place", "next_buses"]}
    # the cached prefix is the same as without a route
    assert len(fake.messages.requests[0]["tools"]) == len(ask.ASK_TOOLS)


BUS = {
    "resortId": "tsugaike",
    "options": [
        {
            "boardStopId": "s",
            "boardStopName": "Stop",
            "walkS": 60,
            "departsAt": "2026-12-28T08:00:00+09:00",
            "arrivesAt": "2026-12-28T08:20:00+09:00",
            "rideS": 1200,
            "routeName": "e2",
            "timed": True,
        }
    ],
}


@respx.mock
def test_when_a_step_fails_the_agent_takes_over(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HAKUBA_ASK_ROUTING", "1")
    respx.get(f"{API}/api/places/suggest").respond(json=[])
    fake = FakeClient([tool_use("search_place", {"query": "x"}), DONE])
    answer(fake, BUS_Q)
    assert choices(fake) == ["search_place", "auto"]


def test_a_path_ask_has_no_tool_for_is_left_to_the_agent(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HAKUBA_ASK_ROUTING", "1")
    fake = FakeClient([DONE])
    out = answer(fake, "Which shuttle lines stop at Echoland Main Street?")
    assert choices(fake) == ["auto"]
    assert out["route"] == {"intent": "stop_lines", "path": []}


# --- the invariant ----------------------------------------------------------------------------


def step(tool: str, ok: bool = True) -> Step:
    return Step(tool, {}, "{}", not ok, 0, 1_000_000_000, answered=True)


@pytest.mark.parametrize(
    ("route", "called", "status"),
    [
        (None, ["next_buses"], "n/a"),
        ({"intent": "next_bus", "path": []}, ["route"], "ok"),  # known, not enforced
        ({"intent": "next_bus", "path": ["search_place", "next_buses"]}, None, "ok"),
        ({"intent": "open", "path": []}, None, "violated"),  # not what the rule says
        ({"intent": "next_bus", "path": ["next_buses"]}, ["next_buses"], "violated"),
        (
            {"intent": "next_bus", "path": ["search_place", "next_buses"]},
            ["next_buses"],
            "violated",
        ),
        (
            {"intent": "next_bus", "path": ["search_place", "next_buses"]},
            ["search_place", "next_buses", "route"],
            "violated",
        ),
    ],
)
def test_the_route_invariant(route: Any, called: list[str] | None, status: str) -> None:
    steps = [step(t) for t in called or ["search_place", "next_buses"]]
    found = check({"question": BUS_Q}, steps, "x", route=route)[-1]
    assert (found.name, found.status) == ("route", status), found.evidence


def test_a_failed_step_ends_the_fixed_path() -> None:
    route = {"intent": "next_bus", "path": ["search_place", "next_buses"]}
    steps = [step("search_place", ok=False), step("search_place"), step("route")]
    assert check({"question": BUS_Q}, steps, "x", route=route)[-1].status == "ok"


# --- the trace, and reading it by position ------------------------------------------------------


@respx.mock
def test_a_session_is_traced_in_order_without_the_question(sent: Sent) -> None:
    respx.get(f"{API}/api/places/suggest").respond(json=[INN])
    fake = FakeClient([tool_use("search_place", {"query": "Hakuba Alps Hotel"}), DONE])
    with tracing.in_session("ask-1"):
        answer(fake, BUS_Q)
    tracing.flush()
    assert [t.info.trace_metadata[tracing.POSITION] for t in sent.traces] == ["0", "1"]
    assert {t.info.trace_metadata[tracing.SESSION] for t in sent.traces} == {"ask-1"}
    (first,) = sent.traces[0].data.spans
    assert (first.attributes["intent"], first.attributes["enforced"]) == ("next_bus", False)
    assert "Alps" not in "".join(map(everything, sent.traces))


@pytest.mark.parametrize(
    ("at", "want"),
    [("3", [3]), ("2:4", [2, 3, 4]), ("-1", [5]), ("-2:", [4, 5]), (":2", [1, 2]), ("9", [])],
)
def test_a_slice_of_positions(at: str, want: list[int]) -> None:
    assert session.cut(at, [1, 2, 3, 4, 5]) == want


def test_a_saved_run_is_read_by_position_and_keeps_its_route(tmp_path: Path) -> None:
    steps = [step("search_place"), step("next_buses")]
    route: dict[str, Any] = {"intent": "next_bus", "path": []}
    run = Outcome("q1", "en", [], "x", 1, 1.0, steps=steps, route=route)
    save_trajectories(tmp_path / "r.jsonl", [run])
    assert load_trajectories(tmp_path / "r.jsonl")[0].route == route
    found = session.from_file(tmp_path / "r.jsonl", "q1")
    assert found[2]["tool"] == "next_buses"
    assert session.brief(2, found[2]).split() == [
        "2",
        "next_buses",
        "ok",
        "1.0",
        "s,",
        "2",
        "chars",
    ]


def test_mlflow_finds_a_session_by_its_id(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pytest.importorskip("sqlparse", reason="needs the eval group: searching traces is full MLflow")
    import mlflow
    from mlflow.entities.trace_location import MlflowExperimentLocation

    monkeypatch.delenv("MLFLOW_EXPERIMENT_ID", raising=False)
    where = MlflowExperimentLocation(experiment_id=tracing.experiment())
    before = mlflow.get_tracking_uri()
    mlflow.set_tracking_uri(f"sqlite:///{tmp_path / 'm.db'}")
    try:
        for name, tools in (("ask-a", ["search_place", "route"]), ("ask-b", ["next_buses"])):
            for i, tool in enumerate(tools, start=1):
                with mlflow.start_span(name=tool, trace_destination=where) as span:
                    mlflow.update_current_trace(
                        metadata={tracing.SESSION: name, tracing.POSITION: str(i)}
                    )
                    span.set_attribute("args", ["origin"])
        mlflow.flush_trace_async_logging()
        found = session.from_mlflow("ask-a")
    finally:
        mlflow.set_tracking_uri(before)
    assert [(i, s["tool"]) for i, s in found.items()] == [(1, "search_place"), (2, "route")]


def test_router_gate_does_not_reward_abstaining_on_everything() -> None:
    right: list[route_eval.Bucket] = ["right"]
    abstain: list[route_eval.Bucket] = ["abstain"]
    assert route_eval.passes(right * 48, right * 27 + abstain * 73)
    assert not route_eval.passes(right * 48, abstain * 100)
    assert not route_eval.passes(right * 48, right * 99 + ["error"])
