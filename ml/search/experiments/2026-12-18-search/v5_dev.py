"""Search pre-processing fixes on dev v5 only (experiment; no production code changes).

Run from ml/search with a local Meilisearch on :7700:
  python v5_dev.py OUTDIR
Writes OUTDIR/raw-dev-v5.json (all candidates), OUTDIR/report-dev-v5.json and prints a summary.
Every method gets the production front door (clean_query, out-of-region rule).
"""

import contextlib
import json
import math
import statistics
import sys
import time
import urllib.error
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
from hakuba_api.places import cascade as semantic
from hakuba_api.places.index import names_a_place, normalize
from hakuba_api.places.query import clean_query
from hakuba_api.places.rerank import HIGH_CONFIDENCE_SEMANTIC, is_out_of_scope
from hakuba_api.places.suggest import load_index, suggest
from sentence_transformers import SentenceTransformer

from hakuba_search import meili_eval as me
from hakuba_search.embed import entry_text

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
CASES = "eval_dev_v5.json"
SCRATCH = Path(__file__).parent
K, DEPTH = 5, 20
TS = tuple(round(0.05 * i, 2) for i in range(20))  # Meilisearch ranking-score cutoffs
AS = tuple(round(0.30 + 0.02 * i, 2) for i in range(31))  # BGE absolute cosine 0.30 … 0.90
GS = (0.0, 0.01, 0.02, 0.03, 0.05, 0.07, 0.10, 0.15)  # BGE top-1 minus top-2 gap

# ---- Chinese / Japanese character folding: everything to Simplified Chinese
HANS = json.loads((SCRATCH / "hant2hans.json").read_text())["map"]  # macOS ICU Hant-Hans
SHINJITAI = dict(
    zip(  # Japanese forms ICU leaves alone, to their Simplified form
        "沢駅乗桜竜楽栄広浜気鉄帰荘県図売読歩渓険検関伝円塩湾様恵薬両辺滝峡斎発単巣鶏舘嶽黒",
        "泽驿乘樱龙乐荣广滨气铁归庄县图卖读步溪险检关传圆盐湾样惠药两边泷峡斋发单巢鸡馆岳黑",
        strict=True,
    )
)
FOLD = {**HANS, **SHINJITAI}
# hotel words to the Japanese one, after normalize() (katakana → hiragana)
TERMS = (("酒店", "ほてる"), ("饭店", "ほてる"), ("宾馆", "ほてる"))


def cjk(s: str) -> str:
    s = "".join(FOLD.get(ch, ch) for ch in normalize(s))
    for a, b in TERMS:
        s = s.replace(a, b)
    return s


def mtext(s: str, variant: str) -> str:
    return cjk(s) if variant.startswith("cjk") else normalize(s)


MEILI_VARIANTS = ("norm", "norm+typo4", "cjk", "cjk+typo4")


def build(entries, variant: str) -> str:
    uid = "v5_" + variant.replace("+", "_")
    with contextlib.suppress(urllib.error.HTTPError, RuntimeError):
        me.wait(me.call("DELETE", f"/indexes/{uid}"))
    me.wait(me.call("POST", "/indexes", {"uid": uid, "primaryKey": "pk"}))
    settings: dict[str, Any] = {"searchableAttributes": me.SEARCHABLE}
    if variant.endswith("typo4"):  # production lexical: 1 typo from 4 letters, 2 from 8
        settings["typoTolerance"] = {"minWordSizeForTypos": {"oneTypo": 4, "twoTypos": 8}}
    me.wait(me.call("PATCH", f"/indexes/{uid}/settings", settings))
    docs = [
        {
            "pk": i,
            "name": mtext(e.name, variant),
            "name_ja": mtext(e.name_ja or "", variant),
            "aliases": [mtext(a, variant) for a in e.aliases],
            "readings": [mtext(r, variant) for r in e.readings],
        }
        for i, e in enumerate(entries)
    ]
    me.wait(me.call("POST", f"/indexes/{uid}/documents", docs))
    return uid


def wilson(k: int, n: int, z: float = 1.96) -> list[float]:
    if n == 0:
        return [0.0, 1.0]
    p, d = k / n, 1 + z * z / n
    c, h = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0, c - h), 3), round(min(1, c + h), 3)]


