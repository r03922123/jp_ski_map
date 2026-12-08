"""Which HNSW choice costs recall? One change at a time, on all the stored places.

Run after ann_corpus: `uv run --with faiss-cpu python -m hakuba_search.ann_ablation` (minutes).
Exploratory, so it uses the tuning queries only. Page: docs/experiments/2026-12-09-exact-vs-hnsw.md
"""

import json
import time

import numpy as np

from hakuba_search.ann_bench import EF_CONSTRUCTION, OUT, K, M, recall

EFS = (40, 320)


def without_self(ids: np.ndarray, own: np.ndarray) -> np.ndarray:
    """The first K ids of each row of K + 1 after dropping the row's own id."""
    rows = zip(ids.tolist(), own.tolist(), strict=True)
    return np.array([[i for i in row if i != o][:K] for row, o in rows])


def main() -> None:
    import faiss

    from hakuba_search.evaluate import mean_se

    faiss.omp_set_num_threads(1)  # also makes each graph build repeatable
    x, queries = np.load(OUT / "vectors.npy"), np.load(OUT / "q_tune.npy")
    rng = np.random.default_rng(0)
    own = rng.choice(len(x), len(queries), replace=False)

    def run(
        name: str,
        m: int = M,
        efc: int = EF_CONSTRUCTION,
        metric: int = faiss.METRIC_INNER_PRODUCT,
        data: np.ndarray = x,
        places_as_queries: bool = False,
    ) -> dict[int, np.ndarray]:
        q = x[own] if places_as_queries else queries

        def top(index: object) -> np.ndarray:
            if places_as_queries:
                return without_self(index.search(q, K + 1)[1], own)
            return index.search(q, K)[1]

        flat = faiss.IndexFlatIP(data.shape[1])
        flat.add(data)
        exact = top(flat)
        hnsw = faiss.IndexHNSWFlat(data.shape[1], m, metric)
        hnsw.hnsw.efConstruction = efc
        start = time.perf_counter()
        hnsw.add(data)
        build_s = time.perf_counter() - start
        out, ms = {}, {}
        for ef in EFS:
            hnsw.hnsw.efSearch = ef
            start = time.perf_counter()
            out[ef] = recall(exact, top(hnsw))
            ms[ef] = (time.perf_counter() - start) / len(q) * 1000
        row: dict[str, object] = {"name": name, "n": len(data), "build_s": round(build_s, 1)}
        for ef, r in out.items():
            row[f"recall_ef{ef}"] = [round(v, 4) for v in mean_se(r.tolist())]
            row[f"mean_ms_ef{ef}"] = round(ms[ef], 2)
            if base is not None and not places_as_queries:  # same queries, so paired
                row[f"vs_base_ef{ef}"] = [round(v, 4) for v in mean_se((r - base[ef]).tolist())]
        rows.append(row)
        print(json.dumps(row), flush=True)
        return out

    rows: list[dict[str, object]] = []
    base = None
    base = run("base")
    run("L2 distance", metric=faiss.METRIC_L2)
    run("shuffled insertion", data=x[rng.permutation(len(x))])
    _, first = np.unique(x, axis=0, return_index=True)
    run("no duplicate vectors", data=x[np.sort(first)])
    run("M 32", m=32)
    run("M 48", m=48)
    run("efConstruction 500", efc=500)
    run("M 48 + efConstruction 500", m=48, efc=500)
    run("places as queries", places_as_queries=True)
    (OUT / "ablation.json").write_text(json.dumps(rows, indent=1) + "\n")


if __name__ == "__main__":
    main()
