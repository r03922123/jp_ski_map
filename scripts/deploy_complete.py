#!/usr/bin/env python3
"""Is this deploy complete? The project's one definition (docs/specs/SPEC-api-contract.md); stdlib only.

    python3 scripts/deploy_complete.py https://jp-ski-map.vercel.app <staged URL> \\
        --build <commit> --snapshot <version|none> [--record release.json]

Complete means all three:
1. the staged Vercel deployment is READY and the production domain serves it;
2. production /api/health reports the expected build id and snapshot version;
3. two reads in a row agree.
Exits 1 and says why when it isn't. No production test counts before it exits 0.
Needs the `vercel` CLI, signed in or with VERCEL_TOKEN.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

Json = dict[str, Any]
READS_APART_S = 3


def reasons_incomplete(
    staged: Json, domain: Json, reads: list[Json], build: str, snapshot: int | None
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
    out = subprocess.run(
        ["vercel", "inspect", target, "--json"], capture_output=True, text=True, check=True
    )
    return json.loads(out.stdout)


def _health(origin: str) -> Json:
    try:
        with urllib.request.urlopen(f"{origin.rstrip('/')}/api/health", timeout=30) as answer:
            return json.load(answer)
    except (OSError, ValueError) as e:
        return {"error": str(e)}


def _version(text: str) -> int | None:
    return None if text == "none" else int(text)


def main() -> int:
    args = argparse.ArgumentParser(description="Check that a deploy is complete.")
    args.add_argument("origin")
    args.add_argument("staged")
    args.add_argument("--build", required=True, help="the commit production must report")
    args.add_argument("--snapshot", required=True, type=_version, help="a version, or none")
    args.add_argument("--record", type=Path, help="write the outcome here as JSON")
    a = args.parse_args()

    domain = a.origin.split("://", 1)[-1].rstrip("/")
    staged, live = _inspect(a.staged), _inspect(domain)
    first = _health(a.origin)
    time.sleep(READS_APART_S)
    reads = [first, _health(a.origin)]
    why = reasons_incomplete(staged, live, reads, a.build, a.snapshot)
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
