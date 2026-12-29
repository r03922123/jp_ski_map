"""Compare lexical, semantic and hybrid search on the eval sets and the booking regression set.

Run: `uv run python -m hakuba_search.evaluate [--cases eval_test_v3.json]`
Every run is logged to the local MLflow store (`mlflow ui --backend-store-uri sqlite:///mlflow.db`).
"""

import argparse
import json
import math
import statistics
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from hakuba_api.common import Coord
from hakuba_api.places import cascade, eval_search
from hakuba_api.places.index import Entry
from hakuba_api.places.suggest import load_index, suggest

from hakuba_search import artefact, blindsets
from hakuba_search.cases import Place, hit_at
from hakuba_search.embed import BASE_MODEL, Embedder

EVALS = Path(__file__).parents[2] / "evals"
NEAR = Coord(lat=36.70, lng=137.86)
K = 5


def mean_se(xs: Sequence[float]) -> tuple[float, float]:
    """Mean and its standard error (sample sd / sqrt(n)); the error is 0 for a single item."""
    n = len(xs)
    return statistics.fmean(xs), statistics.stdev(xs) / math.sqrt(n) if n > 1 else 0.0


def paired_diff(base: Sequence[bool], new: Sequence[bool]) -> tuple[float, float]:
    """Mean of `new - base` per query and its standard error. Both modes ran the same
    queries, so what makes a query hard or easy for both cancels: when their hits go
    together (the usual case) the error is smaller than treating the two hit rates as
    separate samples, which counts that shared difficulty as noise twice."""
    return mean_se([int(b) - int(a) for a, b in zip(base, new, strict=True)])


def changed_queries(
    queries: Sequence[str], base: Sequence[bool], new: Sequence[bool]
) -> tuple[list[str], list[str]]:
    """Return (gained, lost) query strings between baseline and candidate hits."""
    gained = [q for q, a, b in zip(queries, base, new, strict=True) if b and not a]
    lost = [q for q, a, b in zip(queries, base, new, strict=True) if a and not b]
    return gained, lost


def searcher(
    mode: str, emb: Embedder | artefact.Reranker | None, min_score: float
) -> Callable[[str], list[Place]]:
    index: dict[str, Entry] = {e.id: e for e in load_index()}

    def by_meaning(q: str, k: int) -> list[tuple[str, float]]:
        assert emb is not None
        hits = emb.search(q, k, min_score) if isinstance(emb, Embedder) else emb.search(q, k)
        # one flat score, below HIGH_CONFIDENCE_SEMANTIC: every engine is measured by its order
        return [(h.id, 0.60) for h in hits]

    if mode == "semantic":
        return lambda q: [index[i] for i, _ in by_meaning(q, K)]
    cascade.semantic_hits = by_meaning if mode == "hybrid" else (lambda q, k: [])
    return lambda q: list(suggest(q, NEAR, K, use_photon=False))


def run(
    mode: str,
    emb: Embedder | artefact.Reranker | None,
    min_score: float,
    cases_file: Path,
) -> dict[str, Any]:
    blindsets.refuse_sealed(cases_file)
    search = searcher(mode, emb, min_score)
    cases = json.loads(cases_file.read_text())["cases"]
    present_cases = [c for c in cases if not c.get("absent")]
    absent_cases = [c for c in cases if c.get("absent")]
    rows, ms = [], []
    for case in present_cases:
        start = time.perf_counter()
        results = search(case["q"])
        ms.append((time.perf_counter() - start) * 1000)
        rows.append((case, hit_at(case, results, 1), hit_at(case, results, K), results[:1]))
    absent_misses: list[str] = []
    absent_ok = 0
    absent_rows: list[tuple[dict[str, Any], bool]] = []
    for case in absent_cases:
        start = time.perf_counter()
        results = search(case["q"])
        ms.append((time.perf_counter() - start) * 1000)
        absent_rows.append((case, not results))
        if not results:
            absent_ok += 1
        else:
            absent_misses.append(case["q"])
    hit5, hit5_se = mean_se([r[2] for r in rows])
    out: dict[str, Any] = {
        "n": len(rows),
        "hit1": sum(r[1] for r in rows) / len(rows),
        "hit5": hit5,
        "hit5_se": hit5_se,
        "hit5_count": sum(r[2] for r in rows),
        "hits5": [r[2] for r in rows],  # per query, for the paired comparison
        "present_queries": [r[0]["q"] for r in rows],
        "p50_ms": statistics.median(ms),
        "p95_ms": statistics.quantiles(ms, n=20)[-1],
    }
    if absent_cases:
        out["absent_n"] = len(absent_cases)
        out["absent_ok"] = absent_ok
        out["absent_misses"] = absent_misses
    for group in sorted({c["group"] for c in present_cases}):
        sub = [r for r in rows if r[0]["group"] == group]
        out[f"hit5_{group}"] = sum(r[2] for r in sub) / len(sub)
    # slices by language and by doubtful label: v5 cases carry `lang`, some carry `doubt`
    tags: dict[str, Callable[[dict[str, Any]], list[str]]] = {
        "lang": lambda c: [c["lang"]] if c.get("lang") else [],
        "doubt": lambda c: c.get("doubt", []),
    }
    for label, of in tags.items():
        for value in sorted({v for c in cases for v in of(c)}):
            sub = [r for r in rows if value in of(r[0])]
            if sub:
                out[f"hit5_{label}_{value}"] = sum(r[2] for r in sub) / len(sub)
                out[f"n_{label}_{value}"] = len(sub)
            oks = [ok for c, ok in absent_rows if value in of(c)]
            if oks:
                out[f"absent_ok_{label}_{value}"] = sum(oks) / len(oks)
    clean = [r for r in rows if not r[0].get("doubt")]
    if len(clean) < len(rows):
        out["hit5_clean"] = sum(r[2] for r in clean) / len(clean)
        out["n_clean"] = len(clean)
    if mode != "semantic":  # the regression set goes through suggest(), as the API does
        verdicts = eval_search.summary(eval_search.evaluate())
        out["booking_hit"] = verdicts.get("hit", 0)
        out["booking_ok_absent"] = verdicts.get("ok-absent", 0)
        out["booking_wrong"] = verdicts.get("wrong", 0)
    out["misses"] = [r[0]["q"] for r in rows if not r[2]]
    return out


