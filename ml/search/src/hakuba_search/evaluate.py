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
from typing import Any, Protocol

from hakuba_api.common import Coord
from hakuba_api.places import cascade, eval_search
from hakuba_api.places.index import Entry
from hakuba_api.places.suggest import load_index, suggest

from hakuba_search.embed import BASE_MODEL, Embedder
from hakuba_search.reranker import (
    DEFAULT_CROSS_MODEL,
    DEFAULT_PLATT,
    CrossEncoderWrapper,
    HybridSearcher,
    PlattCalibrator,
)

EVALS = Path(__file__).parents[2] / "evals"
NEAR = Coord(lat=36.70, lng=137.86)
K = 5
EXPECT_M = 150  # the toleranceM of booking_eval.json and eval_dev.json


class Place(Protocol):
    id: str
    kind: str
    name: str
    name_ja: str | None
    detail: str | None
    coord: Coord


def matches(case: dict[str, Any], p: Place) -> bool:
    """Does one result satisfy a hard-set case (see the `about` text in the JSON)?"""
    if "id_prefix" in case:
        return any(p.id.startswith(x) for x in case["id_prefix"])
    if "detail_any" in case:
        return any(x in (p.detail or "") for x in case["detail_any"])
    if "expect" in case:
        return any(
            eval_search.distance_m(p.coord, (x[0], x[1])) <= EXPECT_M for x in case["expect"]
        )
    if "kind" in case:
        return p.kind == case["kind"]
    names = p.name + " " + (p.name_ja or "")
    return any(x in names for x in case["name_any"])


def hit_at(case: dict[str, Any], results: list[Place], k: int) -> bool:
    return any(matches(case, p) for p in results[:k])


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
    mode: str, emb: Embedder | HybridSearcher | None, min_score: float
) -> Callable[[str], list[Place]]:
    index: dict[str, Entry] = {e.id: e for e in load_index()}

    def by_meaning(q: str, k: int) -> list[tuple[str, float]]:
        assert emb is not None
        # one flat score, below HIGH_CONFIDENCE_SEMANTIC: every engine is measured by its order
        return [(h.id, 0.60) for h in emb.search(q, k, min_score)]

    if mode == "semantic":
        return lambda q: [index[i] for i, _ in by_meaning(q, K)]
    cascade.semantic_hits = by_meaning if mode == "hybrid" else (lambda q, k: [])
    return lambda q: list(suggest(q, NEAR, K, use_photon=False))


def run(
    mode: str,
    emb: Embedder | HybridSearcher | None,
    min_score: float,
    cases_file: Path,
) -> dict[str, Any]:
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


def main() -> None:
    import mlflow

    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=BASE_MODEL)
    parser.add_argument(
        "--reranker",
        default=DEFAULT_CROSS_MODEL,
        help="Cross-Encoder model for stage-2 reranking (default: mmarco-mMiniLMv2)",
    )
    parser.add_argument(
        "--no-reranker",
        action="store_true",
        help="Disable stage-2 Cross-Encoder reranking and use Bi-Encoder cosine only",
    )
    parser.add_argument("--platt-a", type=float, default=DEFAULT_PLATT.a)
    parser.add_argument("--platt-b", type=float, default=DEFAULT_PLATT.b)
    # Default matches the documented v1.9 Platt min_prob (0.3) or base Bi-Encoder cosine (0.9127).
    parser.add_argument("--min-score", type=float, default=None)
    parser.add_argument("--modes", default="lexical,semantic,hybrid")
    parser.add_argument("--cases", default="eval_test_v3.json", help="a file in evals/")
    args = parser.parse_args()
    use_reranker = not args.no_reranker
    min_score = args.min_score if args.min_score is not None else (0.3 if use_reranker else 0.9127)
    cases_file = EVALS / args.cases
    entries = load_index()
    emb = Embedder(entries, args.model)
    ranker: Embedder | HybridSearcher = (
        HybridSearcher(
            entries,
            emb,
            CrossEncoderWrapper(args.reranker),
            PlattCalibrator(args.platt_a, args.platt_b),
        )
        if use_reranker
        else emb
    )
    mlflow.set_tracking_uri(f"sqlite:///{Path(__file__).parents[2] / 'mlflow.db'}")
    mlflow.set_experiment("place-search")
    rerank_desc = args.reranker if use_reranker else "none"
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
