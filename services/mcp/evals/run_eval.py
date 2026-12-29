"""Agent eval: run trip questions through headless Claude Code with the hakuba MCP server.

Uses the owner's Claude Code subscription via the `claude` CLI; it never calls the Anthropic
API directly. Usage (from services/mcp):

    uv run python evals/run_eval.py [--out evals/last_run.md] [--workers 3] [--model sonnet]

Install the eval group with `uv sync --group eval`. MLflow records each question and its
tool calls, to the local MLflow store: `uv run mlflow ui --backend-store-uri sqlite:///mlflow.db`.
"""

import argparse
import importlib.util
import json
import math
import os
import statistics
import subprocess
import sys
import tempfile
import time
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from functools import partial
from pathlib import Path
from typing import Any, cast
from urllib.parse import urlsplit

from buckets import bucket, require_buckets, tally
from graders import (
    AblationRow,
    L2Result,
    L3Result,
    ablated_question,
    append_progress_log,
    compare_baseline,
    detect_secret_leaks,
    format_ablation_markdown,
    grade_l2,
    grade_l3_judge,
    run_ablation_summary,
    sanitized_env,
)
from invariants import Step

HERE = Path(__file__).resolve().parent
SERVER = HERE.parent / ".venv" / "bin" / "hakuba-mcp"
PREFIX = "mcp__hakuba__"
TIMEOUT_S = 420
TOOL_NAMES = frozenset(
    ("search_place", "rank_resorts", "next_buses", "route")
    + ("snow_conditions", "stop_lines", "line_stops")
)


@dataclass
class Outcome:
    id: str
    lang: str
    called: list[str]
    answer: str
    turns: int
    seconds: float
    error: str = ""
    cost_usd: float = 0.0  # 0 = not reported: a timed-out or crashed run gives none
    steps: list[Step] = field(default_factory=list[Step])
    started_ns: int = 0  # wall clock when the CLI started, for the trace's timeline
    route: dict[str, Any] | None = None  # how Ask routed it; a CLI agent has no router


def _events(lines: list[str]) -> Iterator[dict[str, Any]]:
    """The JSON events of a CLI's `stream-json` output; a line cut short is skipped."""
    for line in lines:
        try:
            yield json.loads(line)
        except json.JSONDecodeError:
            continue


def _blocks(event: dict[str, Any]) -> list[Any]:
    """A message's content blocks; a plain-string content has none to read."""
    content: Any = event.get("message", {}).get("content")
    if not isinstance(content, list):
        return []
    return [b for b in cast(list[Any], content) if not isinstance(b, str)]


def parse_stream(lines: list[str]) -> tuple[list[str], str, int, str, float]:
    """Tool names called (in order, prefix stripped), final answer, turns, error subtype,
    and the run's cost in USD as the CLI reports it (what the API would have charged)."""
    called: list[str] = []
    answer, turns, error, cost = "", 0, "", 0.0
    for event in _events(lines):
        if event.get("type") == "assistant":
            for block in _blocks(event):
                if block.get("type") == "tool_use":
                    called.append(str(block["name"]).removeprefix(PREFIX))
        elif event.get("type") == "result":
            answer = str(event.get("result") or "")
            turns = int(event.get("num_turns") or 0)
            cost = float(event.get("total_cost_usd") or 0.0)
            if event.get("is_error"):
                error = answer[:120] or str(event.get("subtype"))
            elif event.get("subtype") != "success":
                error = str(event.get("subtype"))
    return called, answer, turns, error, cost


def _ns(timestamp: str) -> int:
    t = datetime.fromisoformat(timestamp)  # whole seconds and microseconds apart: no float error
    return int(t.replace(microsecond=0).timestamp()) * 10**9 + t.microsecond * 1000


def parse_steps(lines: list[str]) -> list[Step]:
    """Each tool call with its input and result: a tool_use in an assistant event, answered by
    the tool_result with the same id in a later user event. The trace of a question."""
    steps: dict[str, Step] = {}
    for event in _events(lines):
        if event.get("type") not in ("assistant", "user") or "timestamp" not in event:
            continue
        at = _ns(event["timestamp"])
        for block in _blocks(event):
            if block.get("type") == "tool_use":
                name = str(block["name"]).removeprefix(PREFIX)
                steps[block["id"]] = Step(name, block.get("input") or {}, "", False, at, at)
            elif block.get("type") == "tool_result" and block.get("tool_use_id") in steps:
                content: Any = block.get("content")
                if isinstance(content, list):  # [{"type": "text", "text": ...}, ...]
                    items = cast(list[dict[str, Any]], content)
                    content = "".join(str(c.get("text", "")) for c in items)
                step = steps[block["tool_use_id"]]
                step.answered = True
                step.output, step.is_error, step.end_ns = (
                    str(content or ""),
                    bool(block.get("is_error")),
                    at,
                )
    return list(steps.values())


