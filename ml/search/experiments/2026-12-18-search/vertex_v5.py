"""Google Vertex AI Search as a commercial comparison arm on v5 (not ground truth).

Same place records, same front door (production clean_query + out-of-region rule), same
scorer (meili_eval.outcome: target in top 5, or an empty page for an absent place) as the
other arms in v5_dev.py / v5_score.py. Stdlib only, plus the repo's own modules; auth is the
caller's `gcloud auth print-access-token` (nothing is stored or printed).

Run from ml/search (PYTHONPATH=../../services/api/src:src):
  python vertex_v5.py setup             # data store, schema, 1,015 places, search app
  python vertex_v5.py dev OUTDIR        # dev v5 at each relevance threshold; writes
                                        #   frozen-vertex.json
  python vertex_v5.py test OUTDIR RAW   # test v5 ONCE with frozen-vertex.json; RAW is
                                        #   v5_score.py's raw-test-v5.json (cascade pages)
Project, location and ids are the constants below. The test step refuses to run twice.
"""

import json
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

from hakuba_api.places.query_clean import clean_query
from hakuba_api.places.rerank import is_out_of_scope
from hakuba_api.places.suggest import load_index

from hakuba_search import meili_eval as me

HERE = Path(__file__).parent
PROJECT, LOCATION = "jp-ski-map", "global"
DATA_STORE, ENGINE = "jp-ski-map-places-v5", "jp-ski-map-places-v5-app"
API = "https://discoveryengine.googleapis.com/v1"
PARENT = f"projects/{PROJECT}/locations/{LOCATION}/collections/default_collection"
K = 5
# The search request's own relevance filter is the abstention rule: an empty page = "no place".
LEVELS = ("RELEVANCE_THRESHOLD_UNSPECIFIED", "LOWEST", "LOW", "MEDIUM", "HIGH")
STRICTNESS = {lv: i for i, lv in enumerate(LEVELS)}
# List price, Search Standard edition, per 1,000 search API queries (pricing page, 2026-12-18).
# The same page lists 10,000 free queries per account per month, so a run this size may bill $0.
USD_PER_1K = 1.50


# ---- REST


def token() -> str:
    return subprocess.run(
        ["gcloud", "auth", "print-access-token"], capture_output=True, text=True, check=True
    ).stdout.strip()


TOKEN: str | None = None


def call(method: str, path: str, body: Any = None) -> Any:
    global TOKEN
    TOKEN = TOKEN or token()
    req = urllib.request.Request(
        f"{API}/{path}",
        data=None if body is None else json.dumps(body).encode(),
        method=method,
        headers={
            "Authorization": f"Bearer {TOKEN}",
            "Content-Type": "application/json",
            "X-Goog-User-Project": PROJECT,
        },
    )
    for attempt in range(10):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 9:  # per-minute search quota: wait it out
                time.sleep(30)
                continue
            raise RuntimeError(f"{method} {path}: {e.code} {e.read().decode()[:500]}") from None
    raise AssertionError("unreachable")


def wait_op(op: dict[str, Any]) -> dict[str, Any]:
    while not op.get("done"):
        time.sleep(3)
        op = call("GET", op["name"])
    if "error" in op:
        raise RuntimeError(op["error"])
    return op


# ---- setup: one data store, one search app, default settings


SCHEMA = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "properties": {
        "place_id": {"type": "string", "retrievable": True},
        "kind": {"type": "string", "retrievable": True, "indexable": True},
        "name": {"type": "string", "searchable": True, "retrievable": True},
        "name_ja": {"type": "string", "searchable": True, "retrievable": True},
        "aliases": {
            "type": "array",
            "items": {"type": "string", "searchable": True, "retrievable": True},
        },
        "detail": {"type": "string", "searchable": True, "retrievable": True},
        # the exact text BGE-M3 embeds: name | name_ja | aliases | detail
        "text": {"type": "string", "searchable": True, "retrievable": True},
    },
}


def entry_text(e) -> str:  # hakuba_search.embed.entry_text, copied to skip the model import
    parts = [e.name, e.name_ja or "", *e.aliases, e.detail]
    return " | ".join(dict.fromkeys(p for p in parts if p))


