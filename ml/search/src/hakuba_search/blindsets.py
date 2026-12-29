"""The blind sets: frozen by hash, opened once (ml/registry/blind_sets.json).

    uv run python -m hakuba_search.blindsets          # compare the files with their hashes

States: `sealed` (nobody has scored it), `opened` (scored: from then on it is dev material),
`contaminated` (its questions reached a dev set or training), `missing` (still to be collected).
Only a sealed set can decide a promotion, and `gate.py` is the only code that opens one.
"""

import hashlib
import json
import os
import sys
from functools import cache
from pathlib import Path
from typing import Any

ROOT = Path(__file__).parents[4]
SETS = ROOT / "ml" / "registry" / "blind_sets.json"


class NotSealed(Exception):
    """The set can't decide a promotion."""


def load(path: Path = SETS) -> dict[str, dict[str, Any]]:
    return {s["id"]: s for s in json.loads(path.read_text(encoding="utf-8"))["sets"]}


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


@cache
def protect() -> None:
    """Install before collection or training. Python raises the open event before file I/O."""
    sealed = {(ROOT / s["path"]).resolve() for s in load().values() if s["state"] == "sealed"}

    def guard(event: str, args: tuple[Any, ...]) -> None:
        if event == "open" and isinstance(args[0], str | bytes):
            file = Path(os.fsdecode(args[0]))
            if file.resolve() in sealed:
                raise NotSealed(f"blocked before open: {file}")

    sys.addaudithook(guard)


def changed(path: Path = SETS, root: Path = ROOT) -> list[str]:
    """Unsealed sets whose file is gone or is not the one that was frozen."""
    return [
        s["id"]
        for s in load(path).values()
        if s["state"] not in {"missing", "sealed"}
        and not ((f := root / s["path"]).is_file() and digest(f) == s["sha256"])
    ]


def refuse_sealed(cases: Path, path: Path = SETS, root: Path = ROOT) -> None:
    """For every tool that tunes or explores: a sealed set is not its business."""
    for s in load(path).values():
        if s["state"] == "sealed" and (root / s["path"]).resolve() == cases.resolve():
            raise NotSealed(f"{s['id']} is sealed: only hakuba_search.gate may score it")


def open_set(set_id: str, candidate: str, date: str, path: Path = SETS, root: Path = ROOT) -> Path:
    """Unseal a set for one candidate and record it, before anything is scored: a run that
    fails halfway has still shown the questions. The same candidate may try again until it has a
    report."""
    doc = json.loads(path.read_text(encoding="utf-8"))
    found = next((s for s in doc["sets"] if s["id"] == set_id), None)
    if found is None:
        raise NotSealed(f"no blind set {set_id}")
    last = found["openings"][-1] if found["openings"] else None
    retry = last and last["candidate"] == candidate and last["report"] is None
    if found["state"] != "sealed" and not retry:
        raise NotSealed(f"{set_id} is {found['state']}: {found['note']}")
    target = root / found["path"]
    if not target.is_file() or digest(target) != found["sha256"]:
        raise NotSealed(f"{set_id} is not the file that was frozen")
    if not retry:
        found["state"] = "opened"
        found["openings"].append({"date": date, "candidate": candidate, "report": None})
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return root / found["path"]


def record_report(set_id: str, report: str, path: Path = SETS) -> None:
    doc = json.loads(path.read_text(encoding="utf-8"))
    next(s for s in doc["sets"] if s["id"] == set_id)["openings"][-1]["report"] = report
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    if bad := changed():
        sys.exit(f"not the frozen files: {', '.join(bad)}")
