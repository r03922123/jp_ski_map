"""Meilisearch vs BGE-M3 vs their hybrids on the v4 place-search sets (experiment, not production).

Run from ml/search with a local Meilisearch on :7700:
  python meili_bge.py tune  eval_dev_v4.json  OUTDIR   # grid on dev, writes OUTDIR/chosen.json
  python meili_bge.py score eval_test_v4.json OUTDIR   # collect, score the chosen configs once

Every method gets the production front door (clean_query, out-of-region rule). BGE-M3 is the
local open weights in fp32, the same model that made the Worker's place vectors.
"""

import contextlib
import json
import math
import statistics
import sys
import time
import urllib.error
from pathlib import Path
from typing import Any

import numpy as np
from hakuba_api.places import cascade as semantic
from hakuba_api.places.query import clean_query
from hakuba_api.places.rerank import is_out_of_scope
from hakuba_api.places.suggest import load_index, suggest

from hakuba_search import meili_eval as me
from hakuba_search.embed import Embedder

MODE, CASES, OUT = sys.argv[1], sys.argv[2], Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
DEPTH = 20
RATIOS = tuple(round(0.1 * i, 1) for i in range(1, 10))
TS = tuple(round(0.05 * i, 2) for i in range(20))  # Meilisearch ranking-score thresholds
FS = tuple(round(0.30 + 0.02 * i, 2) for i in range(26))  # BGE cosine cutoffs 0.30 … 0.80
RRF_K = (10, 60)
UID = "places_bge"


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    p, d = k / n, 1 + z * z / n
    c, h = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return round(max(0, c - h), 3), round(min(1, c + h), 3)


def build(entries, matrix) -> None:
    with contextlib.suppress(urllib.error.HTTPError, RuntimeError):
        me.wait(me.call("DELETE", f"/indexes/{UID}"))
    me.wait(me.call("POST", "/indexes", {"uid": UID, "primaryKey": "pk"}))
    me.wait(
        me.call(
            "PATCH",
            f"/indexes/{UID}/settings",
            {
                "searchableAttributes": me.SEARCHABLE,
                "embedders": {
                    "bge": {"source": "userProvided", "dimensions": int(matrix.shape[1])}
                },
            },
        )
    )
    docs = [
        {
            "pk": i,
            "name": me.text(e.name, "norm"),
            "name_ja": me.text(e.name_ja or "", "norm"),
            "aliases": [me.text(a, "norm") for a in e.aliases],
            "readings": [me.text(r, "norm") for r in e.readings],
            "_vectors": {"bge": [round(float(x), 6) for x in matrix[i]]},
        }
        for i, e in enumerate(entries)
    ]
    for s in range(0, len(docs), 200):
        me.wait(me.call("POST", f"/indexes/{UID}/documents", docs[s : s + 200]))


def collect() -> dict[str, Any]:
    entries = load_index()
    emb = Embedder(entries, "BAAI/bge-m3")
    build(entries, emb.matrix)
    semantic.semantic_hits = lambda q, k: []  # lexical reference = production with semantic off
    cases = json.loads((me.EVALS / CASES).read_text())["cases"]
    rows = []
    for c in cases:
        r: dict[str, Any] = {"q": c["q"]}
        t = time.perf_counter()
        r["lexical"] = [s.id for s in suggest(c["q"], me.NEAR, me.K, use_photon=False)]
        r["lexical_ms"] = (time.perf_counter() - t) * 1000
        q = clean_query(c["q"])
        if is_out_of_scope(q):
            r.update(meili=[], bge=[], native={}, meili_ms=0.0, embed_ms=0.0, native_ms={})
            rows.append(r)
            continue
        t = time.perf_counter()
        res = me.call(
            "POST",
            f"/indexes/{UID}/search",
            {
                "q": me.text(q, "norm"),
                "limit": DEPTH,
                "showRankingScore": True,
                "matchingStrategy": "last",
            },
        )
        r["meili_ms"] = (time.perf_counter() - t) * 1000
        r["meili"] = [(entries[h["pk"]].id, h["_rankingScore"]) for h in res["hits"]]
        t = time.perf_counter()
        qv = emb.model.encode([q], normalize_embeddings=True, convert_to_numpy=True)[0]
        scores = emb.matrix @ qv
        top = np.argsort(-scores)[:DEPTH]
        r["embed_ms"] = (time.perf_counter() - t) * 1000
        r["bge"] = [(emb.ids[i], float(scores[i])) for i in top]
        r["native"], r["native_ms"] = {}, {}
        for ratio in RATIOS:
            t = time.perf_counter()
            res = me.call(
                "POST",
                f"/indexes/{UID}/search",
                {
                    "q": me.text(q, "norm"),
                    "vector": [float(x) for x in qv],
                    "limit": me.K,
                    "hybrid": {"embedder": "bge", "semanticRatio": ratio},
                    "showRankingScore": True,
                    "matchingStrategy": "last",
                },
            )
            r["native_ms"][str(ratio)] = (time.perf_counter() - t) * 1000
            r["native"][str(ratio)] = [
                (entries[h["pk"]].id, h["_rankingScore"]) for h in res["hits"]
            ]
        rows.append(r)
    return {"cases": cases, "rows": rows, "index": {e.id: e for e in entries}}


