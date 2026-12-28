"""Local place-search server, called when HAKUBA_SEMANTIC_URL is set.

    uv run python -m hakuba_search.server --port 8032 [--embedder ID] [--reranker ID] [--candidate]

It loads models by their id in ml/registry/models.json and only those in stage `production`.
`--candidate` also allows a candidate, which the gate needs to score one; it stays on this machine.
"""

import argparse
from typing import Annotated, Any

import uvicorn
from fastapi import FastAPI, Query
from hakuba_api.places.suggest import load_index

from hakuba_search import artefact, registry
from hakuba_search.embed import Embedder

EMBEDDER = "bge-m3"  # what production runs, on Workers AI

app = FastAPI(title="hakuba-search")
_searcher: Embedder | artefact.Reranker | None = None
_min_score = 0.0  # the bi-encoder's; a reranker brings its own


def use(searcher: Embedder | artefact.Reranker, min_score: float = 0.0) -> None:
    global _searcher, _min_score
    _searcher, _min_score = searcher, min_score


def start(embedder: str = EMBEDDER, reranker: str | None = None, candidate: bool = False) -> None:
    """Load what the registry lets serve."""
    entries = load_index()
    if reranker is None:
        entry = registry.serving(embedder, candidate=candidate)
        name = entry["weights"]["id"]
        local = registry.ROOT / name  # a fine-tune is a folder in the repo, the rest hub names
        model = str(local) if local.is_dir() else name
        use(Embedder(entries, model), entry["config"]["minScore"])
        return
    entry = registry.serving(reranker, candidate=candidate)
    folder = registry.ROOT / str(entry["weights"].get("path"))
    if not (folder / artefact.MANIFEST).is_file():
        raise registry.NotServable(f"{reranker} was never built as one artefact")
    if artefact.digest(folder) != entry["weights"]["sha256"]:
        raise registry.NotServable(f"{folder} is not the artefact the registry names")
    raised = entry["calibration"].get("raisedThreshold") or 0.0
    use(artefact.load(folder, entries, raised_threshold=raised))


def searcher() -> Embedder | artefact.Reranker:
    if _searcher is None:
        start()
    assert _searcher is not None
    return _searcher


@app.get("/health")
def health() -> dict[str, Any]:
    s = searcher()
    if isinstance(s, Embedder):
        return {"status": "ok", "entries": len(s.ids), "mode": "bi-encoder"}
    return {"status": "ok", "entries": s.entries, "mode": "cross-encoder", "version": s.version}


@app.get("/search")
def search(
    q: Annotated[str, Query(min_length=1, max_length=200)],
    k: Annotated[int, Query(ge=1, le=20)] = 8,
) -> list[dict[str, object]]:
    s = searcher()
    hits = s.search(q, k, _min_score) if isinstance(s, Embedder) else s.search(q, k)
    # not rounded: artefact.parity compares these with the offline scores exactly
    return [{"id": h.id, "score": h.score} for h in hits]


if __name__ == "__main__":
    # under its own name, so there is one copy of the loaded model
    from hakuba_search import server

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8032)
    parser.add_argument("--embedder", default=EMBEDDER, help="id in ml/registry/models.json")
    parser.add_argument("--reranker", help="id in ml/registry/models.json")
    parser.add_argument("--candidate", action="store_true", help="allow a candidate, for the gate")
    args = parser.parse_args()
    # load before serving, so the first request is not slow
    server.start(args.embedder, args.reranker, args.candidate)
    # the access log would print every ?q=, and queries are user data
    uvicorn.run(server.app, host="127.0.0.1", port=args.port, access_log=False)
