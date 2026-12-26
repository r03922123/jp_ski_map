"""Local embedding + optional Cross-Encoder server called when HAKUBA_SEMANTIC_URL is set.

Run: `uv run python -m hakuba_search.server --port 8032 [--reranker]`
"""

import argparse
import os
from typing import Annotated

import uvicorn
from fastapi import FastAPI, Query
from hakuba_api.places.suggest import load_index

from hakuba_search.embed import Embedder
from hakuba_search.reranker import (
    DEFAULT_CROSS_MODEL,
    DEFAULT_PLATT,
    CrossEncoderWrapper,
    HybridSearcher,
    PlattCalibrator,
)

# Below this cosine a "nearest" entry is usually unrelated. Each model has its own scale, so
# take the value from `python -m hakuba_search.calibrate --model ...` (0.9127 for the base model).
MIN_SCORE = float(os.environ.get("HAKUBA_SEMANTIC_MIN_SCORE", "0.9127"))

app = FastAPI(title="hakuba-search")
_searcher: Embedder | HybridSearcher | None = None


def searcher() -> Embedder | HybridSearcher:
    global _searcher
    if _searcher is None:
        entries = load_index()
        emb = Embedder(entries)
        rerank_model = os.environ.get("HAKUBA_RERANKER_MODEL")
        if rerank_model:
            a = float(os.environ.get("HAKUBA_PLATT_A", DEFAULT_PLATT.a))
            b = float(os.environ.get("HAKUBA_PLATT_B", DEFAULT_PLATT.b))
            _searcher = HybridSearcher(
                entries, emb, CrossEncoderWrapper(rerank_model), PlattCalibrator(a, b)
            )
        else:
            _searcher = emb
    return _searcher


@app.get("/health")
def health() -> dict[str, object]:
    s = searcher()
    entries = len(s._embedder.ids) if isinstance(s, HybridSearcher) else len(s.ids)
    return {
        "status": "ok",
        "entries": entries,
        "mode": "cross-encoder" if isinstance(s, HybridSearcher) else "bi-encoder",
    }


@app.get("/search")
def search(
    q: Annotated[str, Query(min_length=1, max_length=200)],
    k: Annotated[int, Query(ge=1, le=20)] = 8,
) -> list[dict[str, object]]:
    return [{"id": h.id, "score": round(h.score, 4)} for h in searcher().search(q, k, MIN_SCORE)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8032)
    parser.add_argument("--model")
    parser.add_argument("--min-score", type=float, help="from hakuba_search.calibrate")
    parser.add_argument(
        "--reranker",
        nargs="?",
        const=DEFAULT_CROSS_MODEL,
        help="enable Cross-Encoder stage-2 reranking (default: mmarco-mMiniLMv2)",
    )
    parser.add_argument("--platt-a", type=float, default=DEFAULT_PLATT.a)
    parser.add_argument("--platt-b", type=float, default=DEFAULT_PLATT.b)
    args = parser.parse_args()
    if args.model:
        os.environ["HAKUBA_EMBED_MODEL"] = args.model
    if args.reranker:
        os.environ["HAKUBA_RERANKER_MODEL"] = args.reranker
        os.environ["HAKUBA_PLATT_A"] = str(args.platt_a)
        os.environ["HAKUBA_PLATT_B"] = str(args.platt_b)
        if args.min_score is None:
            MIN_SCORE = 0.3
    if args.min_score is not None:
        MIN_SCORE = args.min_score
    searcher()  # load before serving, so the first request is not slow
    # the access log would print every ?q=, and queries are user data
    uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False)
