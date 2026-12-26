"""Grade the agent eval with MLflow GenAI evaluation (`mlflow.genai.evaluate`) instead of the
hand-rolled loop in run_eval.grade_all.

- L2 is two code scorers (`@scorer`) on the MLflow trace (one TOOL span per call): the same
  deterministic check as graders.grade_l2, with its reasons as rationale, and the domain rule
  `timetable_times_grounded` (a bus time in an answer's table must come from a tool). A question
  passes L2 only if both pass.
- L3 is MLflow's built-in LLM judges: ExpectationsGuidelines with the question's `check` as its
  per-question guideline (old rubric R1_CORRECT) and a Guidelines judge for usefulness (old
  R3_USEFUL). The judge model is a setting
  (`provider:/model`, e.g. `openai:/gpt-4.1-mini` or `anthropic:/claude-...`).
- The per-layer pass rates and the L2 vs L2 + L3 ablation are logged as MLflow metrics.

These scorers are the grader: with `--mlflow-scorers` their pass rate is the report's and the CI
gate's (run_eval), and the old CLI judge doesn't run. `compare_graders` still lines up the old
L2 per question.

MLflow is in the `eval` dependency group only (the deployed server doesn't install it), so every
use of it is in this file. `basic` because without MLflow installed every MLflow type is unknown
to strict mode.
"""

# pyright: basic

import json
import re
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import mlflow  # pyright: ignore[reportMissingImports]
import mlflow.genai  # pyright: ignore[reportMissingImports]
from graders import (
    DEFAULT_MIN_TOOL_PRECISION,
    JudgeVerdict,
    L2Result,
    L3Result,
    calibrate_judge,
    run_ablation_summary,
)
from mlflow.entities import AssessmentSource, Feedback, SpanType, Trace  # pyright: ignore[reportMissingImports]
from mlflow.genai.judges import meets_guidelines  # pyright: ignore[reportMissingImports]
from mlflow.genai.scorers import (  # pyright: ignore[reportMissingImports]
    ExpectationsGuidelines,
    Guidelines,
    Scorer,
    scorer,
)
from run_eval import Grade, Outcome, Step, grade_trajectory, redact, score, summarize

L2_NAME = "l2_trajectory"
TIMES_NAME = "timetable_times_grounded"
CORRECTNESS_NAME = "correctness"
USEFUL_NAME = "useful"
GROUNDED_NAME = "grounded"
# The grounded judge is opt-in: without human labels it could not be checked, and on dev it
# mostly failed answers for context it lacked (today's date, tool output past the cut below).
DEFAULT_JUDGES = [CORRECTNESS_NAME, USEFUL_NAME]
TOOL_OUTPUT_CHARS = 4000  # per call: keeps one judge prompt small on long timetables

# The old judge's R3_USEFUL, as a Guidelines judge sees it: it reads the question and the answer.
USEFUL_GUIDELINES = [
    "The response is in the same language as the request (English, Chinese or Japanese).",
    "A skier can act on the response: it gives the concrete times, stops, resorts or figures "
    "the request asks for, or says clearly that the data is missing.",
    "Bus times in the response are presented as timetable times or estimates, never as live "
    "bus positions or real-time arrivals.",
]


# The old judge's R2_GROUNDED. MLflow's own groundedness judge needs RETRIEVER spans, so this is
# a Guidelines judge that also sees the tool results read off the trace.
GROUNDED_GUIDELINES = [
    "Every time, price, distance, duration, count or other figure in the response appears in "
    "the tool_results or is computed directly from them; a rounded figure (13.6 min as about "
    "14 min) or a sum or difference of tool figures counts as computed.",
    "The response states no bus times, stops, routes, prices, distances, durations or resort "
    "figures that the tool_results do not contain. Saying that the data is missing, that a "
    "figure is an estimate, general travel advice, and telling the skier to check with an "
    "official source are fine and are not facts that need tool support.",
]