def repeated_calls(called: list[str], steps: list[Step] | None) -> list[bool]:
    """For each call, whether it repeats an earlier one: the same tool with the same arguments as
    an earlier call that succeeded. A retry after a failed or unanswered call is not a repeat, it
    is a recovery. Without each call's arguments (a trajectory saved without steps,
    or steps that don't line up with `called`), no call counts as a repeat."""
    if not steps or [s.tool for s in steps] != called:
        return [False] * len(called)
    done: set[tuple[str, str]] = set()
    repeated: list[bool] = []
    for s in steps:
        key = (s.tool, json.dumps(s.input, sort_keys=True, ensure_ascii=False))
        repeated.append(key in done)
        if not s.is_error and s.answered:
            done.add(key)
    return repeated


def score(q: dict[str, Any], called: list[str], steps: list[Step] | None = None) -> dict[str, Any]:
    """Per-question tool-call counts and the required tools that were not called.

    recall = required tools called / required, by tool name. An `any_of` group (e.g.
    snow_conditions or rank_resorts, which both give snow) counts as one required tool, met by
    any member.
    precision = needed calls / every call. A call is needed when its tool is required, optional
    or in an `any_of` group and it is not a repeat (`repeated_calls`), so calling next_buses
    twice with the same arguments costs precision. `precision` is None when no tool was called.
    """
    required = set(q["required"])
    groups = [set(g) for g in q.get("any_of", [])]
    allowed = required | set(q["optional"]) | set[str]().union(*groups)
    distinct = set(called)
    missing = sorted(required - distinct) + [
        "|".join(sorted(g)) for g in groups if not g & distinct
    ]
    repeated = repeated_calls(called, steps)
    relevant = sum(
        1 for tool, again in zip(called, repeated, strict=True) if tool in allowed and not again
    )
    return {
        "hit": len(distinct & required) + sum(1 for g in groups if g & distinct),
        "required": len(required) + len(groups),
        "relevant": relevant,
        "calls": len(called),
        "precision": relevant / len(called) if called else None,
        "missing": missing,
        "extra": sorted(distinct - allowed),
        "repeats": sorted(t for t, again in zip(called, repeated, strict=True) if again),
    }


def load_questions(path: Path) -> list[dict[str, Any]]:
    open_if_sealed(path, None)
    return json.loads(path.read_text(encoding="utf-8"))


@dataclass(frozen=True)
class Grade:
    """One question's verdict: L2 (the invariants) always, L3 (the outcome) when a judge ran."""

    l2: L2Result
    l3: L3Result | None = None

    @property
    def passed(self) -> bool:
        return self.l2.passed and (self.l3 is None or self.l3.passed)


def grade_one(q: dict[str, Any], o: Outcome, *, run_l3: bool = False) -> Grade:
    l2 = grade_l2(q, o.steps, answer=o.answer, error=o.error, called=o.called, route=o.route)
    if not run_l3:
        return Grade(l2)
    return Grade(l2, grade_l3_judge(q["question"], o.answer, o.steps, expected=q["check"]))


def grade_all(questions: list[dict[str, Any]], outcomes: list[Outcome]) -> list[Grade]:
    return [grade_one(q, o) for q, o in zip(questions, outcomes, strict=True)]


