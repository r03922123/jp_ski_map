"""Each MCP tool call as one MLflow trace with one TOOL span (SPEC-agent-tools v4).

On only where `MLFLOW_TRACKING_URI` is set (an MLflow server you run, e.g. for an eval;
`MLFLOW_EXPERIMENT_ID` picks the experiment, default 0). The Vercel deploy, local runs, tests
and CI send nothing. A span keeps the tool name, its duration, the names of the declared
arguments the agent passed and, on failure, a summary of the error. Argument values, results
and error messages stay out, because they are friends' hotels and coordinates (an argument
error quotes them all). Production needs only the `mlflow-tracing` SDK; the eval group has
full MLflow.
"""

import os
import re
from collections.abc import Generator
from contextlib import contextmanager

from pydantic import ValidationError

from hakuba_mcp.errors import code_of

ERROR_ATTRIBUTE = "error"
_destination_set = False


def enabled() -> bool:
    """Tracing is on only with a tracking server named."""
    return bool(os.environ.get("MLFLOW_TRACKING_URI"))


def error_summary(e: Exception) -> str:
    """The error's type, the invalid argument names, the code and the API status: never the message,
    which can quote argument values."""
    parts = [type(e).__name__]
    if isinstance(e.__cause__, ValidationError):
        fields = {".".join(str(p) for p in err["loc"]) for err in e.__cause__.errors()}
        parts.append("invalid arguments: " + ", ".join(sorted(fields)))
    if code := code_of(str(e)):
        parts.append(code)
    if m := re.search(r"Hakuba API (\d{3}|not reachable)", str(e)):
        parts.append(m.group(0))
    return "; ".join(parts)


@contextmanager
def tool_span(name: str, arg_names: list[str]) -> Generator[None]:
    if not enabled():
        yield
        return
    # imported here: the SDK adds to a cold start that sends nothing
    import mlflow
    from mlflow.entities import SpanStatusCode, SpanType

    global _destination_set
    if not _destination_set:
        # the tracing-only SDK can't look an experiment up by itself: name it
        from mlflow.entities.trace_location import MlflowExperimentLocation
        from mlflow.tracing import set_destination

        experiment = os.environ.get("MLFLOW_EXPERIMENT_ID", "0")
        set_destination(MlflowExperimentLocation(experiment_id=experiment))
        _destination_set = True
    failure: Exception | None = None
    # MLflow keeps its own context, so the MCP SDK's span (and the request's _meta trace id)
    # never becomes this span's parent: each call is a trace of its own
    with mlflow.start_span(name=name, span_type=SpanType.TOOL) as span:
        span.set_attribute("args", arg_names)
        try:
            yield
        except Exception as e:
            # caught inside: an exception leaving the span would be recorded with its message
            failure = e
            span.set_attribute(ERROR_ATTRIBUTE, error_summary(e))
            span.set_status(SpanStatusCode.ERROR)
    if failure is not None:
        raise failure


def flush() -> None:
    """Send the spans now: a serverless function may be frozen right after it answers."""
    if enabled():
        import mlflow

        mlflow.flush_trace_async_logging()