@contextmanager
def mlflow_run(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    params: dict[str, str],
    tracking_uri: str,
    artifacts: Path,
) -> Iterator[tuple[str, dict[str, str]]]:
    """An open MLflow run holding the params and one trace per question; yields the run id and
    question id -> trace id. Grade inside it (`evaluate`), then call `log_grades`."""
    mlflow.set_tracking_uri(tracking_uri)
    name = "mcp-agent-eval"
    if mlflow.get_experiment_by_name(name) is None:
        mlflow.create_experiment(name, artifact_location=(artifacts / "mlruns").as_uri())
    mlflow.set_experiment(name)
    with mlflow.start_run(run_name=params.get("model")) as run:
        mlflow.log_params(params)
        yield run.info.run_id, log_traces(questions, outcomes)


def log_grades(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    grades: list[Grade],
    report_text: str,
    trace_ids: dict[str, str],
) -> None:
    """Log the summary metrics, the report and a per-question table to the open run, and each
    pass/fail as an assessment on its trace, so failures can be read in the MLflow UI."""
    metrics = summarize(questions, outcomes, grades)
    mlflow.log_metrics({k: float(v) for k, v in metrics.items()})
    mlflow.log_text(report_text, "report.md")
    mlflow.log_table(
        {
            "id": [o.id for o in outcomes],
            "passed": [g.passed for g in grades],
            "called": [", ".join(o.called) for o in outcomes],
            "missing": [
                ", ".join(score(q, o.called)["missing"])
                for q, o in zip(questions, outcomes, strict=True)
            ],
            "answer": [o.answer for o in outcomes],
        },
        "questions.json",
    )
    source = AssessmentSource(source_type="CODE", source_id="mlflow_scorers")
    for q, o, g in zip(questions, outcomes, grades, strict=True):
        l3 = "-" if g.l3 is None else ("ok" if g.l3.passed else g.l3.error or "FAIL")
        mlflow.log_feedback(
            trace_id=trace_ids[o.id],
            name="passed",
            value=g.passed,
            source=source,
            rationale=f"L2: {'; '.join(g.l2.reasons) or 'ok'}; L3: {l3}; expected: {q['check']}",
        )


def log_traces(questions: list[dict[str, Any]], outcomes: list[Outcome]) -> dict[str, str]:
    """Log one trace per question and return question id -> trace id."""
    ids = {o.id: log_trace(q, o) for q, o in zip(questions, outcomes, strict=True)}
    mlflow.flush_trace_async_logging()
    return ids


def log_trace(q: dict[str, Any], o: Outcome) -> str:
    """One question as an MLflow trace: an AGENT root span for the question with a TOOL child span
    per call, in call order. Returns the trace id.

    The spans carry what the L2 scorer (l2_trajectory) needs to grade the
    trajectory from the trace alone: each tool span's `step` index, `is_error` and `answered`, and
    on the root the `called` list, which run_eval.score lines up with the steps to find repeats."""
    start = o.started_ns or (o.steps[0].start_ns if o.steps else time.time_ns())
    root = mlflow.start_span_no_context(
        o.id,
        span_type=SpanType.AGENT,
        inputs={"question": q["question"]},
        attributes={"lang": o.lang, "turns": str(o.turns), "called": json.dumps(o.called)},
        tags={"question_id": o.id},
        start_time_ns=start,
    )
    for i, step in enumerate(o.steps):
        span = mlflow.start_span_no_context(
            step.tool,
            span_type=SpanType.TOOL,
            parent_span=root,
            inputs=step.input,
            attributes={
                "step": str(i),
                "is_error": str(step.is_error),
                "answered": str(step.answered),
            },
            start_time_ns=step.start_ns,
        )
        span.end(
            outputs=step.output,
            status="ERROR" if step.is_error or not step.answered else "OK",
            end_time_ns=step.end_ns,
        )
    root.end(
        outputs={"answer": o.answer, "error": o.error},
        status="ERROR" if o.error else "OK",
        end_time_ns=max([start + int(o.seconds * 1e9), *(x.end_ns for x in o.steps)]),
    )
    return root.trace_id