# ---- configs: each maps one row to a page of entry ids


def page(cfg: dict[str, Any], r: dict[str, Any]) -> list[str]:
    m = cfg["method"]
    if m == "lexical":
        return r["lexical"]
    if m == "meili":
        return [i for i, s in r["meili"] if s >= cfg["t"]][: me.K]
    if m == "bge":
        return [i for i, s in r["bge"] if s >= cfg["f"]][: me.K]
    if m == "native":
        return [i for i, s in r["native"].get(str(cfg["ratio"]), []) if s >= cfg["t"]][: me.K]
    a = [i for i, s in r["meili"] if s >= cfg["t"]]
    b = [i for i, s in r["bge"] if s >= cfg["f"]]
    if m == "fill":  # Meilisearch first, BGE-M3 only in empty slots (production's shape)
        return list(dict.fromkeys(a[: me.K] + b))[: me.K]
    score: dict[str, float] = {}
    for lst in (a, b):  # rrf
        for rank, i in enumerate(lst):
            score[i] = score.get(i, 0.0) + 1 / (cfg["k"] + rank + 1)
    return sorted(score, key=lambda i: -score[i])[: me.K]


def oks(cfg, data) -> list[bool]:
    idx = data["index"]
    return [
        me.outcome(c, [idx[i] for i in page(cfg, r)])
        for c, r in zip(data["cases"], data["rows"], strict=True)
    ]


def stats(o: list[bool], cases) -> dict[str, Any]:
    pres = [x for x, c in zip(o, cases, strict=True) if not c.get("absent")]
    ab = [x for x, c in zip(o, cases, strict=True) if c.get("absent")]
    return {
        "hit5": sum(pres),
        "n": len(pres),
        "absent": sum(ab),
        "absent_n": len(ab),
        "all": sum(o),
        "all_n": len(o),
    }


def grid() -> dict[str, list[dict[str, Any]]]:
    return {
        "meili": [{"method": "meili", "t": t} for t in TS],
        "bge": [{"method": "bge", "f": f} for f in FS],
        "native": [{"method": "native", "ratio": r, "t": t} for r in RATIOS for t in TS],
        "rrf": [{"method": "rrf", "t": t, "f": f, "k": k} for t in TS for f in FS for k in RRF_K],
        "fill": [{"method": "fill", "t": t, "f": f} for t in TS for f in FS],
    }


def strictness(cfg) -> tuple:  # ties go to fewer results: higher thresholds
    return (cfg.get("t", 0), cfg.get("f", 0), -cfg.get("k", 0))


def latency(cfg, data) -> list[float]:
    m, out = cfg["method"], []
    for r in data["rows"]:
        if m == "lexical":
            out.append(r["lexical_ms"])
        elif m == "meili":
            out.append(r["meili_ms"])
        elif m == "bge":
            out.append(r["embed_ms"])
        elif m == "native":
            out.append(r["embed_ms"] + r["native_ms"].get(str(cfg["ratio"]), 0.0))
        else:  # two calls in parallel: the slower one
            out.append(max(r["meili_ms"], r["embed_ms"]))
    return out


