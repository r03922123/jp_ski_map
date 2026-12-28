"""The promotion gate: a candidate against production on a sealed blind set, once.

Place search asks both over HTTP, the way a phone does, so what is scored is what would serve:

    uv run python -m hakuba_search.gate --set place-v6 --version <candidate version> \\
        --candidate http://127.0.0.1:8030 --production "$HAKUBA_API_URL"

Any other kind of model brings its graded answers, one {"id", "bucket"} per line and side
(`trials.py --rows` writes them for the agent; a judge or a cheaper model is gated the same way):

    uv run python -m hakuba_search.gate --set <id> --version <v> --rows cand.jsonl prod.jsonl

The rule: a right answer scores 1, an abstention 0, an error -1. The candidate is promoted only if
its mean lead over production is more than MIN_SE paired standard errors. Anything less is a tie,
and a tie rejects. The report in ml/registry/reports/ carries every case, so CI recomputes the
decision instead of believing it. Exit 1 means rejected.
"""

import argparse
import json
import math
import statistics
import sys
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Literal

import httpx
from hakuba_api.common import Coord

from hakuba_search import blindsets
from hakuba_search.cases import hit_at

type Bucket = Literal["accurate", "error", "abstention"]
type Rows = dict[str, Bucket]  # by case id

SCORE: dict[Bucket, int] = {"accurate": 1, "abstention": 0, "error": -1}
MIN_SE = 2.0  # one query gained of 60 is 1 SE: the lead that did not hold on a clean set
PAGE = 5
REPORTS = blindsets.ROOT / "ml" / "registry" / "reports"


def bucket(case: dict[str, Any], page: list[Any]) -> Bucket:
    """A right place on the page, or an empty page for a place that isn't there, is accurate. An
    empty page for a real place is an abstention; any other page misleads."""
    if case.get("absent"):
        return "error" if page else "accurate"
    if not page:
        return "abstention"
    return "accurate" if hit_at(case, page, PAGE) else "error"


def side(rows: Rows) -> dict[str, float | int]:
    n = Counter(rows.values())
    return {
        "accurate": n["accurate"],
        "error": n["error"],
        "abstention": n["abstention"],
        "penalised": round(sum(SCORE[b] for b in rows.values()) / len(rows), 4),
    }


def decide(candidate: Rows, production: Rows) -> dict[str, Any]:
    if candidate.keys() != production.keys() or len(candidate) < 2:
        raise ValueError("both sides must answer the same cases, and more than one")
    lead = [SCORE[candidate[i]] - SCORE[production[i]] for i in production]
    mean, se = statistics.fmean(lead), statistics.stdev(lead) / math.sqrt(len(lead))
    won = mean > 0 and mean > MIN_SE * se
    return {
        "decision": "promote" if won else "reject",
        "result": "win" if won else ("loss" if mean < 0 else "tie"),
        "lead": round(mean, 4),
        "leadSe": round(se, 4),
        "minSe": MIN_SE,
        "candidate": side(candidate),
        "production": side(production),
    }


def ask(origin: str, client: httpx.Client) -> Callable[[dict[str, Any]], Bucket]:
    """One place-search case over HTTP. A failed request stops the gate: it is not an empty page."""

    def one(case: dict[str, Any]) -> Bucket:
        r = client.get(
            f"{origin.rstrip('/')}/api/places/suggest", params={"q": case["q"], "limit": PAGE}
        )
        r.raise_for_status()
        page = [
            SimpleNamespace(
                id=p["id"],
                kind=p["kind"],
                name=p["name"],
                name_ja=p.get("nameJa"),
                detail=p.get("detail"),
                coord=Coord(**p["coord"]),
            )
            for p in r.json()
        ]
        return bucket(case, page)

    return one


def score_places(
    origin: str, cases: list[dict[str, Any]], transport: httpx.BaseTransport | None = None
) -> Rows:
    with (
        httpx.Client(timeout=30, transport=transport) as client,
        ThreadPoolExecutor(4) as pool,
    ):
        found = pool.map(ask(origin, client), cases)
        return {c["q"]: b for c, b in zip(cases, found, strict=True)}


