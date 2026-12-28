"""Meilisearch as the place search, scored like production lexical on the same cases.

Experiment only: production does not use Meilisearch. Write-up:
docs/experiments/2026-12-17-meilisearch.md.

Needs a local Meilisearch (any 1.x binary, `meilisearch --http-addr 127.0.0.1:7700`).
It runs in the API's environment, because it needs no model:

  uv run --directory services/api --frozen python ../../ml/search/src/hakuba_search/meili_eval.py \
      --tune                                   # eval_dev.json: pick the variant and threshold
  uv run --directory services/api --frozen python ../../ml/search/src/hakuba_search/meili_eval.py \
      --cases eval_test_v3.json --variant V --threshold T --label meili   # test set, once

Both ways go through the same front door as production: `clean_query` (pasted hotel-site
titles and URLs) and the out-of-region rule (Niseko, Nozawa, ...). Meilisearch replaces only
`rank()`. Meilisearch shows a page when any document matches, so an absent place gets an empty
page only when the best ranking score is under the threshold (`rankingScoreThreshold`).
"""

import argparse
import contextlib
import json
import math
import statistics
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from hakuba_api.common import Coord, km
from hakuba_api.places.index import Entry, normalize
from hakuba_api.places.query import clean_query
from hakuba_api.places.rerank import is_out_of_scope
from hakuba_api.places.suggest import load_index, suggest

ROOT = Path(__file__).parents[2]
EVALS = ROOT / "evals"
OUT = ROOT / "out" / "meili"
URL = "http://127.0.0.1:7700"
NEAR = Coord(lat=36.70, lng=137.86)
K = 5
EXPECT_M = 150
THRESHOLDS = tuple(round(0.05 * i, 2) for i in range(0, 20))  # 0 (no threshold) … 0.95
SEARCHABLE = ["name", "name_ja", "aliases", "readings"]  # attribute order is a ranking rule

# What changes between variants. "plain": the text as it is. "norm": the production
# normalize() on both sides (NFKC, case fold, katakana → hiragana), so the index and the
# query agree on kana. "jpn": "norm", and the Japanese tokenizer forced for every field and
# query (Meilisearch otherwise guesses the script, and reads kanji-only text as Chinese).
VARIANTS = ("plain", "norm", "jpn")
# Which query words Meilisearch drops when no place has them all: "last" (its default) drops
# from the end, "frequency" drops the most common word first ("hakuba" before "jigatake").
STRATEGY = "last"


# ---- the rule of hakuba_search.evaluate.matches, copied so this runs without the models


def matches(case: dict[str, Any], p: Entry) -> bool:
    if "id_prefix" in case:
        return any(p.id.startswith(x) for x in case["id_prefix"])
    if "detail_any" in case:
        return any(x in (p.detail or "") for x in case["detail_any"])
    if "expect" in case:
        return any(
            km(p.coord, Coord(lat=x[0], lng=x[1])) * 1000 <= EXPECT_M for x in case["expect"]
        )
    if "kind" in case:
        return p.kind == case["kind"]
    names = p.name + " " + (p.name_ja or "")
    return any(x in names for x in case["name_any"])


def outcome(case: dict[str, Any], results: list[Entry]) -> bool:
    """Right answer: a target in the top 5, or an empty page for a place that isn't there."""
    if case.get("absent"):
        return not results
    return any(matches(case, p) for p in results[:K])


def mean_se(xs: list[float]) -> tuple[float, float]:
    n = len(xs)
    return statistics.fmean(xs), statistics.stdev(xs) / math.sqrt(n) if n > 1 else 0.0


def paired_diff(base: list[bool], new: list[bool]) -> tuple[float, float]:
    return mean_se([int(b) - int(a) for a, b in zip(base, new, strict=True)])


# ---- Meilisearch over HTTP (stdlib only)


def call(method: str, path: str, body: Any = None) -> Any:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        URL + path, data=data, method=method, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read() or b"null")


def wait(task: dict[str, Any]) -> None:
    while (t := call("GET", f"/tasks/{task['taskUid']}"))["status"] in ("enqueued", "processing"):
        time.sleep(0.05)
    if t["status"] != "succeeded":
        raise RuntimeError(t)


def text(s: str, variant: str) -> str:
    return s if variant == "plain" else normalize(s)


def build(entries: list[Entry], variant: str) -> str:
    uid = f"places_{variant}"
    with contextlib.suppress(urllib.error.HTTPError, RuntimeError):  # no index yet
        wait(call("DELETE", f"/indexes/{uid}"))
    wait(call("POST", "/indexes", {"uid": uid, "primaryKey": "pk"}))
    settings: dict[str, Any] = {"searchableAttributes": SEARCHABLE}
    if variant == "jpn":
        settings["localizedAttributes"] = [{"attributePatterns": SEARCHABLE, "locales": ["jpn"]}]
    wait(call("PATCH", f"/indexes/{uid}/settings", settings))
    docs = [
        {
            "pk": i,
            "name": text(e.name, variant),
            "name_ja": text(e.name_ja or "", variant),
            "aliases": [text(a, variant) for a in e.aliases],
            "readings": [text(r, variant) for r in e.readings],
        }
        for i, e in enumerate(entries)
    ]
    wait(call("POST", f"/indexes/{uid}/documents", docs))
    return uid


def meili_search(uid: str, variant: str, q: str, limit: int) -> list[tuple[int, float]]:
    q = clean_query(q)  # the same front door as production suggest()
    if is_out_of_scope(q):
        return []
    body: dict[str, Any] = {
        "q": text(q, variant),
        "limit": limit,
        "showRankingScore": True,
        "matchingStrategy": STRATEGY,
    }
    if variant == "jpn":
        body["locales"] = ["jpn"]
    res = call("POST", f"/indexes/{uid}/search", body)
    return [(h["pk"], h["_rankingScore"]) for h in res["hits"]]