def p50_p95(ms: list[float]) -> list[float]:
    return [round(statistics.median(ms), 1), round(statistics.quantiles(ms, n=20)[-1], 1)]


def main() -> None:
    data = collect()
    cases = data["cases"]
    (OUT / f"raw-{Path(CASES).stem}.json").write_text(
        json.dumps({"rows": data["rows"]}, ensure_ascii=False)
    )
    lex = oks({"method": "lexical"}, data)
    floor = stats(lex, cases)["absent"]
    if MODE == "tune":
        # rule: the best hit@5 that gets no more absent places wrong than production lexical on
        # dev (SPEC v1.3: a wrong place for a missing one is the worst answer); if nothing keeps
        # that floor, the most right answers overall. Ties: the stricter config.
        chosen, report = {}, {"absent_floor": floor}
        for name, cfgs in grid().items():
            scored = [(c, stats(oks(c, data), cases)) for c in cfgs]
            keep = [x for x in scored if x[1]["absent"] >= floor]
            rule = "hit5 with absent >= floor" if keep else "most right overall (floor unreachable)"
            pool = keep or scored
            key = (
                (lambda x: (x[1]["hit5"], strictness(x[0])))
                if keep
                else (lambda x: (x[1]["all"], strictness(x[0])))
            )
            best = max(pool, key=key)
            chosen[name] = best[0]
            report[name] = {"cfg": best[0], "rule": rule, **best[1]}
        (OUT / "chosen.json").write_text(json.dumps(chosen, indent=1))
        print(json.dumps(report, ensure_ascii=False, indent=1))
    else:
        chosen = json.loads((OUT / "chosen.json").read_text())
    configs = {"lexical (reference)": {"method": "lexical"}, **chosen}
    res = {name: oks(c, data) for name, c in configs.items()}
    present = [not c.get("absent") for c in cases]
    table = {}
    for name, o in res.items():
        s = stats(o, cases)
        table[name] = {
            "cfg": configs[name],
            "hit5": f"{s['hit5']}/{s['n']}",
            "hit5_ci95": wilson(s["hit5"], s["n"]),
            "absent": f"{s['absent']}/{s['absent_n']}",
            "absent_ci95": wilson(s["absent"], s["absent_n"]),
            "all": f"{s['all']}/{s['all_n']}",
            "all_ci95": wilson(s["all"], s["all_n"]),
            "p50_p95_ms": p50_p95(latency(configs[name], data)),
            "wrong": [c["q"] for c, x in zip(cases, o, strict=True) if not x],
        }
    pairs = {}
    for base in ("meili", "lexical (reference)"):
        for name, o in res.items():
            if name == base:
                continue
            b = res[base]
            diff_all = me.paired_diff(b, o)
            diff_hit = me.paired_diff(
                [x for x, p in zip(b, present, strict=True) if p],
                [x for x, p in zip(o, present, strict=True) if p],
            )
            pairs[f"{name} − {base}"] = {
                "all_100": [round(diff_all[0], 3), round(diff_all[1], 3)],
                "hit5_80": [round(diff_hit[0], 3), round(diff_hit[1], 3)],
                "gained": [c["q"] for c, x, y in zip(cases, b, o, strict=True) if y and not x],
                "lost": [c["q"] for c, x, y in zip(cases, b, o, strict=True) if x and not y],
            }
    out = {"cases": CASES, "table": table, "paired": pairs}
    (OUT / f"result-{Path(CASES).stem}.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=1)
    )
    print(
        json.dumps(
            {
                k: {x: v[x] for x in ("cfg", "hit5", "hit5_ci95", "absent", "all", "p50_p95_ms")}
                for k, v in table.items()
            },
            ensure_ascii=False,
            indent=1,
        )
    )
    print(json.dumps({k: v["all_100"] + v["hit5_80"] for k, v in pairs.items()}, indent=1))


if __name__ == "__main__":
    main()