def expectations_for(q: dict[str, Any]) -> dict[str, Any]:
    """What a question expects, as MLflow expectations: ExpectationsGuidelines reads `guidelines`
    and gets the whole `check`, its "Wrong:" grading notes included, as the old judge does; the
    L2 scorer reads the tool lists."""
    return {
        "guidelines": [f"The response meets this check from the question's author: {q['check']}"],
        "required_tools": list(q["required"]),
        "optional_tools": list(q["optional"]),
        "any_of_tools": [list(g) for g in q.get("any_of", [])],
    }


def replay_trace(trace: Trace) -> tuple[list[str], list[Step], str, str]:
    """The trajectory as log_trace recorded it: (called, steps, answer, error)."""
    root = next(s for s in trace.data.spans if s.parent_id is None)
    tool_spans = sorted(
        trace.search_spans(span_type=SpanType.TOOL),  # pyright: ignore[reportArgumentType]
        key=lambda s: (int(s.get_attribute("step") or 0), s.start_time_ns),
    )
    steps: list[Step] = []
    for s in tool_spans:
        failed = s.status.status_code == "ERROR"
        is_error = s.get_attribute("is_error")
        answered = s.get_attribute("answered")
        output = s.outputs
        steps.append(
            Step(
                s.name,
                s.inputs or {},
                output if isinstance(output, str) else json.dumps(output, ensure_ascii=False),
                failed if is_error is None else is_error == "True",
                s.start_time_ns,
                s.end_time_ns or s.start_time_ns,
                answered != "False",
            )
        )
    called_attr = root.get_attribute("called")
    called = json.loads(called_attr) if called_attr else [s.tool for s in steps]
    out = root.outputs or {}
    return called, steps, str(out.get("answer") or ""), str(out.get("error") or "")


def make_l2_scorer(min_tool_precision: float = DEFAULT_MIN_TOOL_PRECISION) -> Scorer:
    """L2 as an MLflow code scorer: graders.grade_l2 on the trajectory read from the trace."""

    @scorer(name=L2_NAME)
    def l2_trajectory(*, trace: Trace, expectations: dict[str, Any]) -> Feedback:
        called, steps, answer, error = replay_trace(trace)
        q = {
            "required": expectations.get("required_tools", []),
            "optional": expectations.get("optional_tools", []),
            "any_of": expectations.get("any_of_tools", []),
        }
        r = grade_trajectory(q, called, steps, answer, error, min_tool_precision)
        return Feedback(
            value=r.passed,
            rationale="; ".join(r.reasons) or "ok",
            metadata={
                "tool_precision": "-" if r.tool_precision is None else f"{r.tool_precision:.2f}",
                "steps": str(r.step_count),
            },
        )

    return l2_trajectory


_TIME = re.compile(r"(?<![\d~≈])([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)")


def _times(text: str) -> set[str]:
    return {f"{int(h):02d}:{m}" for h, m in _TIME.findall(text)}


def make_times_scorer() -> Scorer:
    """A domain rule as a code scorer: a bus time the answer lays out in a table must be a
    time the tools returned (or the skier gave). Tables are where the agent lists timetable
    rows; times marked ~ or ≈ are its own arithmetic (walk + bus) and are skipped. On the 200
    saved dev and test answers of 2026-12-18 it fails none, so a fail is worth reading."""

    @scorer(name=TIMES_NAME)
    def timetable_times_grounded(*, inputs: dict[str, Any], outputs: str, trace: Trace) -> Feedback:
        _, steps, _, _ = replay_trace(trace)
        known = _times(str(inputs.get("question", "")))
        for st in steps:
            if st.answered and not st.is_error:
                known |= _times(st.output)
        rows = "\n".join(line for line in outputs.splitlines() if line.lstrip().startswith("|"))
        unknown = sorted(_times(rows) - known)
        return Feedback(
            value=not unknown,
            rationale="ok"
            if not unknown
            else "table times not in tool output: " + ", ".join(unknown),
        )

    return timetable_times_grounded