def read_rows(path: Path) -> Rows:
    lines = [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    if unknown := {r["bucket"] for r in lines} - SCORE.keys():
        raise ValueError(f"{path}: unknown buckets {sorted(unknown)}")
    return {r["id"]: r["bucket"] for r in lines}


def case_ids(cases: list[dict[str, Any]]) -> set[str]:
    return {c.get("id") or c["q"] for c in cases}


def report(
    set_id: str, sha256: str, versions: tuple[str, str], sides: tuple[Rows, Rows], date: str
) -> dict[str, Any]:
    candidate, production = sides
    return {
        "set": set_id,
        "setSha256": sha256,
        "date": date,
        "candidateVersion": versions[0],
        "productionVersion": versions[1],
        **decide(candidate, production),
        "cases": [
            {"id": i, "candidate": candidate[i], "production": production[i]} for i in production
        ],
    }


def problems(rep: dict[str, Any], sets: dict[str, dict[str, Any]]) -> list[str]:
    """Why a report can't be believed. Its own `decision` is recomputed from its cases."""
    frozen = sets.get(rep["set"])
    if frozen is None or frozen["sha256"] != rep["setSha256"]:
        return ["it was not scored on the frozen set"]
    again = decide(
        {c["id"]: c["candidate"] for c in rep["cases"]},
        {c["id"]: c["production"] for c in rep["cases"]},
    )
    out = [f"{k} does not follow from the cases" for k, v in again.items() if rep[k] != v]
    if len(rep["cases"]) != frozen["cases"]:
        out.append(f"{len(rep['cases'])} cases scored, the set has {frozen['cases']}")
    if rep["candidateVersion"] not in [o["candidate"] for o in frozen["openings"]]:
        out.append("the set was never opened for this candidate")
    return out


def markdown(rep: dict[str, Any]) -> str:
    c, p = rep["candidate"], rep["production"]
    rows = "".join(
        f"| {name} | {s['accurate']} | {s['error']} | {s['abstention']} | {s['penalised']:+.3f} |\n"
        for name, s in (("candidate", c), ("production", p))
    )
    return (
        f"# {rep['candidateVersion']}: {rep['decision']}\n\n"
        f"Blind set {rep['set']}, {len(rep['cases'])} cases, {rep['date']}. Against "
        f"{rep['productionVersion']}: {rep['result']}, lead {rep['lead']:+.3f} ± "
        f"{rep['leadSe']:.3f} (needs more than {rep['minSe']:g} standard errors).\n\n"
        "| | accurate | error | abstention | penalised score |\n|---|---|---|---|---|\n" + rows
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--set", required=True, help="an id in ml/registry/blind_sets.json")
    parser.add_argument("--version", required=True, help="the candidate's version in the registry")
    parser.add_argument("--production-version", default="production")
    parser.add_argument("--candidate", help="API URL that serves the candidate")
    parser.add_argument("--production", help="API URL of production")
    parser.add_argument("--rows", type=Path, nargs=2, metavar=("CANDIDATE", "PRODUCTION"))
    args = parser.parse_args()
    if bool(args.rows) == bool(args.candidate and args.production):
        parser.error("give --candidate and --production, or --rows")
    kind = blindsets.load().get(args.set, {}).get("kind")
    if not args.rows and kind != "place-search":
        parser.error("only a place-search set is asked over HTTP; bring --rows for this one")
    if args.candidate:  # an unreachable side must fail before the seal is broken
        for origin in (args.candidate, args.production):
            httpx.get(f"{origin.rstrip('/')}/api/health", timeout=30).raise_for_status()

    date = datetime.now(UTC).date().isoformat()
    path = blindsets.open_set(args.set, args.version, date)
    data = json.loads(path.read_text(encoding="utf-8"))
    cases = data["cases"] if isinstance(data, dict) else data
    if args.rows:
        sides = (read_rows(args.rows[0]), read_rows(args.rows[1]))
        if any(s.keys() != case_ids(cases) for s in sides):
            sys.exit("the rows are not the cases of this set")
    else:
        sides = (score_places(args.candidate, cases), score_places(args.production, cases))
    rep = report(
        args.set, blindsets.digest(path), (args.version, args.production_version), sides, date
    )
    REPORTS.mkdir(parents=True, exist_ok=True)
    out = REPORTS / f"{date}-{args.set}-{args.version}.json"
    out.write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    out.with_suffix(".md").write_text(markdown(rep), encoding="utf-8")
    blindsets.record_report(args.set, str(out.relative_to(blindsets.ROOT)))
    print(markdown(rep))
    sys.exit(rep["decision"] != "promote")


if __name__ == "__main__":
    main()
