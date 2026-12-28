#!/usr/bin/env python3
"""The tests a release may not go without (docs/specs/SPEC-deploy.md, "Release gate"); stdlib only.

    python3 scripts/release_gate.py staged|after-deploy <Playwright JSON report>
    python3 scripts/release_gate.py record <release.json>   # adds the outcome, from JOB, PREVIOUS, ROLLBACK

A green run proves only what ran. This fails when a test named in release_gate.json was renamed,
filtered out, skipped or failed, so a gate can't pass on nothing. After a deploy any failed test
closes it too. When Vercel's firewall held up every test that failed, that says nothing about the
build: the gate stays closed, but it writes `held_up=true` for the job, which then doesn't roll back. To add one: put it under
apps/web/e2e-prod/ and its "project › title" in the list.
"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

Json = dict[str, Any]
DESIGNATED = Path(__file__).with_name("release_gate.json")
HELD_UP = "held-up-by-vercel"  # apps/web/e2e-prod/deployed.ts writes it
PASSED = {"expected", "flaky"}  # flaky: failed once, then passed; the report keeps both


def outcomes(suite: Json) -> Iterator[tuple[str, str]]:
    for spec in suite.get("specs", []):
        for test in spec["tests"]:
            yield f"{test['projectName']} › {spec['title']}", test["status"]
    for inner in suite.get("suites", []):
        yield from outcomes(inner)


def missing(report: Json, wanted: list[str]) -> list[str]:
    """Empty means the gate is open."""
    if not wanted:
        return ["no test is designated"]
    ran = dict(outcomes(report))
    return [f"{t}: {ran.get(t, 'did not run')}" for t in wanted if ran.get(t) not in PASSED]


def failed(suite: Json) -> Iterator[tuple[str, bool]]:
    """Each test that failed for good, and whether the firewall held up its last try."""
    for spec in suite.get("specs", []):
        for test in spec["tests"]:
            if test["status"] == "unexpected":
                notes = test["results"][-1].get("annotations", [])
                held = any(n["type"] == HELD_UP for n in notes)
                yield f"{test['projectName']} › {spec['title']}", held
    for inner in suite.get("suites", []):
        yield from failed(inner)


def held_up(report: Json, wanted: list[str]) -> bool:
    """Whether the firewall alone explains a closed gate. One other failure, and it doesn't."""
    broken, ran = dict(failed(report)), dict(outcomes(report))
    never_ran = [t for t in wanted if ran.get(t) not in PASSED and t not in broken]
    return bool(broken) and all(broken.values()) and not never_ran


def tell_the_job_held_up() -> None:
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a") as f:
            f.write("held_up=true\n")


def finished(record: Json, job: str, previous: str, rollback: str) -> Json:
    outcome = {"success": "released"}.get(job, "failed")
    if rollback == "success":
        outcome = "rolled back"
    return record | {"outcome": outcome, "previousDeploymentId": previous, "rollback": rollback}


def main() -> int:
    what, path = sys.argv[1], Path(sys.argv[2])
    if what == "record":
        record = json.loads(path.read_text()) if path.is_file() else {}
        env = os.environ
        record = finished(record, env["JOB"], env["PREVIOUS"], env["ROLLBACK"])
        path.write_text(json.dumps(record, indent=2) + "\n")
        print(f"release {record.get('commit')}: {record['outcome']} (was {env['PREVIOUS']})")
        return 0
    if not path.is_file():
        print(f"release_gate: no report at {path}")
        return 1
    report, wanted = json.loads(path.read_text()), json.loads(DESIGNATED.read_text())[what]
    why = missing(report, wanted)
    why += [f"{t}: failed" for t, _ in failed(report) if t not in wanted]
    if why and held_up(report, wanted):
        why.append("Vercel's firewall held up every test that failed: look by hand, no rollback")
        tell_the_job_held_up()
    print("\n".join(f"release_gate: {w}" for w in why) or f"release_gate: {what} open")
    return 1 if why else 0


if __name__ == "__main__":
    sys.exit(main())