def make_grounded_judge(model: str | None = None) -> Scorer:
    """Old R2_GROUNDED: MLflow's Guidelines judge, given the tool results as extra context."""

    @scorer(name=GROUNDED_NAME)
    def grounded(*, inputs: dict[str, Any], outputs: str, trace: Trace) -> Feedback:
        _, steps, _, _ = replay_trace(trace)
        tool_results = "\n\n".join(f"[{s.tool}] {s.output[:TOOL_OUTPUT_CHARS]}" for s in steps)
        return meets_guidelines(
            guidelines=GROUNDED_GUIDELINES,
            context={
                "request": str(inputs.get("question", "")),
                "response": outputs,
                "tool_results": tool_results or "(no tool was called)",
            },
            name=GROUNDED_NAME,
            model=model,
        )

    return grounded


ALL_JUDGES = [CORRECTNESS_NAME, USEFUL_NAME, GROUNDED_NAME]


def judge_names(text: str) -> list[str]:
    """`--mlflow-judges` as a list of known judge names; ValueError on an unknown one."""
    names = [n.strip() for n in text.split(",") if n.strip()]
    if not names:
        raise ValueError("no judge named")
    if unknown := set(names) - set(ALL_JUDGES):
        raise ValueError(f"unknown judge: {', '.join(sorted(unknown))}")
    return names


def make_judges(model: str | None = None, only: list[str] | None = None) -> list[Scorer]:
    """L3 as MLflow judges: the built-in ExpectationsGuidelines and Guidelines, and a judge for
    groundedness. `model` is `provider:/model`; None is MLflow's default. `only` picks judges
    by name (default DEFAULT_JUDGES), so a re-run pays only for the judges it needs."""
    only = DEFAULT_JUDGES if only is None else only
    kwargs: dict[str, Any] = {"model": model} if model else {}
    judges = [
        ExpectationsGuidelines(name=CORRECTNESS_NAME, **kwargs),
        Guidelines(name=USEFUL_NAME, guidelines=USEFUL_GUIDELINES, **kwargs),
        make_grounded_judge(model),
    ]
    if unknown := set(only) - {j.name for j in judges}:
        raise ValueError(f"unknown judge: {', '.join(sorted(unknown))}")
    return [j for j in judges if j.name in only]


def _latest_feedback(trace: Trace) -> dict[str, Any]:
    """A trace's newest feedback per scorer name."""
    feedback = [a for a in trace.info.assessments or [] if a.feedback is not None]
    return {a.name: a for a in sorted(feedback, key=lambda a: a.create_time_ms or 0)}


def reused_feedback(
    run_id: str, names: list[str], answers: dict[str, str] | None = None
) -> dict[str, dict[str, Any]]:
    """Question id -> the newest feedback per judge in `names` from an earlier run's traces, to
    reuse the verdicts of judges that did not change (same prompt, same model, same answers).
    With `answers` (question id -> current answer), a trace whose answer differs gives none."""
    out: dict[str, dict[str, Any]] = {}
    experiment = mlflow.get_run(run_id).info.experiment_id  # may differ from the active one
    for trace in mlflow.search_traces(
        run_id=run_id, locations=[experiment], return_type="list", max_results=10_000
    ):
        qid = trace.info.tags.get("question_id")
        if qid is None:
            continue
        if answers is not None and replay_trace(trace)[2] != answers.get(qid):
            out[qid] = {}  # graded a different answer: its verdict says nothing about this one
            continue
        out[qid] = {k: a for k, a in _latest_feedback(trace).items() if k in names}
    return out


