"""Production lexical search vs RRF hybrid search, on one data snapshot.

Run once per snapshot (the index is read from HAKUBA_DATA_DIR, or data/):
  uv run python -m hakuba_search.fusion_eval --tune --scorer cross  # k and floors, eval_dev
  uv run python -m hakuba_search.fusion_eval --cases eval_test_v3.json --scorer cross \
      --k K --floor F --answer-floor A --label new
Each run writes per-query outcomes to out/fusion/<label>-<cases>.json (gitignored), so
`--compare A B` can pair any two runs on the same queries. Experiment write-up:
docs/experiments/2026-12-09-latest-data-and-rrf.md.
"""

import argparse
import json
import os
import statistics
import time
from pathlib import Path
from typing import Any

from hakuba_api.places.query_clean import clean_query
from hakuba_api.places.rerank import is_out_of_scope
from hakuba_api.places.suggest import load_index, suggest

from hakuba_search.embed import BASE_MODEL, Embedder
from hakuba_search.evaluate import EVALS, NEAR, K, hit_at, mean_se, paired_diff
from hakuba_search.fusion import fuse
from hakuba_search.reranker import CrossEncoderWrapper, HybridSearcher, PlattCalibrator

OUT = Path(__file__).parents[2] / "out" / "fusion"
DEPTH = 20  # candidates each ranking contributes to the fusion
KS = (5.0, 10.0, 30.0, 60.0)  # 60 is the RRF paper's default
COSINES = tuple(round(0.80 + 0.01 * i, 2) for i in range(16))  # 0.80 … 0.95
PROBS = tuple(round(0.05 * i, 2) for i in range(1, 20))  # 0.05 … 0.95, calibrated P(match)
FLOORS = COSINES


def candidates(cases: list[dict[str, Any]], emb: Embedder | HybridSearcher) -> list[dict[str, Any]]:
    """Both rankings for every case, computed once so the grid search costs nothing."""
    rows = []
    for c in cases:
        start = time.perf_counter()
        lexical = [s.id for s in suggest(c["q"], NEAR, DEPTH, use_photon=False)]
        lex_ms = (time.perf_counter() - start) * 1000
        start = time.perf_counter()
        # production's scope guard (Niseko, Nozawa, ...) runs before any search
        dense = [] if is_out_of_scope(clean_query(c["q"])) else emb.search(c["q"], DEPTH, 0.0)
        rows.append(
            {
                "case": c,
                "lexical": lexical,
                "dense": dense,
                "lex_ms": lex_ms,
                "dense_ms": (time.perf_counter() - start) * 1000,
            }
        )
    return rows


def outcome(case: dict[str, Any], ids: list[str], index: dict[str, Any]) -> bool:
    """Right answer: a target in the top 5, or an empty page for a place that isn't there."""
    if case.get("absent"):
        return not ids
    return hit_at(case, [index[i] for i in ids], K)


def score(
    rows: list[dict[str, Any]],
    index: dict[str, Any],
    k: float | None,
    floor: float = 0.0,
    answer_floor: float = 0.0,
) -> list[bool]:
    out = []
    for r in rows:
        ids = r["lexical"] if k is None else fuse(r["lexical"], r["dense"], k, floor, answer_floor)
        out.append(outcome(r["case"], ids[:K], index))
    return out


def summary(oks: list[bool], cases: list[dict[str, Any]]) -> dict[str, Any]:
    present = [o for o, c in zip(oks, cases, strict=True) if not c.get("absent")]
    absent = [o for o, c in zip(oks, cases, strict=True) if c.get("absent")]
    acc, acc_se = mean_se([float(o) for o in oks])
    hit5, hit5_se = mean_se([float(o) for o in present])
    return {
        "n": len(oks),
        "accuracy": acc,
        "accuracy_se": acc_se,
        "hit5": hit5,
        "hit5_se": hit5_se,
        "present_n": len(present),
        "absent_ok": sum(absent),
        "absent_n": len(absent),
    }