def run(cases_file: str, variants: list[str]) -> dict[str, Any]:
    """Every method's ranked ids for every case, once; thresholds then cost nothing."""
    entries = load_index()
    if "blind" in cases_file:  # this file also runs alone, without the package
        raise SystemExit("a sealed set: only hakuba_search.gate may score it")
    cases = json.loads((EVALS / cases_file).read_text())["cases"]
    rows: dict[str, Any] = {"cases": cases, "lexical": [], "lexical_ms": []}
    for c in cases:
        start = time.perf_counter()
        rows["lexical"].append(
            [e for e in suggest(c["q"], NEAR, K, use_photon=False)]  # production lexical
        )
        rows["lexical_ms"].append((time.perf_counter() - start) * 1000)
    for v in variants:
        uid = build(entries, v)
        hits, ms = [], []
        for c in cases:
            start = time.perf_counter()
            hits.append(meili_search(uid, v, c["q"], K))
            ms.append((time.perf_counter() - start) * 1000)
        rows[v] = hits
        rows[f"{v}_ms"] = ms
    rows["entries"] = entries
    return rows


def at_threshold(hits: list[tuple[int, float]], entries: list[Entry], t: float) -> list[Entry]:
    return [entries[pk] for pk, s in hits if s >= t]


def summary(oks: list[bool], cases: list[dict[str, Any]]) -> dict[str, Any]:
    present = [o for o, c in zip(oks, cases, strict=True) if not c.get("absent")]
    absent = [o for o, c in zip(oks, cases, strict=True) if c.get("absent")]
    acc, acc_se = mean_se([float(o) for o in oks])
    hit5, hit5_se = mean_se([float(o) for o in present])
    return {
        "hit5": f"{sum(present)}/{len(present)} ({hit5:.3f} ± {hit5_se:.3f})",
        "absent_ok": f"{sum(absent)}/{len(absent)}",
        "all_correct": f"{sum(oks)}/{len(oks)} ({acc:.3f} ± {acc_se:.3f})",
        "_hit": sum(present),
        "_absent": sum(absent),
    }


def lexical_oks(rows: dict[str, Any]) -> list[bool]:
    index = {e.id: e for e in rows["entries"]}
    return [
        outcome(c, [index[s.id] for s in page])
        for c, page in zip(rows["cases"], rows["lexical"], strict=True)
    ]


def meili_oks(rows: dict[str, Any], v: str, t: float) -> list[bool]:
    return [
        outcome(c, at_threshold(h, rows["entries"], t))
        for c, h in zip(rows["cases"], rows[v], strict=True)
    ]


def p50_p95(ms: list[float]) -> str:
    return f"{statistics.median(ms):.1f} / {statistics.quantiles(ms, n=20)[-1]:.1f} ms"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--cases", default="eval_dev.json")
    p.add_argument("--tune", action="store_true")
    p.add_argument("--variant", choices=VARIANTS, default="norm")
    p.add_argument("--threshold", type=float, default=0.0)
    p.add_argument("--label", default="meili")
    p.add_argument("--strategy", choices=("last", "frequency", "all"), default="last")
    args = p.parse_args()
    global STRATEGY
    STRATEGY = args.strategy
    variants = list(VARIANTS) if args.tune else [args.variant]
    rows = run(args.cases, variants)
    cases = rows["cases"]
    lex = lexical_oks(rows)
    base = summary(lex, cases)
    print(f"entries={len(rows['entries'])} cases={args.cases}")
    print("lexical (production)", {k: v for k, v in base.items() if not k.startswith("_")})
    print("lexical time p50/p95", p50_p95(rows["lexical_ms"]))
    if args.tune:
        # rule of fusion_eval --tune: the best hit@5 that gives no more wrong answers for
        # absent places than production; ties go to the lower threshold (fewer settings)
        grid = []
        for v in variants:
            for t in THRESHOLDS:
                s = summary(meili_oks(rows, v, t), cases)
                print(f"  {v:5} t={t:.2f} hit5 {s['hit5']} absent {s['absent_ok']}")
                if s["_absent"] >= base["_absent"]:
                    grid.append((s["_hit"], -t, v, s))
        best = max(grid, key=lambda g: (g[0], g[1])) if grid else None
        print("best (keeps absent):", best and (best[2], -best[1], best[3]["hit5"]))
        return
    v, t = args.variant, args.threshold
    oks = meili_oks(rows, v, t)
    s = summary(oks, cases)
    print(f"meilisearch {v} t={t}", {k: x for k, x in s.items() if not k.startswith("_")})
    print("meilisearch time p50/p95", p50_p95(rows[f"{v}_ms"]))
    d, se = paired_diff(lex, oks)
    print(f"meilisearch − lexical, paired over {len(cases)}: {d:+.3f} ± {se:.3f}")
    qs = [c["q"] for c in cases]
    print("gained:", [q for q, a, b in zip(qs, lex, oks, strict=True) if b and not a])
    print("lost:  ", [q for q, a, b in zip(qs, lex, oks, strict=True) if a and not b])
    print("lexical wrong:", [q for q, a in zip(qs, lex, strict=True) if not a])
    print("meili wrong:  ", [q for q, b in zip(qs, oks, strict=True) if not b])
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{args.label}-{Path(args.cases).stem}.json"
    out.write_text(
        json.dumps(
            {"queries": qs, "lexical": lex, "meili": oks, "variant": v, "threshold": t},
            ensure_ascii=False,
        )
    )
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