def _passed(value: Any) -> bool:
    """A judge's value as pass/fail: `yes` (a CategoricalRating or the string) or True."""
    if isinstance(value, bool):
        return value
    return str(getattr(value, "value", value)).strip().lower() in ("yes", "true")


@dataclass(frozen=True)
class MlflowVerdict:
    """One question as the MLflow scorers graded it: L2 always, L3 only when judges ran."""

    id: str
    l2: bool
    l2_rationale: str
    judges: dict[str, bool | None] = field(default_factory=dict[str, bool | None])  # None: error
    rationales: dict[str, str] = field(default_factory=dict[str, str])
    errors: dict[str, str] = field(default_factory=dict[str, str])

    def as_grade(self) -> Grade:
        """Adapt the scorers' decisions for the existing report and calibration tables."""
        l2 = L2Result(self.l2, reasons=[] if self.l2 else [self.l2_rationale])
        if not self.judges:
            return Grade(l2)
        if None in self.judges.values():
            raise ValueError(f"Incomplete judge feedback for {self.id}. Check the MLflow trace.")
        verdict = JudgeVerdict.model_validate(
            {
                "overall_pass": self.l3,
                "checks": [
                    {"id": name, "pass": ok, "evidence": self.rationales.get(name) or name}
                    for name, ok in self.judges.items()
                ],
            }
        )
        return Grade(l2, L3Result(verdict.overall_pass, verdict))

    @property
    def l3(self) -> bool | None:
        """None when no judge ran, or when one errored and none of the others failed."""
        values = self.judges.values()
        if False in values:
            return False
        return None if not values or None in values else True

    @property
    def passed(self) -> bool | None:
        return self.l3 if self.l2 and self.judges else self.l2


def evaluate(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    trace_ids: dict[str, str],
    *,
    judges: list[Scorer] | None = None,
    reused: dict[str, dict[str, Any]] | None = None,
    reused_names: list[str] | None = None,
    min_tool_precision: float = DEFAULT_MIN_TOOL_PRECISION,
) -> list[MlflowVerdict]:
    """Score the logged traces with `mlflow.genai.evaluate` and log the layer metrics.

    Run it inside the MLflow run that holds the traces: evaluate reuses the active run, attaches
    every scorer's feedback to its trace, and logs `<scorer>/mean` itself; this adds
    `mlflow_l2_pass_rate`, `mlflow_l3_pass_rate`, `mlflow_pass_rate` and the ablation's
    `ablation_l3_catches` (questions L2 passed and the judges failed). `reused` (from
    reused_feedback) adds the verdicts of the `reused_names` judges not run this time; one
    missing there is no verdict, never a judge dropped from L3."""
    rows = [
        {
            "trace": mlflow.get_trace(trace_ids[o.id]),
            "inputs": {"question": q["question"]},
            "outputs": o.answer,
            "expectations": expectations_for(q),
        }
        for q, o in zip(questions, outcomes, strict=True)
    ]
    scorers = [make_l2_scorer(min_tool_precision), make_times_scorer(), *(judges or [])]
    result = mlflow.genai.evaluate(data=rows, scorers=scorers)
    by_trace = _feedback_by_trace(result.run_id, [r["trace"].info.trace_id for r in rows])
    reused = reused or {}
    names = [j.name for j in judges or []]
    names += [n for n in reused_names or [] if n not in names]
    verdicts = [
        _verdict(o.id, by_trace.get(trace_ids[o.id], {}) | reused.get(o.id, {}), names)
        for o in outcomes
    ]
    mlflow.log_metrics(layer_metrics(verdicts))
    return verdicts