def compare(a_file: Path, b_file: Path) -> None:
    a, b = json.loads(a_file.read_text()), json.loads(b_file.read_text())
    pairs = [("lexical", "lexical"), ("lexical", "fused"), ("fused", "fused")]
    assert a["queries"] == b["queries"], "runs must use the same cases"
    for ka, kb in pairs:
        d, se = paired_diff(a[ka], b[kb])
        gained = [q for q, x, y in zip(a["queries"], a[ka], b[kb], strict=True) if y and not x]
        lost = [q for q, x, y in zip(a["queries"], a[ka], b[kb], strict=True) if x and not y]
        print(
            f"{a_file.stem}:{ka} → {b_file.stem}:{kb}: {d:+.3f} ± {se:.3f} "
            f"(gained {gained}, lost {lost})"
        )


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--cases", default="eval_dev.json")
    p.add_argument("--label", required=False)
    p.add_argument("--tune", action="store_true")
    p.add_argument("--k", type=float, default=60.0)
    p.add_argument("--floor", type=float, default=0.88)
    p.add_argument("--answer-floor", type=float, default=0.93)
    p.add_argument("--compare", nargs=2, type=Path)
    p.add_argument(
        "--scorer",
        choices=("cosine", "cross"),
        default="cosine",
        help="cross: rescore the embedding candidates with v1.9's cross-encoder + Platt",
    )
    args = p.parse_args()
    if args.compare:
        compare(*args.compare)
        return
    entries = load_index()
    index = {e.id: e for e in entries}
    cases = json.loads((EVALS / args.cases).read_text())["cases"]
    global FLOORS
    emb: Embedder | HybridSearcher = Embedder(entries, BASE_MODEL)
    if args.scorer == "cross":  # v1.9's Platt fit on eval_dev, as in evaluate.py
        emb = HybridSearcher(
            entries, emb, CrossEncoderWrapper(), PlattCalibrator(0.224, -2.545), recall_k=DEPTH
        )
        FLOORS = PROBS
    rows = candidates(cases, emb)
    lexical = score(rows, index, None)
    print(
        f"data={os.environ.get('HAKUBA_DATA_DIR', 'data/')} entries={len(entries)} "
        f"cases={args.cases}"
    )
    print("lexical (production)", summary(lexical, cases))
    if args.tune:
        # rule: the highest hit@5 that loses no absent case (a wrong hotel for a missing one
        # is the worst answer, SPEC v1.3); ties go to the higher floors (fewer guesses)
        base = summary(lexical, cases)
        grid = []
        for k in KS:
            for f in FLOORS:
                for af in (x for x in FLOORS if x >= f):
                    s = summary(score(rows, index, k, f, af), cases)
                    if s["absent_ok"] >= base["absent_ok"]:
                        grid.append((s["hit5"], af, f, -k, s))
        for hit5, af, f, neg_k, s in sorted(grid, reverse=True)[:8]:
            print(
                f"k={-neg_k:g} floor={f:.2f} answer_floor={af:.2f}: hit5 {hit5:.3f} "
                f"absent {s['absent_ok']}/{s['absent_n']}"
            )
        return
    fused = score(rows, index, args.k, args.floor, args.answer_floor)
    print(
        f"fused k={args.k:g} floor={args.floor} answer_floor={args.answer_floor}",
        summary(fused, cases),
    )
    d, se = paired_diff(lexical, fused)
    print(f"fused − lexical, paired: {d:+.3f} ± {se:.3f}")
    lex_ms = [r["lex_ms"] for r in rows]
    fused_ms = [r["lex_ms"] + r["dense_ms"] for r in rows]
    for name, ms in (("lexical", lex_ms), ("fused", fused_ms)):
        print(
            f"{name} ms p50 {statistics.median(ms):.1f} p95 "
            f"{statistics.quantiles(ms, n=20)[-1]:.1f}"
        )
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{args.label}-{Path(args.cases).stem}.json"
    out.write_text(
        json.dumps(
            {
                "queries": [c["q"] for c in cases],
                "lexical": lexical,
                "fused": fused,
                "k": args.k,
                "floor": args.floor,
                "answer_floor": args.answer_floor,
            }
        )
    )
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
