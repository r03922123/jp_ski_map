#!/usr/bin/env python3
"""Is this deploy complete? The project's one definition (docs/specs/SPEC-api-contract.md); stdlib only.

    python3 scripts/deploy_complete.py https://jp-ski-map.vercel.app <staged URL> \\
        --build <commit> --snapshot <version|none> [--record release.json]

Complete means all three:
1. the staged Vercel deployment is READY and the production domain serves it;
2. production /api/health reports the expected build id and snapshot version;
3. two reads in a row agree.
Exits 1 and says why when it isn't. No production test counts before it exits 0.
A domain can lag its promotion, so an incomplete deploy is asked again for about a minute.
Needs VERCEL_TOKEN and VERCEL_ORG_ID (Vercel's REST API, GET /v13/deployments/{id or hostname}).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

Json = dict[str, Any]
READS_APART_S = 3
TRIES = 6
TRY_AGAIN_S = 10


def reasons_incomplete(
    staged: Json, domain: Json, reads: list[Json], build: str, snapshot: str | None
) -> list[str]:
    """Empty means complete. A missing field is a reason, never a pass."""
    why: list[str] = []
    if staged.get("readyState") != "READY":
        why.append(f"deployment is {staged.get('readyState')}, not READY")
    if not staged.get("id") or domain.get("id") != staged.get("id"):
        why.append(f"production serves {domain.get('id')}, not {staged.get('id')}")
    if len(reads) != 2:
        why.append(f"{len(reads)} health reads, need 2")
    for n, read in enumerate(reads, start=1):
        for field, want in (("buildId", build), ("snapshotVersion", snapshot)):
            if field not in read:
                why.append(f"health read {n} has no {field}")
            elif read[field] != want:
                why.append(f"health read {n}: {field} is {read[field]}, want {want}")
    return why


def _inspect(target: str) -> Json:
    host = target.split("://", 1)[-1].rstrip("/")
    team = urllib.parse.quote(os.environ["VERCEL_ORG_ID"], safe="")
    request = urllib.request.Request(
        f"https://api.vercel.com/v13/deployments/{host}?teamId={team}",
        headers={"Authorization": f"Bearer {os.environ['VERCEL_TOKEN']}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as answer:
            return json.load(answer)
    except (OSError, ValueError) as e:  # an incomplete deploy with a reason, not a crash
        return {"readyState": f"unknown ({e})"}


def bypass() -> dict[str, str]:
    """Vercel's own header for a project's automation, so its bot protection lets these reads by."""
    secret = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET")
    return {"x-vercel-protection-bypass": secret} if secret else {}


def _health(origin: str) -> Json:
    try:
        request = urllib.request.Request(f"{origin.rstrip('/')}/api/health", headers=bypass())
        with urllib.request.urlopen(request, timeout=30) as answer:
            return json.load(answer)
    except (OSError, ValueError) as e:
        return {"error": str(e)}


def _version(text: str) -> str | None:
    return None if text == "none" else text


def main() -> int:
    args = argparse.ArgumentParser(description="Check that a deploy is complete.")
    args.add_argument("origin")
    args.add_argument("staged")
    args.add_argument("--build", required=True, help="the commit production must report")
    args.add_argument("--snapshot", required=True, type=_version, help="a version, or none")
    args.add_argument("--record", type=Path, help="write the outcome here as JSON")
    a = args.parse_args()

    for attempt in range(TRIES):
        if attempt:
            time.sleep(TRY_AGAIN_S)
        staged, live = _inspect(a.staged), _inspect(a.origin)
        first = _health(a.origin)
        time.sleep(READS_APART_S)
        reads = [first, _health(a.origin)]
        why = reasons_incomplete(staged, live, reads, a.build, a.snapshot)
        if not why:
            break
    record = {
        "commit": a.build,
        "deploymentId": staged.get("id"),
        "health": reads,
        "deployCompleteAt": None if why else datetime.now(UTC).isoformat(timespec="seconds"),
        "incomplete": why,
    }
    if a.record:
        a.record.write_text(json.dumps(record, indent=2) + "\n")
    print("\n".join(f"deploy_complete: {w}" for w in why) or "deploy_complete: complete")
    return 1 if why else 0


if __name__ == "__main__":
    sys.exit(main())
