"""Log an agent-eval run to MLflow: the summary, the report, and one trace per question.

Kept apart from run_eval.py because MLflow is in the `eval` dependency group only: the
deployed server doesn't install it. `basic` because without MLflow installed every MLflow type is
unknown, which strict mode would report on each line.
"""

# pyright: basic

import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import mlflow  # pyright: ignore[reportMissingImports]
from mlflow.entities import AssessmentSource, SpanType  # pyright: ignore[reportMissingImports]
from run_eval import Grade, Outcome, grade_all, score, summarize


def log_mlflow(
    questions: list[dict[str, Any]],
    outcomes: list[Outcome],
    params: dict[str, str],
    report_text: str,
    tracking_uri: str,
    artifacts: Path,
    grades: list[Grade] | None = None,
    on_traces: Callable[[dict[str, str]], tuple[list[Grade], str] | None] | None = None,
) -> str:
    """Log the run (params, summary metrics, report, per-question table) and one trace per
    question: a root span for the question with a child span per tool call, plus the pass/fail
    as an assessment on the trace, so failures can be read in the MLflow UI. Returns the run id.

    `on_traces` gets question id -> trace id once the traces are written, inside the run: the
    MLflow scorers (mlflow_scorers.evaluate) grade them there."""
    mlflow.set_tracking_uri(tracking_uri)
    name = "mcp-agent-eval"
    if mlflow.get_experiment_by_name(name) is None:
        mlflow.create_experiment(name, artifact_location=(artifacts / "mlruns").as_uri())
    mlflow.set_experiment(name)
    scorer = AssessmentSource(source_type="CODE", source_id="mlflow_scorers")
    verdicts: list[tuple[str, bool, str]] = []
    trace_ids: dict[str, str] = {}
    with mlflow.start_run(run_name=params.get("model")) as run:
        mlflow.log_params(params)
        for q, o in zip(questions, outcomes, strict=True):
            trace_ids[o.id] = log_trace(q, o)
        mlflow.flush_trace_async_logging()
        result = on_traces(trace_ids) if on_traces else None
        if result is not None:
            grades, report_text = result
        if grades is None:
            grades = grade_all(questions, outcomes)
        metrics = summarize(questions, outcomes, grades)
        mlflow.log_metrics({k: float(v) for k, v in metrics.items()})
        mlflow.log_text(report_text, "report.md")
        table: dict[str, list[Any]] = {
            "id": [],
            "passed": [],
            "called": [],
            "missing": [],
            "answer": [],
        }
        for q, o, g in zip(questions, outcomes, grades, strict=True):
            s = score(q, o.called)
            for key, value in (
                ("id", o.id),
                ("passed", g.passed),
                ("called", ", ".join(o.called)),
                ("missing", ", ".join(s["missing"])),
                ("answer", o.answer),
            ):
                table[key].append(value)
            trace_id = trace_ids[o.id]
            l3 = "-" if g.l3 is None else ("ok" if g.l3.passed else g.l3.error or "FAIL")
            why = f"L2: {'; '.join(g.l2.reasons) or 'ok'}; L3: {l3}; expected: {q['check']}"
            verdicts.append((trace_id, g.passed, why))
        mlflow.log_table(table, "questions.json")
        for trace_id, passed, why in verdicts:
            mlflow.log_feedback(
                trace_id=trace_id, name="passed", value=passed, source=scorer, rationale=why
            )
    return run.info.run_id


def log_trace(q: dict[str, Any], o: Outcome) -> str:
    """One question as an MLflow trace: an AGENT root span for the question with a TOOL child span
    per call, in call order. Returns the trace id.

    The spans carry what the L2 scorer (mlflow_scorers.l2_trajectory) needs to grade the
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
