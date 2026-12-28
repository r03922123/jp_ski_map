"""Case files whose cases are fixed: an executor flips `passes` and nothing else.

`locks.json` holds a hash of each file with every `passes` left out, and a test compares them. So
flipping `passes` needs nothing, and editing, dropping or adding a case fails CI until the lock is
rewritten, which shows in review as what it is: a changed eval, whose scores start again.

    python evals/caselock.py          # compare
    python evals/caselock.py --write  # lock the files as they are now
"""

import hashlib
import json
import sys
from pathlib import Path
from typing import Any, cast

HERE = Path(__file__).resolve().parent
LOCKS = HERE / "locks.json"


def _without_passes(value: Any) -> Any:
    if isinstance(value, dict):
        d = cast(dict[str, Any], value)
        return {k: _without_passes(v) for k, v in d.items() if k != "passes"}
    if isinstance(value, list):
        return [_without_passes(v) for v in cast(list[Any], value)]
    return value


def digest(cases: Any) -> str:
    text = json.dumps(_without_passes(cases), sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def changed(locks: dict[str, str], root: Path = HERE) -> list[str]:
    """The locked files that are gone or hold other cases than when they were locked."""
    return [
        name
        for name, sha in locks.items()
        if not (root / name).exists()
        or digest(json.loads((root / name).read_text(encoding="utf-8"))) != sha
    ]


def case_files() -> list[str]:
    return [
        "tool_selection.json",
        "routing_cases.json",
        *(f"progress/{p.name}" for p in (HERE / "progress").glob("*.json")),
    ]


def main() -> None:
    if "--write" in sys.argv[1:]:
        locks = {
            name: digest(json.loads((HERE / name).read_text(encoding="utf-8")))
            for name in sorted(case_files())
        }
        LOCKS.write_text(json.dumps(locks, indent=2) + "\n", encoding="utf-8")
        return
    if bad := changed(json.loads(LOCKS.read_text(encoding="utf-8"))):
        sys.exit(f"cases changed, not only `passes`: {', '.join(bad)}")


if __name__ == "__main__":
    main()