def collect(entries, cases) -> list[dict[str, Any]]:
    semantic.semantic_hits = lambda q, k: []  # lexical reference = production with semantic off
    uids = {v: build(entries, v) for v in MEILI_VARIANTS}
    model = SentenceTransformer("BAAI/bge-m3")

    def enc(xs):
        return model.encode(xs, normalize_embeddings=True, batch_size=64, convert_to_numpy=True)

    ids = [e.id for e in entries]
    # three place representations
    rep_vecs: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    rep_vecs["single+detail"] = (enc([entry_text(e) for e in entries]), np.arange(len(entries)))
    nodetail = [
        " | ".join(dict.fromkeys(p for p in [e.name, e.name_ja or "", *e.aliases] if p))
        for e in entries
    ]
    rep_vecs["single-detail"] = (enc(nodetail), np.arange(len(entries)))
    texts, owner = [], []
    for i, e in enumerate(entries):
        for t in dict.fromkeys(p for p in [e.name, e.name_ja or "", *e.readings, *e.aliases] if p):
            texts.append(t)
            owner.append(i)
    rep_vecs["multi"] = (enc(texts), np.array(owner))
    print(f"vectors: multi {len(texts)} for {len(entries)} places")
    rows = []
    for c in cases:
        r: dict[str, Any] = {"q": c["q"]}
        t = time.perf_counter()
        r["lexical"] = [s.id for s in suggest(c["q"], me.NEAR, K, use_photon=False)]
        r["lexical_ms"] = (time.perf_counter() - t) * 1000
        q = clean_query(c["q"])
        r["oos"] = is_out_of_scope(q)
        r["meili"], r["meili_ms"], r["bge"] = {}, {}, {}
        if r["oos"]:
            r["embed_ms"] = 0.0
            rows.append(r)
            continue
        for v, uid in uids.items():
            t = time.perf_counter()
            res = me.call(
                "POST",
                f"/indexes/{uid}/search",
                {
                    "q": mtext(q, v),
                    "limit": DEPTH,
                    "showRankingScore": True,
                    "matchingStrategy": "last",
                },
            )
            r["meili_ms"][v] = (time.perf_counter() - t) * 1000
            r["meili"][v] = [(ids[h["pk"]], h["_rankingScore"]) for h in res["hits"]]
        t = time.perf_counter()
        qv = enc([q])[0]
        r["embed_ms"] = (time.perf_counter() - t) * 1000
        for rep, (mat, own) in rep_vecs.items():
            s = mat @ qv
            best = np.full(len(entries), -1.0)
            np.maximum.at(best, own, s)  # a place's score = its best vector
            top = np.argsort(-best)[:DEPTH]
            r["bge"][rep] = [(ids[i], float(best[i])) for i in top]
        rows.append(r)
    return rows


# ---- pages


def meili_list(r, v, t):
    return [i for i, s in r["meili"].get(v, []) if s >= t]


def bge_list(r, rep, a, g):
    hits = r["bge"].get(rep, [])
    if not hits or hits[0][1] < a or (len(hits) > 1 and hits[0][1] - hits[1][1] < g):
        return []
    return [i for i, s in hits if s >= a]


def page(cfg, r) -> list[str]:
    m = cfg["method"]
    if m == "lexical":
        return r["lexical"]
    if m == "meili":
        return meili_list(r, cfg["v"], cfg["t"])[:K]
    if m == "bge":
        return bge_list(r, cfg["rep"], cfg["a"], cfg["g"])[:K]
    ml = meili_list(r, cfg["v"], cfg["t"])
    if m == "cascade":  # BGE only when Meilisearch's best score is under the trigger
        top = r["meili"].get(cfg["v"], [])
        if top and top[0][1] >= cfg["trig"] and ml:
            return ml[:K]
        return list(dict.fromkeys(ml + bge_list(r, cfg["rep"], cfg["a"], cfg["g"])))[:K]
    bl = bge_list(r, cfg["rep"], cfg["a"], cfg["g"])  # rrf
    sc: dict[str, float] = defaultdict(float)
    for lst, w in ((ml, 1.0), (bl, cfg["wb"])):
        for rank, i in enumerate(lst):
            sc[i] += w / (cfg["k"] + rank + 1)
    return sorted(sc, key=lambda i: -sc[i])[:K]