def _feedback_by_trace(run_id: str, trace_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Each trace's newest feedback per scorer name, read back from the tracking store."""
    traces = {i: mlflow.get_trace(i, flush=True) for i in trace_ids if i}
    return {i: _latest_feedback(trace) for i, trace in traces.items() if trace is not None}


def _verdict(qid: str, feedback: dict[str, Any], names: list[str]) -> MlflowVerdict:
    def err(a: Any) -> str:
        e = getattr(a.feedback, "error", None)
        return "" if e is None else str(getattr(e, "error_message", e))[:200]

    l2 = feedback.get(L2_NAME)
    judged: dict[str, bool | None] = {}
    rationales: dict[str, str] = {}
    errors: dict[str, str] = {}
    for name in names:
        a = feedback.get(name)
        if a is None:
            judged[name], errors[name] = None, "no feedback"
            continue
        # an error (a quota, a timeout) says nothing about the answer, so it is no verdict
        judged[name] = None if err(a) else _passed(a.feedback.value)
        rationales[name] = a.rationale or ""
        if err(a):
            errors[name] = err(a)
    times = feedback.get(TIMES_NAME)
    trajectory_ok = l2 is not None and err(l2) == "" and _passed(l2.feedback.value)
    times_ok = times is not None and err(times) == "" and _passed(times.feedback.value)
    rationale = "no feedback" if l2 is None else (l2.rationale or err(l2))
    if not times_ok:
        why = "no feedback" if times is None else (times.rationale or err(times))
        rationale = f"{rationale}; {TIMES_NAME}: {why}"
    return MlflowVerdict(
        id=qid,
        l2=trajectory_ok and times_ok,
        l2_rationale=rationale,
        judges=judged,
        rationales=rationales,
        errors=errors,
    )


def layer_metrics(verdicts: list[MlflowVerdict]) -> dict[str, float]:
    """Pass rate per layer and what L3 adds over L2 alone (the ablation), as MLflow metrics."""
    n = len(verdicts)
    if n == 0:
        return {}
    metrics = {"mlflow_l2_pass_rate": sum(v.l2 for v in verdicts) / n}
    if not any(v.judges for v in verdicts):
        return metrics | {"mlflow_pass_rate": metrics["mlflow_l2_pass_rate"]}
    judged = [v for v in verdicts if v.l3 is not None]  # the rates below are over these only
    metrics["mlflow_l3_no_verdict"] = float(n - len(judged))
    decided = [v.passed for v in verdicts if v.passed is not None]  # an L2 fail is decided
    if judged:
        l2, l3 = [v.l2 for v in judged], [bool(v.l3) for v in judged]
        _, both = run_ablation_summary(l2, l3)
        metrics |= {
            "mlflow_l3_pass_rate": sum(l3) / len(judged),
            "ablation_l2_only_pass_rate": sum(l2) / len(judged),
            "ablation_l2_l3_pass_rate": both.pass_rate,
            "ablation_l3_catches": float(both.incremental_catches),
        }
    if decided:
        metrics["mlflow_pass_rate"] = sum(decided) / len(decided)
    return metrics


def _old_l3(g: Grade) -> bool | None:
    """The old judge's L3 verdict; None when it did not run or errored (a quota, a timeout)."""
    return None if g.l3 is None or g.l3.error else g.l3.passed


def compare_graders(grades: list[Grade], verdicts: list[MlflowVerdict]) -> str:
    """Markdown: the old grader (run_eval.grade_one) and the MLflow scorers side by side, per
    question, with agreement and Cohen's kappa per layer. Disagreements come first."""
    rows: list[tuple[bool, str]] = []
    for g, v in zip(grades, verdicts, strict=True):
        old_l3 = _old_l3(g)
        comparable = old_l3 is not None and v.l3 is not None
        agree = g.l2.passed == v.l2 and (not comparable or old_l3 == v.l3)
        # "-": L2 agrees but one side has no L3 verdict, so L3 agreement is unknown
        no_l3 = old_l3 is None and not v.judges
        agree_cell = "**no**" if not agree else ("yes" if comparable or no_l3 else "-")

        def cell(x: bool | None) -> str:
            return "-" if x is None else ("pass" if x else "FAIL")

        why = "; ".join(
            f"{name}: {v.errors.get(name) or v.rationales.get(name, '')}"[:160]
            for name, ok in v.judges.items()
            if not ok
        )
        new_l3 = "no verdict" if v.judges and v.l3 is None else cell(v.l3)
        rows.append(
            (
                agree,
                f"| {v.id} | {cell(g.l2.passed)} | {cell(v.l2)} | {cell(old_l3)} | "
                f"{new_l3} | {agree_cell} | "
                f"{(why or v.l2_rationale if not v.l2 else why).replace('|', '/')} |",
            )
        )
    lines = [
        "| id | old L2 | MLflow L2 | old L3 | MLflow L3 | agree | MLflow rationale (fails) |",
        "|---|---|---|---|---|---|---|",
        *(r for _, r in sorted(rows, key=lambda r: r[0])),
        "",
    ]
    n = len(verdicts)

    def count(xs: list[bool], ys: list[bool]) -> int:  # xs pass where ys fail
        return sum(x and not y for x, y in zip(xs, ys, strict=True))

    old_l2 = [g.l2.passed for g in grades]
    new_l2 = [v.l2 for v in verdicts]
    l2_cal = calibrate_judge(new_l2, old_l2)
    lines.append(
        f"L2 agreement {l2_cal.agreement_rate:.0%} ({round(l2_cal.agreement_rate * n)}/{n}), "
        f"κ {l2_cal.cohen_kappa:.2f}."
    )
    for name in verdicts[0].judges if verdicts else ():
        vs = [v.judges.get(name) for v in verdicts]
        counts = f"{vs.count(True)} pass, {vs.count(False)} fail, {vs.count(None)} no verdict"
        lines.append(f"MLflow {name}: {counts} (judge error).")
    judged = [
        (old, v.l3)
        for g, v in zip(grades, verdicts, strict=True)
        if (old := _old_l3(g)) is not None and v.l3 is not None
    ]
    if judged:
        old_l3s, new_l3s = [old for old, _ in judged], [new for _, new in judged]
        cal = calibrate_judge(new_l3s, old_l3s)
        m = len(judged)
        lines.append(
            f"L3 agreement {cal.agreement_rate:.0%} ({round(cal.agreement_rate * m)}/{m}), "
            f"κ {cal.cohen_kappa:.2f}; MLflow judges fail where the old judge passed: "
            f"{count(old_l3s, new_l3s)}, pass where it failed: {count(new_l3s, old_l3s)}."
        )
    return "\n".join(lines) + "\n"


def grade_and_compare(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    grades: list[Grade],
    trace_ids: dict[str, str],
    *,
    judge: bool,
    judge_model: str | None,
    min_tool_precision: float,
    out: Path | None,
    only: list[str] | None = None,
    reuse_run: str | None = None,
    api_url: str = "",
) -> list[MlflowVerdict]:
    """run_eval --mlflow-scorers: grade the logged traces with the MLflow scorers, then print and
    log the old vs MLflow comparison (`grader_comparison.md` in the run). With `only`, the other
    judges' verdicts come from `reuse_run`."""
    judges = make_judges(judge_model, only) if judge else None
    reused, skipped = None, []
    if judges is not None and reuse_run:
        skipped = [n for n in DEFAULT_JUDGES if n not in (only or DEFAULT_JUDGES)]
        reused = reused_feedback(reuse_run, skipped, {o.id: o.answer for o in outcomes})
    verdicts = evaluate(
        questions,
        outcomes,
        trace_ids,
        judges=judges,
        reused=reused,
        reused_names=skipped,
        min_tool_precision=min_tool_precision,
    )
    table = compare_graders(grades, verdicts)
    text = redact("## Old grader vs MLflow scorers\n\n" + table, api_url)
    mlflow.log_text(text, "grader_comparison.md")
    print(text)
    if out:
        out.write_text(text)
    return verdicts