def docs(entries) -> list[dict[str, Any]]:
    return [
        {
            "id": f"p{i}",  # place ids may hold characters a document id can't
            "structData": {
                "place_id": e.id,
                "kind": e.kind,
                "name": e.name,
                "name_ja": e.name_ja or "",
                "aliases": list(e.aliases),
                "detail": e.detail or "",
                "text": entry_text(e),
            },
        }
        for i, e in enumerate(entries)
    ]


def setup() -> None:
    entries = load_index()
    ds = f"{PARENT}/dataStores/{DATA_STORE}"
    wait_op(
        call(
            "POST",
            f"{PARENT}/dataStores?dataStoreId={DATA_STORE}",
            {
                "displayName": DATA_STORE,
                "industryVertical": "GENERIC",
                "solutionTypes": ["SOLUTION_TYPE_SEARCH"],
                "contentConfig": "NO_CONTENT",
            },
        )
    )
    wait_op(call("PATCH", f"{ds}/schemas/default_schema", {"jsonSchema": json.dumps(SCHEMA)}))
    d = docs(entries)
    for i in range(0, len(d), 100):  # inline import takes at most 100 documents
        op = wait_op(
            call(
                "POST",
                f"{ds}/branches/default_branch/documents:import",
                {
                    "inlineSource": {"documents": d[i : i + 100]},
                    "reconciliationMode": "INCREMENTAL",
                },
            )
        )
        errs = op.get("response", {}).get("errorSamples")
        if errs:
            raise RuntimeError(errs[:3])
    wait_op(
        call(
            "POST",
            f"{PARENT}/engines?engineId={ENGINE}",
            {
                "displayName": ENGINE,
                "solutionType": "SOLUTION_TYPE_SEARCH",
                "industryVertical": "GENERIC",
                "dataStoreIds": [DATA_STORE],
                "searchEngineConfig": {"searchTier": "SEARCH_TIER_STANDARD"},
            },
        )
    )
    n = call("GET", f"{ds}/branches/default_branch/documents?pageSize=1")
    print(f"data store {DATA_STORE}: imported {len(d)} places; app {ENGINE}", bool(n))


# ---- querying


def search(q: str, level: str) -> tuple[list[str], float]:
    body: dict[str, Any] = {"query": q, "pageSize": K}
    if level != "RELEVANCE_THRESHOLD_UNSPECIFIED":
        body["relevanceThreshold"] = level
    t = time.perf_counter()
    res = call("POST", f"{PARENT}/engines/{ENGINE}/servingConfigs/default_search:search", body)
    ms = (time.perf_counter() - t) * 1000
    ids = [r["document"]["structData"]["place_id"] for r in res.get("results", [])]
    return ids[:K], ms


def collect(cases, levels) -> list[dict[str, Any]]:
    rows = []
    for c in cases:
        q = clean_query(c["q"])
        r: dict[str, Any] = {"q": c["q"], "oos": is_out_of_scope(q), "pages": {}, "ms": {}}
        if not r["oos"]:  # same front door as every other arm: out-of-region → empty page
            for lv in levels:
                r["pages"][lv], r["ms"][lv] = search(q, lv)
        rows.append(r)
    return rows


def oks(level, cases, rows, index) -> list[bool]:
    return [
        me.outcome(c, [index[i] for i in r["pages"].get(level, []) if i in index])
        for c, r in zip(cases, rows, strict=True)
    ]


def st(o, cases) -> dict[str, int]:
    pres = [x for x, c in zip(o, cases, strict=True) if not c.get("absent")]
    ab = [x for x, c in zip(o, cases, strict=True) if c.get("absent")]
    return {
        "hit5": sum(pres),
        "n": len(pres),
        "absent": sum(ab),
        "absent_n": len(ab),
        "all": sum(o),
    }


def wilson(k: int, n: int, z: float = 1.96) -> list[float]:
    import math  # noqa: PLC0415

    p, d = k / n, 1 + z * z / n
    c, h = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0, c - h), 3), round(min(1, c + h), 3)]