def passes_v5(result: dict[str, Any]) -> bool:
    return (
        result["n"] == 160
        and result["hit5_count"] >= 92
        and result.get("absent_n") == result.get("absent_ok") == 40
    )


def main() -> None:
    blindsets.protect()
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline-gate", action="store_true")
    parser.add_argument("--model", default=BASE_MODEL)
    parser.add_argument(
        "--reranker",
        type=Path,
        help="a folder built by hakuba_search.artefact, which brings its own bi-encoder, "
        "calibration and threshold; without it, --model answers alone",
    )
    parser.add_argument("--min-score", type=float, default=0.9127, help="cosine, for --model")
    parser.add_argument("--modes", default="lexical,semantic,hybrid")
    parser.add_argument("--cases", default="eval_test_v3.json", help="a file in evals/")
    args = parser.parse_args()
    if args.offline_gate:
        from unittest.mock import patch

        with patch.dict("os.environ", HAKUBA_MEILI_URL="", HAKUBA_SEMANTIC_URL=""):
            result = run("lexical", None, 0, EVALS / "eval_test_v5.json")
        print(
            f"Lexical hit@5 {result['hit5_count']}/{result['n']} "
            f"(SE {result['hit5_se']:.4f}), absent {result.get('absent_ok', 0)}/"
            f"{result.get('absent_n', 0)}"
        )
        raise SystemExit(0 if passes_v5(result) else 1)

    import mlflow

    cases_file = EVALS / args.cases
    blindsets.refuse_sealed(cases_file)
    entries = load_index()
    ranker: Embedder | artefact.Reranker
    if args.reranker:
        ranker = artefact.load(args.reranker, entries)
        rerank_desc, min_score = f"reranker-{ranker.version}", ranker.threshold
    else:
        ranker = Embedder(entries, args.model)
        rerank_desc, min_score = "none", args.min_score
    mlflow.set_tracking_uri(f"sqlite:///{Path(__file__).parents[2] / 'mlflow.db'}")
    mlflow.set_experiment("place-search")
    print(f"model={args.model} reranker={rerank_desc} min_score={min_score} cases={args.cases}")
    lexical: list[bool] | None = None
    # lexical first, whatever order was asked for: it is the baseline of the paired difference
    for mode in sorted(args.modes.split(","), key=lambda m: m != "lexical"):
        res = run(mode, ranker if mode != "lexical" else None, min_score, cases_file)
        gained: list[str] = []
        lost: list[str] = []
        if mode == "lexical":
            lexical = res["hits5"]
        elif lexical is not None:
            res["hit5_vs_lexical"], res["hit5_vs_lexical_se"] = paired_diff(lexical, res["hits5"])
            gained, lost = changed_queries(res["present_queries"], lexical, res["hits5"])
        with mlflow.start_run(run_name=f"{mode}:{Path(args.model).name}"):
            params = {
                "mode": mode,
                "model": args.model,
                "reranker": rerank_desc,
                "min_score": min_score,
            }
            mlflow.log_params(params | {"cases": args.cases})
            mlflow.log_metrics({k: v for k, v in res.items() if isinstance(v, int | float)})
            mlflow.log_dict({"misses": res["misses"]}, "misses.json")
        nums = {k: round(v, 3) for k, v in res.items() if isinstance(v, int | float)}
        print(f"{mode:9} {nums}\n          misses@5: {res['misses']}")
        if res.get("absent_n"):
            print(
                f"          absent_ok: {res['absent_ok']}/{res['absent_n']}"
                f" misses: {res['absent_misses']}"
            )
        if gained or lost:
            print(f"          gained@5: {gained} lost@5: {lost}")


if __name__ == "__main__":
    main()