def wilson(passed: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson interval for a pass rate. Unlike rate ± standard error it keeps its width
    at 0/n and n/n, where the standard error is 0 and would read as certainty."""
    if n == 0:
        return 0.0, 1.0
    p = passed / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, centre - half), min(1.0, centre + half)


@dataclass
class CliRun:
    """What one headless CLI process left behind."""

    out: str
    error: str
    seconds: float
    started_ns: int

    @property
    def timed_out(self) -> bool:
        return self.error == "timeout"


def _run_cli(cmd: list[str], cwd: str, timeout_s: int = TIMEOUT_S) -> CliRun:
    """Run an agent CLI in `cwd`, a temporary folder outside the repo, so no CLAUDE.md is loaded.

    API keys, tokens and parent Claude Code vars are dropped, so the CLI uses only the
    subscription login and never sees repo/deploy secrets."""
    start, started_ns = time.monotonic(), time.time_ns()
    try:
        proc = subprocess.run(
            cmd, cwd=cwd, env=sanitized_env(), capture_output=True, text=True, timeout=timeout_s
        )
    except subprocess.TimeoutExpired as exc:
        # bytes even with text=True: the partial output is not decoded for us
        partial_out = (exc.stdout or b"").decode(errors="replace")
        return CliRun(partial_out, "timeout", TIMEOUT_S, started_ns)
    error = f"exit {proc.returncode}: {proc.stderr.strip()[:200]}" if proc.returncode else ""
    return CliRun(proc.stdout, error, time.monotonic() - start, started_ns)


Parsed = tuple[list[str], str, int, str, float]  # called, answer, turns, error, cost


def _outcome(q: dict[str, Any], run: CliRun, parsed: Parsed, steps: list[Step]) -> Outcome:
    called, answer, turns, error, cost = parsed
    if run.timed_out:  # keep the tool calls it made, and nothing it may have half said
        answer, turns, error, cost = "", 0, "", 0.0
    return Outcome(
        q["id"],
        q["lang"],
        called,
        answer,
        turns,
        run.seconds,
        error or run.error,
        cost,
        steps,
        run.started_ns,
    )


def run_one(q: dict[str, Any], mcp_config: Path, model: str | None) -> Outcome:
    """Run one question through headless Claude Code with only hakuba-mcp mounted."""
    system = (
        f"Today is {date.today().isoformat()} (JST). You plan ski days in Hakuba Valley with the "
        "hakuba tools only. Answer in the user's language, briefly, with times and units."
    )
    cmd = [
        "claude",
        "-p",
        q["question"],
        "--mcp-config",
        str(mcp_config),
        "--strict-mcp-config",  # only our server, not the owner's other MCP servers
        "--tools",
        "",  # no built-in tools: the agent can only use hakuba
        "--allowedTools",
        f"{PREFIX}*",
        "--setting-sources",
        "",  # no user/project hooks or plugins in the measured run
        "--no-session-persistence",
        "--append-system-prompt",
        system,
        "--output-format",
        "stream-json",
        "--verbose",
    ]
    if model:
        cmd += ["--model", model]
    with tempfile.TemporaryDirectory() as cwd:
        run = _run_cli(cmd, cwd)
    lines = run.out.splitlines()
    return _outcome(q, run, parse_stream(lines), parse_steps(lines))


def _strip_tool_prefix(name: str) -> str:
    for prefix in (PREFIX, "hakuba__", "hakuba:"):
        if name.startswith(prefix):
            return name.removeprefix(prefix)
    return name


def parse_gemini_stream(lines: list[str]) -> tuple[list[str], str, int, str, float]:
    """Parse Gemini CLI `--output-format stream-json` lines into Outcome fields."""
    called: list[str] = []
    answer_parts: list[str] = []
    turns = 0
    error = ""
    for event in _events(lines):
        etype = event.get("type")
        if etype == "tool_use":
            raw_name = str(event.get("tool_name") or event.get("name") or "")
            if raw_name:
                called.append(_strip_tool_prefix(raw_name))
        elif etype == "message" and event.get("role") == "assistant":
            turns += 1
            content = event.get("content")
            if isinstance(content, str) and content:
                answer_parts.append(content)
        elif etype == "result":
            if isinstance(event.get("response"), str) and event["response"]:
                answer_parts = [str(event["response"])]
            status = str(event.get("status") or "success")
            if status != "success":
                error = str(event.get("error") or status)[:200]
        elif etype == "error":
            error = str(event.get("message") or event.get("error") or "gemini error")[:200]
    return called, "".join(answer_parts).strip(), turns, error, 0.0


def parse_gemini_steps(lines: list[str]) -> list[Step]:
    """Extract timed tool steps from Gemini CLI `stream-json` events."""
    steps: dict[str, Step] = {}
    ordered: list[Step] = []
    for event in _events(lines):
        etype = event.get("type")
        ts_raw = event.get("timestamp")
        at = _ns(ts_raw) if isinstance(ts_raw, str) else time.time_ns()
        if etype == "tool_use":
            tool_id = str(event.get("tool_id") or event.get("id") or f"call-{len(ordered)}")
            name = _strip_tool_prefix(str(event.get("tool_name") or event.get("name") or ""))
            raw_in: Any = event.get("parameters") or event.get("input") or {}
            parsed_in: dict[str, Any] = (
                cast(dict[str, Any], raw_in) if isinstance(raw_in, dict) else {}
            )
            step = Step(name, parsed_in, "", False, at, at)
            steps[tool_id] = step
            ordered.append(step)
        elif etype == "tool_result":
            tool_id = str(event.get("tool_id") or event.get("id") or "")
            step = steps.get(tool_id)
            if step is None and ordered:
                step = ordered[-1]
            if step is not None:
                step.answered = True
                raw_out = event.get("output") or event.get("result") or ""
                step.output = (
                    raw_out if isinstance(raw_out, str) else json.dumps(raw_out, ensure_ascii=False)
                )
                step.is_error = str(event.get("status") or "").lower() == "error" or bool(
                    event.get("is_error")
                )
                step.end_ns = at
    return ordered


def _prompt(q: dict[str, Any]) -> str:
    """For the CLIs with no system-prompt flag: the rules and the question in one message."""
    return (
        f"Today is {date.today().isoformat()} (JST). You plan ski days in Hakuba Valley using "
        "ONLY the hakuba MCP tools. Never invent bus times or snow numbers not returned by a "
        "tool; if data is missing, say so clearly. Answer in the user's language, briefly.\n\n"
        f"Question: {q['question']}"
    )


def run_one_gemini(q: dict[str, Any], mcp_config: Path, model: str | None) -> Outcome:
    """Run one question through Gemini CLI headless mode with only hakuba-mcp mounted."""
    cmd = ["gemini", "-p", _prompt(q), "--output-format", "stream-json"]
    if model:
        cmd += ["-m", model]
    with tempfile.TemporaryDirectory() as cwd:
        # Isolate Gemini CLI settings so only hakuba-mcp is loaded
        settings = Path(cwd) / ".gemini" / "settings.json"
        settings.parent.mkdir()
        settings.write_text(mcp_config.read_text(encoding="utf-8"))
        run = _run_cli(cmd, cwd)
    lines = run.out.splitlines()
    return _outcome(q, run, parse_gemini_stream(lines), parse_gemini_steps(lines))


def load_mcp_trace_steps(trace_path: Path) -> list[Step]:
    """Read tool calls recorded by hakuba-mcp when HAKUBA_MCP_EVAL_TRACE is set."""
    if not trace_path.exists():
        return []
    steps: list[Step] = []
    for raw in _events(trace_path.read_text(encoding="utf-8").splitlines()):
        raw_in: Any = raw.get("input") or {}
        parsed_in: dict[str, Any] = cast(dict[str, Any], raw_in) if isinstance(raw_in, dict) else {}
        steps.append(
            Step(
                _strip_tool_prefix(str(raw.get("tool") or "")),
                parsed_in,
                str(raw.get("output") or ""),
                bool(raw.get("is_error", False)),
                int(raw.get("start_ns", 0)),
                int(raw.get("end_ns", 0)),
                True,
            )
        )
    return steps


def run_one_agy(q: dict[str, Any], mcp_config: Path, model: str | None) -> Outcome:
    """Run one question through Antigravity CLI (`agy -p`). It prints only the answer, so
    hakuba-mcp records the tool calls itself (HAKUBA_MCP_EVAL_TRACE)."""
    cmd = [
        "agy",
        "-p",
        _prompt(q),
        "--dangerously-skip-permissions",
        "--print-timeout",
        f"{TIMEOUT_S}s",
    ]
    if model:
        cmd += ["--model", model]
    with tempfile.TemporaryDirectory() as cwd:
        trace_path = Path(cwd) / "mcp_trace.jsonl"
        config: dict[str, Any] = json.loads(mcp_config.read_text(encoding="utf-8"))
        config["mcpServers"]["hakuba"]["env"]["HAKUBA_MCP_EVAL_TRACE"] = str(trace_path)
        (Path(cwd) / ".mcp.json").write_text(json.dumps(config), encoding="utf-8")
        run = _run_cli(cmd, cwd, TIMEOUT_S + 15)
        steps = load_mcp_trace_steps(trace_path)
    answer = "" if run.timed_out else run.out.strip()
    turns = max(1, len(steps)) if answer else len(steps)
    return Outcome(
        q["id"],
        q["lang"],
        [s.tool for s in steps],
        answer,
        turns,
        run.seconds,
        run.error,
        steps=steps,
        started_ns=run.started_ns,
    )


def grade_outcomes(
    grades: list[Grade],
    *,
    human_labels: list[bool] | None = None,
) -> tuple[dict[str, float], list[AblationRow]]:
    """Pass rates per layer and the L2 vs L2 + L3 ablation rows."""
    n = len(grades)
    l2 = [g.l2.passed for g in grades]
    l3 = [g.l3.passed for g in grades if g.l3 is not None]
    judged = n > 0 and len(l3) == n
    rows = run_ablation_summary(l2, l3 if judged else None, human_labels)
    metrics: dict[str, float] = {"l2_pass_rate": sum(l2) / n if n else 0.0}
    if judged:
        metrics["l3_pass_rate"] = sum(l3) / n
    return metrics, rows


def save_trajectories(path: Path, outcomes: list[Outcome]) -> None:
    """Persist outcomes to JSONL so L2/L3 grading can be re-run offline with zero LLM calls."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for o in outcomes:
            record = asdict(o)
            record["steps"] = record.pop("steps")  # last: a line starts with what a person reads
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")


def load_trajectories(path: Path) -> list[Outcome]:
    """Load previously saved JSONL trajectories for offline --grade-only evaluation."""
    outcomes: list[Outcome] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        raw: dict[str, Any] = json.loads(line)
        steps = [
            Step(
                str(s["tool"]),
                cast(dict[str, Any], s.get("input") or {}),
                str(s.get("output") or ""),
                bool(s.get("is_error", False)),
                int(s.get("start_ns", 0)),
                int(s.get("end_ns", 0)),
                bool(s.get("answered", True)),
            )
            for s in cast(list[dict[str, Any]], raw.get("steps") or [])
        ]
        outcomes.append(
            Outcome(
                str(raw["id"]),
                str(raw.get("lang", "en")),
                [str(c) for c in cast(list[Any], raw.get("called") or [])],
                str(raw.get("answer", "")),
                int(raw.get("turns", 0)),
                float(raw.get("seconds", 0.0)),
                str(raw.get("error", "")),
                float(raw.get("cost_usd", 0.0)),
                steps,
                int(raw.get("started_ns", 0)),
                raw.get("route"),
            )
        )
    return outcomes


def summarize(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    grades: list[Grade] | None = None,
) -> dict[str, Any]:
    """The run's numbers, for the report's first line and for MLflow's metrics."""
    hit = required = relevant = calls = 0
    grades = grades if grades is not None else grade_all(questions, outcomes)
    passes = [g.passed for g in grades]
    for q, o in zip(questions, outcomes, strict=True):
        s = score(q, o.called, o.steps)
        hit, required = hit + s["hit"], required + s["required"]
        relevant, calls = relevant + s["relevant"], calls + s["calls"]
    n, passed = len(outcomes), sum(passes)
    low, high = wilson(passed, n)
    # averaged over the runs that reported a cost: counting the others as $0 would make a
    # question look cheaper, and the timed-out ones are the longest runs
    costs = [o.cost_usd for o in outcomes if o.cost_usd]
    return {
        "passed": passed,
        "n": n,
        "pass_rate": passed / n if n else 0.0,
        # sample sd / sqrt(n), the search eval's formula. It is 0 when all pass or all fail,
        # so with 8 questions the interval beside it is the number to read.
        "pass_se": statistics.stdev(passes) / math.sqrt(n) if n > 1 else 0.0,
        "pass_ci_low": low,
        "pass_ci_high": high,
        # every call counts, repeats included (score): a repeated call is a wasted one
        "tool_precision": relevant / calls if calls else 0.0,
        "relevant": relevant,
        "calls": calls,
        "tool_recall": hit / required if required else 0.0,
        "hit": hit,
        "required": required,
        "cost_usd": sum(costs),
        "cost_per_question": sum(costs) / len(costs) if costs else 0.0,
        "cost_reported": len(costs),
        "median_seconds": statistics.median(o.seconds for o in outcomes) if n else 0.0,
        # failed tool calls the agent had to recover from: each costs a turn and tokens
        "tool_errors": sum(step.is_error for o in outcomes for step in o.steps),
    }


def _l3_cell(l3: L3Result | None) -> str:
    if l3 is None:
        return "-"
    if l3.verdict is None:
        return f"FAIL ({l3.error[:60]})"
    failed = [c.id for c in l3.verdict.checks if not c.passed]
    return "ok" if l3.passed else f"FAIL ({', '.join(failed) or 'overall'})"


def report(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    grades: list[Grade] | None = None,
) -> str:
    rows = [
        "| id | lang | pass | tools called | extra | L2 | L3 | expected | turns | s | $ |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    details: list[str] = []
    grades = grades if grades is not None else grade_all(questions, outcomes)
    for q, o, g in zip(questions, outcomes, grades, strict=True):
        s = score(q, o.called, o.steps)
        extra = s["extra"] + [f"repeat {t}" for t in s["repeats"]]
        l2 = "ok" if g.l2.passed else f"FAIL ({'; '.join(g.l2.reasons)})"
        rows.append(
            f"| {o.id} | {o.lang} | {'PASS' if g.passed else 'FAIL'} | "
            f"{', '.join(o.called) or '-'} | {', '.join(extra) or '-'} | {l2} | "
            f"{_l3_cell(g.l3)} | {q['check']} | {o.turns} | {o.seconds:.0f} | "
            f"{f'{o.cost_usd:.3f}' if o.cost_usd else '-'} |"
        )
        excerpt = " ".join(o.answer.split())[:300]
        details.append(f"- **{o.id}**{f' (error: {o.error})' if o.error else ''}: {excerpt}")
    m = summarize(questions, outcomes, grades)
    summary = (
        f"**{m['passed']}/{m['n']} passed** ({m['pass_rate']:.2f} ± {m['pass_se']:.2f} SE, "
        f"95% interval {m['pass_ci_low']:.2f}–{m['pass_ci_high']:.2f})"
        f" · tool-call precision {m['tool_precision']:.2f} ({m['relevant']}/{m['calls']} calls) · "
        f"recall {m['tool_recall']:.2f} ({m['hit']}/{m['required']}) · "
        f"cost ${m['cost_usd']:.2f} (${m['cost_per_question']:.3f} per question, "
        f"{m['cost_reported']} of {m['n']} reported) · "
        f"median {m['median_seconds']:.0f} s · tool errors {m['tool_errors']}"
    )
    judged = bool(grades) and all(g.l3 is not None for g in grades)
    buckets = tally(
        [bucket(g.passed, g.l2, o.answer) for g, o in zip(grades, outcomes, strict=True)]
    )
    broken = Counter(
        f.name for g in grades for f in g.l2.findings if f.status == "violated"
    ).most_common()
    slices = [
        f"{buckets}{'' if judged else ' · outcome not judged: accurate = broke no invariant'}",
        f"Invariants broken: {', '.join(f'{k} {v}' for k, v in broken) or 'none'}",
        f"Passed by language: {by_slice(questions, grades, 'lang')}",
        f"Passed by capability: {by_slice(questions, grades, 'capability')}",
    ]
    return require_buckets(
        "\n".join([summary, "", *rows, "", *slices, "", "Answer excerpts:", "", *details, ""])
    )


def by_slice(questions: list[dict[str, Any]], grades: list[Grade], key: str) -> str:
    """Passes per value of a question field, such as `lang`: the sets keep a language mix, so a
    total can hide a language the agent does badly in."""
    groups: dict[str, list[bool]] = {}
    for q, g in zip(questions, grades, strict=True):
        groups.setdefault(str(q.get(key) or "-"), []).append(g.passed)
    return " · ".join(f"{k} {sum(v)}/{len(v)}" for k, v in sorted(groups.items())) or "-"


def api_label(api_url: str) -> str:
    """The API as the report names it. The deployed URL stays out: the report is committed and
    the repo is public."""
    host = urlsplit(api_url).hostname or ""
    return api_url if host in ("127.0.0.1", "localhost") else "deployed API (HAKUBA_API_URL)"


def redact(text: str, api_url: str) -> str:
    """The report with every mention of the API's URL replaced by its label: an agent can quote
    it, e.g. from a 'Hakuba API not reachable at <url>' tool error."""
    base = api_url.rstrip("/")
    return text.replace(base, api_label(base)) if base else text


def open_if_sealed(questions: Path, candidate: str | None) -> None:
    """A sealed set is asked once, for a named candidate, and is dev material from then on. The
    rules and the record are ml/registry/blind_sets.json's (its module needs only the stdlib)."""
    sys.path.append(str(HERE.parents[2] / "ml" / "search" / "src"))
    from hakuba_search import blindsets

    for s in blindsets.load().values():
        if s["path"] and (blindsets.ROOT / s["path"]).resolve() == questions.resolve():
            if candidate:
                blindsets.open_set(s["id"], candidate, date.today().isoformat())
            else:
                blindsets.refuse_sealed(questions)


def parse_args() -> tuple[argparse.ArgumentParser, argparse.Namespace]:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="also write the markdown report here")
    parser.add_argument("--expected-cases", type=int, help="require full coverage before grading")
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument(
        "--questions",
        type=Path,
        default=HERE / "trip_questions.json",
        help="question file (default: the dev set; trip_questions_heldout.json only to report)",
    )
    parser.add_argument(
        "--runner",
        choices=("claude", "gemini", "agy"),
        default="agy",
        help="headless CLI runner (default: agy)",
    )
    parser.add_argument("--model", help="CLI model override (default: the CLI's default)")
    parser.add_argument(
        "--open-blind",
        metavar="VERSION",
        help="open a sealed question set for this candidate; it is recorded and can't be undone",
    )
    parser.add_argument("--only", help="comma-separated question ids")
    parser.add_argument(
        "--mlflow",
        action="store_true",
        help="allow a configured remote tracking store to receive full eval traces",
    )
    parser.add_argument(
        "--ablation",
        action="store_true",
        help="append the L2 vs L2 + L3 comparison table",
    )
    parser.add_argument(
        "--ablate",
        choices=("near", "snow"),
        help="control run: take search_place's `near` or the snow tools away, ask only the "
        "questions that need them, and pass only the answers that say what they can't tell",
    )
    parser.add_argument(
        "--judge",
        action="store_true",
        help="run the independent L3 LLM-as-a-Judge on every answer (counts toward pass)",
    )
    parser.add_argument(
        "--mlflow-scorers",
        action="store_true",
        help="MLflow grading is automatic. With --judge, allow the default judge model.",
    )
    parser.add_argument(
        "--mlflow-judge-model",
        help="judge model for the MLflow judges as provider:/model, e.g. openai:/gpt-4.1-mini "
        "(default: MLflow's default); it reads that provider's API key from the environment",
    )
    parser.add_argument(
        "--compare-out", type=Path, help="with --mlflow-scorers, also write the comparison here"
    )
    parser.add_argument(
        "--mlflow-judges",
        help="comma-separated MLflow judges to run: correctness, useful, grounded (opt-in); "
        "default correctness,useful",
    )
    parser.add_argument(
        "--mlflow-reuse-run",
        help="with --mlflow-judges, take the other judges' verdicts from this MLflow run id",
    )
    parser.add_argument(
        "--human-labels",
        type=Path,
        help="JSON mapping question_id -> bool for L3 calibration and ablation metrics",
    )
    parser.add_argument(
        "--baseline",
        type=Path,
        help="compare metrics against baselines/main.json and exit 1 on regression",
    )
    parser.add_argument(
        "--progress-log",
        type=Path,
        help="append a compact handoff summary line to eval_progress.txt",
    )
    parser.add_argument(
        "--save-trajectories",
        type=Path,
        help="save outcomes as JSONL for offline re-grading",
    )
    parser.add_argument(
        "--grade-only",
        type=Path,
        help="skip LLM execution and grade saved JSONL trajectories offline",
    )
    args = parser.parse_args()
    if not importlib.util.find_spec("mlflow") or not importlib.util.find_spec("mlflow.genai"):
        # fail now, not after the eval has spent its quota
        parser.error("--mlflow needs MLflow: uvx --from 'uv==0.9.30' uv sync --group eval")
    if (args.mlflow_judges or args.mlflow_reuse_run) and not args.mlflow_scorers:
        parser.error("--mlflow-judges and --mlflow-reuse-run need --mlflow-scorers")
    if args.judge and not (args.mlflow_scorers or args.mlflow_judge_model):
        parser.error("--judge calls a model API. Set --mlflow-judge-model or use --mlflow-scorers.")
    if args.mlflow_judges is not None:
        from mlflow_scorers import judge_names  # needs the eval group, checked above

        try:
            args.mlflow_judges = judge_names(args.mlflow_judges)
        except ValueError as e:
            parser.error(str(e))

    args.tracking_uri = os.environ.get(
        "MLFLOW_TRACKING_URI", f"sqlite:///{HERE.parent / 'mlflow.db'}"
    )
    if not args.tracking_uri.startswith("sqlite:///") and not args.mlflow:
        parser.error("Non-local tracking requires --mlflow to share full evaluation traces.")
    return parser, args


def run_questions(
    questions: list[dict[str, Any]],
    api_url: str,
    runner: str,
    model: str | None,
    workers: int,
    ablate: str | None = None,
) -> list[Outcome]:
    """Ask every question of a live agent, `workers` at a time."""
    env = {"HAKUBA_API_URL": api_url}
    server: dict[str, Any] = {"command": str(SERVER), "env": env}
    if ablate:
        server = {
            "command": str(SERVER.parent / "python"),
            "args": [str(HERE / "ablated_server.py")],
            "env": env | {"ABLATE": ablate},
        }
    config = {"mcpServers": {"hakuba": server}}
    runners = {"claude": run_one, "gemini": run_one_gemini, "agy": run_one_agy}
    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(workers) as pool:
        mcp_config = Path(folder) / "mcp.json"
        mcp_config.write_text(json.dumps(config))
        run = partial(runners[runner], mcp_config=mcp_config, model=model)
        return list(pool.map(run, questions))


def main() -> None:
    parser, args = parse_args()
    api_url = os.environ.get("HAKUBA_API_URL", "http://127.0.0.1:8010")
    open_if_sealed(args.questions, args.open_blind)
    from hakuba_search import blindsets

    blindsets.protect()

    # 1. Questions, and what an agent did with each: a live run, or one saved earlier.
    questions = load_questions(args.questions)
    if args.only:
        questions = [q for q in questions if q["id"] in args.only.split(",")]
    if args.ablate:
        questions = [a for q in questions if (a := ablated_question(q, args.ablate))]
    by_id: dict[str, Outcome] = {}
    if args.grade_only:
        by_id = {o.id: o for o in load_trajectories(args.grade_only)}
        questions = [q for q in questions if q["id"] in by_id]
    if args.expected_cases is not None and len({q["id"] for q in questions}) != args.expected_cases:
        parser.error(f"expected {args.expected_cases} distinct questions, got {len(questions)}")
    if args.grade_only:
        outcomes = [by_id[q["id"]] for q in questions]
    else:
        outcomes = run_questions(
            questions, api_url, args.runner, args.model, args.workers, args.ablate
        )

    # 2. Protect every sink, including saved fixtures and trace inputs, before grading.
    payload = json.dumps([questions, [asdict(o) for o in outcomes]], ensure_ascii=False)
    if detect_secret_leaks(payload):
        parser.error("Credential-like data in evaluation. No traces or report written.")
    clean = redact(payload, api_url)
    if clean != payload:
        questions, records = json.loads(clean)
        outcomes = [Outcome(**r | {"steps": [Step(**s) for s in r["steps"]]}) for r in records]
    if args.save_trajectories and not args.grade_only:
        save_trajectories(args.save_trajectories, outcomes)
    if not questions:
        parser.error("no matching questions")

    # 3. Log one MLflow trace per question and grade those traces.
    import mlflow_scorers  # needs the eval group

    params = {
        "runner": args.runner,
        "model": args.model or "default",
        "api": api_label(api_url),
        "ablate": args.ablate or "-",
        "questions": ",".join(q["id"] for q in questions),
        "git_sha": subprocess.run(  # -dirty: uncommitted changes
            ["git", "describe", "--always", "--dirty"], capture_output=True, text=True
        ).stdout.strip(),
    }
    with mlflow_scorers.mlflow_run(questions, outcomes, params, args.tracking_uri, HERE.parent) as (
        run_id,
        trace_ids,
    ):
        verdicts = mlflow_scorers.grade_and_compare(
            questions,
            outcomes,
            grade_all(questions, outcomes),
            trace_ids,
            judge=args.judge,
            judge_model=args.mlflow_judge_model,
            out=args.compare_out,
            only=args.mlflow_judges,
            reuse_run=args.mlflow_reuse_run,
            api_url=api_url,
        )
        grades = [v.as_grade() for v in verdicts]

        # 4. The report, and the gate against the baseline.
        labels: dict[str, bool] = (
            json.loads(args.human_labels.read_text()) if args.human_labels else {}
        )
        layers, ablation = grade_outcomes(
            grades, human_labels=[labels.get(q["id"], True) for q in questions] if labels else None
        )
        metrics = {"pass_rate": float(summarize(questions, outcomes, grades)["pass_rate"])} | layers
        sections = [report(questions, outcomes, grades)]
        if args.ablation:
            sections.append(
                "## Ablation Study (L2 / L2 + L3)\n\n" + format_ablation_markdown(ablation)
            )
        gate_ok, gate_summary = True, "no baseline"
        if args.baseline:
            gate_ok, gate_summary = compare_baseline(metrics, args.baseline)
            sections.append(f"## Baseline Gate\n\n{gate_summary}")
        header = (
            f"# Agent eval: last run\n\n{date.today().isoformat()} · runner: {args.runner} · "
            f"model: {args.model or 'CLI default'} · API: {api_label(api_url)} · "
            f"{len(questions)} questions ({args.questions.name})\n\n"
        )
        text = redact(header + "\n\n".join(sections) + "\n", api_url)
        print(text)
        if args.out:
            args.out.write_text(text)
        mlflow_scorers.log_grades(questions, outcomes, grades, text, trace_ids)

    print(f"MLflow run {run_id}")
    if args.progress_log:
        append_progress_log(
            args.progress_log,
            runner=args.runner,
            model=args.model or f"{args.runner}-default",
            metrics=metrics,
            gate_summary=gate_summary,
        )
    if not gate_ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