def p50_p95(ms):
    return [round(statistics.median(ms), 1), round(statistics.quantiles(ms, n=20)[-1], 1)]


# ---- the cascade's pages, rebuilt from v5_score.py's raw rows (same rules as v5_dev.page)


def cascade_page(cfg, r) -> list[str]:
    ml = [i for i, s in r["meili"].get(cfg["v"], []) if s >= cfg["t"]]
    if cfg["method"] == "meili":
        return ml[:K]
    top = r["meili"].get(cfg["v"], [])
    if top and top[0][1] >= cfg["trig"] and ml:
        return ml[:K]
    hits = r["bge"].get(cfg["rep"], [])
    bl = []
    if (
        hits
        and hits[0][1] >= cfg["a"]
        and not (len(hits) > 1 and hits[0][1] - hits[1][1] < cfg["g"])
    ):
        bl = [i for i, s in hits if s >= cfg["a"]]
    return list(dict.fromkeys(ml + bl))[:K]


# ---- steps


def dev(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    entries = load_index()
    index = {e.id: e for e in entries}
    cases = json.loads((me.EVALS / "eval_dev_v5.json").read_text())["cases"]
    levels = []
    for lv in LEVELS:  # a level the API rejects for this kind of data store is left out
        try:
            search("hakuba", lv)
            levels.append(lv)
        except RuntimeError as e:
            print(f"{lv}: not accepted ({str(e)[:120]})")
    rows = collect(cases, levels)
    (out / "vertex-raw-dev-v5.json").write_text(json.dumps(rows, ensure_ascii=False))
    floor = 20  # the lexical matcher's absent score on dev v5 (the v5_dev.py rule's floor)
    scored = {lv: st(oks(lv, cases, rows, index), cases) for lv in levels}
    keep = [lv for lv in levels if scored[lv]["absent"] >= floor]
    if keep:  # best hit@5 that keeps every absent place empty; ties: the stricter level
        best, rule = (
            max(keep, key=lambda lv: (scored[lv]["hit5"], STRICTNESS[lv])),
            "hit5, absent >= floor",
        )
    else:
        best = max(levels, key=lambda lv: (scored[lv]["all"], STRICTNESS[lv]))
        rule = "most right (floor unreachable)"
    frozen = {
        "relevanceThreshold": best,
        "rule": rule,
        "dev": scored,
        "queries_sent": sum(len(r["ms"]) for r in rows) + len(LEVELS),
    }
    (HERE / "frozen-vertex.json").write_text(json.dumps(frozen, indent=1) + "\n")
    print(json.dumps(frozen, indent=1))


def test(out: Path, raw_path: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    raw_out = out / "vertex-raw-test-v5.json"
    if raw_out.exists():
        sys.exit(f"{raw_out} exists: test v5 has already been run for Vertex AI Search")
    frozen = json.loads((HERE / "frozen-vertex.json").read_text())
    if frozen.get("test_run_at"):
        sys.exit(f"test v5 was already run for Vertex AI Search at {frozen['test_run_at']}")
    level = frozen["relevanceThreshold"]
    entries = load_index()
    index = {e.id: e for e in entries}
    cases = json.loads((me.EVALS / "eval_test_v5.json").read_text())["cases"]
    v5 = json.loads((HERE / "frozen-v5.json").read_text())
    raw = json.loads(raw_path.read_text())
    assert [r["q"] for r in raw] == [c["q"] for c in cases], "raw rows don't match test v5"

    arms = {}
    for n in ("meili", "cascade"):
        pages = [cascade_page(v5[n], r) for r in raw]
        arms[n] = (
            pages,
            [me.outcome(c, [index[i] for i in p]) for c, p in zip(cases, pages, strict=True)],
        )
    # the rebuilt pages must reproduce the reported test v5 numbers before anything is sent
    assert sum(arms["meili"][1]) == 165 and sum(arms["cascade"][1]) == 180, (
        "cascade rebuild mismatch"
    )

    frozen["test_run_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    (HERE / "frozen-vertex.json").write_text(json.dumps(frozen, indent=1) + "\n")
    rows = collect(cases, (level,))
    raw_out.write_text(json.dumps(rows, ensure_ascii=False))
    vx = oks(level, cases, rows, index)
    s = st(vx, cases)
    slices: dict[str, Any] = {}
    for key, fn in (
        ("lang", lambda c: c["lang"]),
        ("group", lambda c: c["group"]),
        ("doubt", lambda c: "doubt" if c.get("doubt") else "clean"),
    ):
        g: dict[str, list] = defaultdict(list)
        for c, x in zip(cases, vx, strict=True):
            g[fn(c)].append((x, bool(c.get("absent"))))
        slices[key] = {
            k: {
                "hit5": [sum(x for x, a in v if not a), sum(not a for _, a in v)],
                "absent": [sum(x for x, a in v if a), sum(a for _, a in v)],
            }
            for k, v in sorted(g.items())
        }
    ms = [r["ms"][level] for r in rows if not r["oos"]]
    pres = [not c.get("absent") for c in cases]
    paired = {}
    for base in ("cascade", "meili"):
        b = arms[base][1]
        for label, mask in (("all", [True] * len(cases)), ("hit5", pres)):
            d, se = me.paired_diff(
                [x for x, m in zip(b, mask, strict=True) if m],
                [x for x, m in zip(vx, mask, strict=True) if m],
            )
            paired.setdefault(base, {})[label] = [
                round(d, 3),
                round(d - 1.96 * se, 3),
                round(d + 1.96 * se, 3),
            ]
        paired[base]["vertex_only"] = [
            c["q"] for c, x, y in zip(cases, b, vx, strict=True) if y and not x
        ]
        paired[base]["base_only"] = [
            c["q"] for c, x, y in zip(cases, b, vx, strict=True) if x and not y
        ]

    # pooling: Google and the cascade agree on the top-1, and the label disagrees with both
    review = []
    for c, r, cp in zip(cases, rows, arms["cascade"][0], strict=True):
        vp = r["pages"].get(level, [])
        if (
            vp
            and cp
            and vp[0] == cp[0]
            and not (not c.get("absent") and me.matches(c, index[vp[0]]))
        ):
            e = index[vp[0]]
            label = (
                "absent"
                if c.get("absent")
                else {
                    k: c[k]
                    for k in ("id_prefix", "name_any", "expect", "detail_any", "kind")
                    if k in c
                }
            )
            review.append(
                {
                    "q": c["q"],
                    "lang": c["lang"],
                    "group": c["group"],
                    "label": label,
                    "shared_top1": f"{e.id} ({e.name} / {e.name_ja or ''})",
                    "doubt": bool(c.get("doubt")),
                }
            )
    sent = len(ms)
    result = {
        "relevanceThreshold": level,
        "hit5": [s["hit5"], s["n"]],
        "hit5_ci95": wilson(s["hit5"], s["n"]),
        "absent": [s["absent"], s["absent_n"]],
        "absent_ci95": wilson(s["absent"], s["absent_n"]),
        "all": [s["all"], len(cases)],
        "all_ci95": wilson(s["all"], len(cases)),
        "p50_p95_ms": p50_p95(ms),
        "queries_sent": sent,
        "usd_per_1k_list": USD_PER_1K,
        "usd_total_list": round((sent + frozen["queries_sent"]) * USD_PER_1K / 1000, 2),
        "slices": slices,
        "paired": paired,
        "label_review": review,
        "wrong": [(c["q"], c["lang"], c["group"]) for c, x in zip(cases, vx, strict=True) if not x],
    }
    (out / "vertex-result-test-v5.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=1)
    )
    print(
        json.dumps(
            {k: v for k, v in result.items() if k not in ("slices", "wrong")},
            ensure_ascii=False,
            indent=1,
        )
    )


if __name__ == "__main__":
    step = sys.argv[1]
    if step == "setup":
        setup()
    elif step == "dev":
        dev(Path(sys.argv[2]))
    elif step == "test":
        test(Path(sys.argv[2]), Path(sys.argv[3]))
    else:
        sys.exit(__doc__)