def oks(cfg, cases, rows, index) -> list[bool]:
    return [
        me.outcome(c, [index[i] for i in page(cfg, r)]) for c, r in zip(cases, rows, strict=True)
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


def strict_key(cfg) -> tuple:
    return tuple(cfg.get(x, 0) for x in ("t", "a", "g", "trig")) + (-cfg.get("k", 0),)


def choose(cfgs, cases, rows, index, floor):
    """Best hit@5 that keeps absent places at least at the floor; ties: the stricter config.
    If none keeps the floor: the most right answers overall."""
    scored = [(c, st(oks(c, cases, rows, index), cases)) for c in cfgs]
    keep = [x for x in scored if x[1]["absent"] >= floor]
    if keep:
        return max(keep, key=lambda x: (x[1]["hit5"], strict_key(x[0]))) + (
            "hit5, absent >= floor",
        )
    return max(scored, key=lambda x: (x[1]["all"], strict_key(x[0]))) + (
        "most right (floor unreachable)",
    )


def p50_p95(ms):
    return [round(statistics.median(ms), 1), round(statistics.quantiles(ms, n=20)[-1], 1)]


def latency(cfg, rows):
    m, out = cfg["method"], []
    for r in rows:
        mm = r["meili_ms"].get(cfg.get("v"), 0.0)
        out.append(
            {"lexical": r["lexical_ms"], "meili": mm, "bge": r["embed_ms"]}.get(
                m, max(mm, r["embed_ms"])
            )
        )
    return out


def quant(xs):
    if not xs:
        return None
    xs = sorted(xs)
    return {
        "n": len(xs),
        "min": round(xs[0], 3),
        "p10": round(xs[len(xs) // 10], 3),
        "p50": round(xs[len(xs) // 2], 3),
        "max": round(xs[-1], 3),
    }


def main() -> None:
    entries = load_index()
    index = {e.id: e for e in entries}
    cases = json.loads((me.EVALS / CASES).read_text())["cases"]
    rows = collect(entries, cases)
    (OUT / "raw-dev-v5.json").write_text(json.dumps(rows, ensure_ascii=False))
    lex_cfg = {"method": "lexical"}
    floor = st(oks(lex_cfg, cases, rows, index), cases)["absent"]
    rep: dict[str, Any] = {"absent_floor": floor, "fixes": {}}

    # 1. each fix on its own
    meili_best = None
    for v in MEILI_VARIANTS:
        c, s, rule = choose(
            [{"method": "meili", "v": v, "t": t} for t in TS], cases, rows, index, floor
        )
        rep["fixes"][f"meili {v}"] = {"cfg": c, **s, "rule": rule}
        if meili_best is None or (s["hit5"], s["absent"]) > meili_best[1]:
            meili_best = (c, (s["hit5"], s["absent"]))
    bge_best = None
    for r_ in ("single+detail", "single-detail", "multi"):
        for mode, grid in (
            ("absolute", [(a, 0.0) for a in AS]),
            ("gap", [(0.30, g) for g in GS[1:]] + [(0.0, g) for g in GS[1:]]),
            ("absolute+gap", [(a, g) for a in AS for g in GS]),
        ):
            c, s, rule = choose(
                [{"method": "bge", "rep": r_, "a": a, "g": g} for a, g in grid],
                cases,
                rows,
                index,
                floor,
            )
            rep["fixes"][f"bge {r_} {mode}"] = {"cfg": c, **s, "rule": rule}
            if bge_best is None or (s["hit5"], s["absent"]) > bge_best[1]:
                bge_best = (c, (s["hit5"], s["absent"]))
    mv, br = meili_best[0]["v"], bge_best[0]["rep"]

    # 2. combined methods on the best variant of each part
    a_grid, g_grid = AS[::2], (0.0, 0.02, 0.05, 0.10)
    cascade = [
        {"method": "cascade", "v": mv, "t": t, "trig": tr, "rep": br, "a": a, "g": g}
        for t in TS
        for tr in TS
        if tr >= t
        for a in a_grid
        for g in g_grid
    ]
    rrf = [
        {"method": "rrf", "v": mv, "t": t, "rep": br, "a": a, "g": g, "k": k, "wb": wb}
        for t in TS
        for a in a_grid
        for g in g_grid
        for k in (10, 30, 60)
        for wb in (0.5, 1.0, 2.0)
    ]
    final = {"lexical (reference)": lex_cfg, "meili": meili_best[0], "bge": bge_best[0]}
    for name, grid in (("cascade", cascade), ("rrf", rrf)):
        c, s, rule = choose(grid, cases, rows, index, floor)
        final[name] = c

    # 3. final table, slices, paired differences vs Meilisearch alone
    res = {n: oks(c, cases, rows, index) for n, c in final.items()}
    table = {}
    for n, o in res.items():
        s = st(o, cases)
        sl: dict[str, Any] = {}
        for key, fn in (
            ("lang", lambda c: c["lang"]),
            ("group", lambda c: c["group"]),
            ("doubt", lambda c: "doubt" if c.get("doubt") else "clean"),
        ):
            groups: dict[str, list[tuple[bool, bool]]] = defaultdict(list)
            for c, x in zip(cases, o, strict=True):
                groups[fn(c)].append((x, bool(c.get("absent"))))
            sl[key] = {
                g: {
                    "hit5": f"{sum(x for x, ab in v if not ab)}/{sum(not ab for _, ab in v)}",
                    "absent": f"{sum(x for x, ab in v if ab)}/{sum(ab for _, ab in v)}",
                }
                for g, v in sorted(groups.items())
            }
        table[n] = {
            "cfg": final[n],
            "hit5": f"{s['hit5']}/{s['n']}",
            "hit5_ci95": wilson(s["hit5"], s["n"]),
            "absent": f"{s['absent']}/{s['absent_n']}",
            "absent_ci95": wilson(s["absent"], s["absent_n"]),
            "all": f"{s['all']}/{len(cases)}",
            "p50_p95_ms": p50_p95(latency(final[n], rows)),
            "slices": sl,
            "wrong": [(c["q"], c["lang"]) for c, x in zip(cases, o, strict=True) if not x],
        }
    pres = [not c.get("absent") for c in cases]
    paired = {}
    for n, o in res.items():
        if n == "meili":
            continue
        b = res["meili"]
        for label, mask in (("all", [True] * len(cases)), ("hit5", pres)):
            d, se = me.paired_diff(
                [x for x, m in zip(b, mask, strict=True) if m],
                [x for x, m in zip(o, mask, strict=True) if m],
            )
            paired.setdefault(n, {})[label] = [
                round(d, 3),
                [round(d - 1.96 * se, 3), round(d + 1.96 * se, 3)],
            ]
        paired[n]["gained"] = [c["q"] for c, x, y in zip(cases, b, o, strict=True) if y and not x]
        paired[n]["lost"] = [c["q"] for c, x, y in zip(cases, b, o, strict=True) if x and not y]

    # 4. BGE score scale for cross-script hits (true target shares no word with the query)
    scale = {}
    for r_ in ("single+detail", "multi"):
        true_x, neg_x = [], []
        for c, r in zip(cases, rows, strict=True):
            if r["oos"]:
                continue
            hits = r["bge"][r_]
            if c.get("absent"):
                if hits:
                    neg_x.append(hits[0][1])
                continue
            if c["group"] not in ("lodging", "stop"):
                continue
            for i, s in hits:
                e = index[i]
                names = " ".join([e.name, *filter(None, [e.name_ja])])
                if names_a_place(c["q"], names):
                    continue
                (true_x if me.matches(c, e) else neg_x).append(s)
                if me.matches(c, e):
                    break
        best = max(
            (
                (sum(x >= th for x in true_x) - sum(x >= th for x in neg_x), th)
                for th in (round(0.40 + 0.01 * i, 2) for i in range(56))
            ),
            default=None,
        )
        scale[r_] = {
            "true_no_overlap": quant(true_x),
            "false_no_overlap": quant(neg_x),
            "true_over_092": sum(x >= HIGH_CONFIDENCE_SEMANTIC for x in true_x),
            "best_threshold(true-false)": best and best[1],
        }
    report = {**rep, "final": table, "paired_vs_meili": paired, "cross_script_scale": scale}
    (OUT / "report-dev-v5.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(
        json.dumps(
            {
                k: {x: v[x] for x in ("cfg", "hit5", "absent", "rule")}
                for k, v in rep["fixes"].items()
            },
            ensure_ascii=False,
            indent=0,
        )
    )
    print(
        json.dumps(
            {
                k: {x: v[x] for x in ("cfg", "hit5", "hit5_ci95", "absent", "all", "p50_p95_ms")}
                for k, v in table.items()
            },
            ensure_ascii=False,
            indent=0,
        )
    )
    print(json.dumps(paired, ensure_ascii=False, indent=0))
    print(json.dumps(scale, ensure_ascii=False, indent=0))


if __name__ == "__main__":
    main()
