"""Exact vs HNSW vector search (SPEC-place-search v1.10).

Run after ann_corpus: `uv run --with faiss-cpu python -m hakuba_search.ann_bench`
Reads the stored vectors; no model runs here.
"""

import json
import statistics
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np

K, HIT_K = 10, 5
M, EF_CONSTRUCTION = 16, 100
EFS = (10, 20, 40, 80, 160, 320)
TARGET = 0.99
OUT = Path(__file__).parents[2] / "out" / "ann"


def recall(exact: np.ndarray, approx: np.ndarray) -> np.ndarray:
    """Per query: the share of the exact top k that the approximate search also returned."""
    return np.array(
        [
            len(set(a) & set(b)) / len(a)
            for a, b in zip(exact.tolist(), approx.tolist(), strict=True)
        ]
    )


def choose_ef(recalls: dict[int, float]) -> int:
    return min((ef for ef, r in recalls.items() if r >= TARGET), default=max(recalls))


def search(index: Any, queries: np.ndarray, rounds: int = 1) -> tuple[np.ndarray, list[float]]:
    """Top-K ids, and each single-query search time in ms, as one user's search would run."""
    ids: list[np.ndarray] = []
    ms: list[float] = []
    index.search(queries[:20], K)  # warm up
    for r in range(rounds):
        for q in queries:
            start = time.perf_counter()
            _, found = index.search(q[None], K)
            ms.append((time.perf_counter() - start) * 1000)
            if r == 0:
                ids.append(found[0])
    return np.array(ids), ms


def p50_p95(ms: list[float]) -> tuple[float, float]:
    return statistics.median(ms), statistics.quantiles(ms, n=20)[-1]


def main() -> None:
    import faiss
    import mlflow
    import pyarrow.parquet as pq

    from hakuba_search.evaluate import hit_at, mean_se, paired_diff

    faiss.omp_set_num_threads(1)
    x = np.load(OUT / "vectors.npy")
    q = {n: np.load(OUT / f"q_{n}.npy") for n in ("tune", "report", "eval_dev")}
    cases = json.loads((OUT / "cases.json").read_text())
    places = [SimpleNamespace(**r) for r in pq.read_table(OUT / "places.parquet").to_pylist()]
    manifest = json.loads((OUT / "manifest.json").read_text())
    assert len(x) == len(places) == manifest["total"]

    mlflow.set_tracking_uri(f"sqlite:///{Path(__file__).parents[2] / 'mlflow.db'}")
    mlflow.set_experiment("ann-exact-vs-hnsw")
    results = []
    for n in (manifest["hakuba"], 10_000, len(x)):
        flat = faiss.IndexFlatIP(x.shape[1])
        flat.add(x[:n])
        start = time.perf_counter()
        hnsw = faiss.IndexHNSWFlat(x.shape[1], M, faiss.METRIC_INNER_PRODUCT)
        hnsw.hnsw.efConstruction = EF_CONSTRUCTION
        hnsw.add(x[:n])
        build_s = time.perf_counter() - start

        def hits(ids: np.ndarray) -> list[bool]:
            return [hit_at(c, [places[i] for i in row if i >= 0], HIT_K)
                    for c, row in zip(cases, ids.tolist(), strict=True)]  # fmt: skip

        exact_tune, _ = search(flat, q["tune"])
        tune = {}
        for ef in EFS:
            hnsw.hnsw.efSearch = ef
            tune[ef] = float(recall(exact_tune, search(hnsw, q["tune"])[0]).mean())
        hnsw.hnsw.efSearch = ef = choose_ef(tune)
        exact, exact_ms = search(flat, q["report"], rounds=3)
        approx, hnsw_ms = search(hnsw, q["report"], rounds=3)
        rec, rec_se = mean_se(recall(exact, approx).tolist())
        hit_exact = hits(search(flat, q["eval_dev"])[0])
        hit_hnsw = hits(search(hnsw, q["eval_dev"])[0])
        diff, diff_se = paired_diff(hit_exact, hit_hnsw)
        res = {
            "n": n, "ef": ef, "recall10": rec, "recall10_se": rec_se,
            "exact_p50_ms": p50_p95(exact_ms)[0], "exact_p95_ms": p50_p95(exact_ms)[1],
            "hnsw_p50_ms": p50_p95(hnsw_ms)[0], "hnsw_p95_ms": p50_p95(hnsw_ms)[1],
            "hit5_exact": sum(hit_exact), "hit5_hnsw": sum(hit_hnsw), "hit5_n": len(cases),
            "hit5_lost": sum(a and not b for a, b in zip(hit_exact, hit_hnsw, strict=True)),
            "hit5_diff": diff, "hit5_diff_se": diff_se, "build_s": build_s,
            "tune_recall": tune,
        }  # fmt: skip
        results.append(res)
        with mlflow.start_run(run_name=f"n={n}"):
            stored = {k: manifest[k] for k in ("model", "release", "texts_sha256")}
            mlflow.log_params(
                {"n": n, "M": M, "ef_construction": EF_CONSTRUCTION, "ef": ef} | stored
            )
            mlflow.log_metrics({k: v for k, v in res.items() if isinstance(v, int | float)})
        print(json.dumps({k: round(v, 4) if isinstance(v, float) else v for k, v in res.items()}))
    (OUT / "results.json").write_text(json.dumps(results, indent=1) + "\n")


if __name__ == "__main__":
    main()
