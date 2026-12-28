"""Look at part of a run or a session, by position, without reading all of it.

    python evals/session.py runs.jsonl --id <question id>          # one line per call
    python evals/session.py runs.jsonl --id <question id> --at 3   # call 3 in full
    python evals/session.py runs.jsonl --id <question id> --at 2:4 # calls 2 to 4
    python evals/session.py --mlflow ask-<uuid> --at -1            # the last call of an Ask session

Calls count from 1, both ends are included and a negative position counts from the end. In MLflow,
position 0 is the route; values and results are never traced (hakuba_mcp.tracing), so a session
shows tools, argument names, durations and errors.
"""

import argparse
import json
import sys
from collections.abc import Sequence
from dataclasses import asdict
from pathlib import Path
from typing import Any, cast

from run_eval import load_trajectories

from hakuba_mcp import tracing


def cut(at: str, positions: Sequence[int]) -> list[int]:
    """The positions that `at` names, out of those there are (in order)."""

    def one(text: str, default: int) -> int:
        if not text:
            return default
        n = int(text)
        return positions[n] if -len(positions) <= n < 0 else n

    if not positions:
        return []
    first, colon, last = at.partition(":")
    low = one(first, positions[0])
    high = one(last, positions[-1]) if colon else low
    return [p for p in positions if low <= p <= high]


def from_file(path: Path, id: str) -> dict[int, dict[str, Any]]:
    run = next((o for o in load_trajectories(path) if o.id == id), None)
    if run is None:
        sys.exit(f"{path} has no run {id}")
    return {i: asdict(s) for i, s in enumerate(run.steps, start=1)}


def from_mlflow(session: str) -> dict[int, dict[str, Any]]:
    import mlflow

    if "'" in session:
        sys.exit("a session id has no quote in it")
    found = cast(
        list[Any],
        mlflow.search_traces(
            locations=[tracing.experiment()],  # not whichever one is active
            filter_string=f"metadata.`{tracing.SESSION}` = '{session}'",
            return_type="list",
        ),
    )
    out: dict[int, dict[str, Any]] = {}
    for trace in found:
        span = trace.data.spans[0]
        out[int(trace.info.trace_metadata[tracing.POSITION])] = {
            "tool": span.name,
            "is_error": tracing.ERROR_ATTRIBUTE in span.attributes,
            "start_ns": span.start_time_ns,
            "end_ns": span.end_time_ns,
        } | {k: v for k, v in span.attributes.items() if not k.startswith("mlflow.")}
    return dict(sorted(out.items()))


def brief(position: int, step: dict[str, Any]) -> str:
    seconds = (step["end_ns"] - step["start_ns"]) / 1e9
    size = f", {len(step['output'])} chars" if "output" in step else ""
    result = "error" if step["is_error"] else "ok"
    return f"{position:3} {step['tool']:16} {result} {seconds:.1f} s{size}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs", type=Path, nargs="?", help="a file from run_eval.py")
    parser.add_argument("--id", help="the question's id")
    parser.add_argument("--mlflow", metavar="SESSION", help="a session on MLFLOW_TRACKING_URI")
    parser.add_argument("--at", help="3, 2:4, -1 or -2:")
    args = parser.parse_args()
    if args.mlflow:
        steps = from_mlflow(args.mlflow)
    elif args.runs and args.id:
        steps = from_file(args.runs, args.id)
    else:
        parser.error("give a file and --id, or --mlflow")
    if args.at is None:
        print("\n".join(brief(i, s) for i, s in steps.items()))
        return
    for i in cut(args.at, list(steps)):
        print(json.dumps({"position": i} | steps[i], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
