"""Meilisearch first, BGE-M3 only when Meilisearch is unsure (SPEC-place-search v1.13).

The config is the one frozen on dev v5 and scored once on test v5 (180/200 vs 165 for Meilisearch
alone): `ml/search/experiments/2026-12-18-search/frozen-v5.json`, report
`docs/experiments/2026-12-18-search-preprocessing-dev-v5.md`. Change a number here only after
re-tuning on dev.

On only when HAKUBA_MEILI_URL is set; BGE-M3 is the existing HAKUBA_SEMANTIC_URL server. If
Meilisearch is off, down or slow, `cascade_page` returns None and search keeps the lexical path.

Build or rebuild the index (needs a reachable Meilisearch and its key in HAKUBA_MEILI_KEY):
    uv run python -m hakuba_api.places.cascade
"""

import logging
import os
import sys
import time
from collections.abc import Callable
from itertools import groupby
from typing import Any

import httpx

from hakuba_api.places.index import Entry, normalize
from hakuba_api.timing import timed

log = logging.getLogger(__name__)
# httpx logs every full URL at INFO, which Vercel keeps: that is search text and the server's key.
logging.getLogger("httpx").setLevel(logging.WARNING)

TIMEOUT_S = 0.3  # per engine: typing must stay responsive; lexical results stand on their own

# One client for every search: opening a connection each time costs more than the search itself.
_client = httpx.Client(limits=httpx.Limits(keepalive_expiry=60))


def semantic_url() -> str:
    """The embedding server's address (services/search-worker in production, ml/search locally),
    or "" when semantic search is off."""
    return os.environ.get("HAKUBA_SEMANTIC_URL", "").strip().rstrip("/")


def semantic_hits(query: str, k: int) -> list[tuple[str, float]]:
    """(entry_id, cosine_score) pairs from the embedding server; [] when off, down or slow."""
    base = semantic_url()
    if not base:
        return []
    start = time.perf_counter()
    try:
        with timed("semantic"):
            resp = _client.get(f"{base}/search", params={"q": query, "k": k}, timeout=TIMEOUT_S)
        resp.raise_for_status()
        hits = [(str(hit["id"]), float(hit.get("score", 0.0))) for hit in resp.json()]
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, TypeError, KeyError) as e:
        log.warning("semantic search unavailable, lexical only: %s", type(e).__name__)
        return []
    # counts and timing only: query text is user data and never logged
    log.info("semantic search ms=%.0f hits=%d", (time.perf_counter() - start) * 1000, len(hits))
    return hits


INDEX_UID = "places"
SEARCHABLE = ["name", "name_ja", "aliases", "readings"]  # attribute order is a ranking rule

MEILI_MIN = 0.35  # Meilisearch ranking score kept on the page
MEILI_SURE = 0.95  # at or above this best score, BGE-M3 is not asked
BGE_MIN = 0.50  # BGE-M3 cosine kept on the page
BGE_GAP = 0.05  # BGE-M3 abstains when its top two are closer than this
DEPTH = 10  # candidates read from each engine
PAGE = 5  # the frozen config was scored on the top 5; more places were never measured


def meili_url() -> str:
    return os.environ.get("HAKUBA_MEILI_URL", "").strip().rstrip("/")


def _headers() -> dict[str, str]:
    key = os.environ.get("HAKUBA_MEILI_KEY", "").strip()
    return {"Authorization": f"Bearer {key}"} if key else {}


def documents(entries: list[Entry]) -> list[dict[str, Any]]:
    """One Meilisearch document per entry, normalized like the query (the `norm` variant)."""
    return [
        {
            "pk": i,  # Meilisearch keys allow no ':', so the entry id is a field of its own
            "id": e.id,
            "name": normalize(e.name),
            "name_ja": normalize(e.name_ja or ""),
            "aliases": [normalize(a) for a in e.aliases],
            "readings": [normalize(r) for r in e.readings],
        }
        for i, e in enumerate(entries)
    ]


def meili_hits(query: str, k: int) -> list[tuple[str, float]] | None:
    """(entry_id, ranking score) best first; None when Meilisearch is off, down or slow."""
    base = meili_url()
    if not base:
        return None
    body = {
        "q": normalize(query),
        "limit": k,
        "showRankingScore": True,
        "matchingStrategy": "last",
        "attributesToRetrieve": ["id"],
    }
    start = time.perf_counter()
    try:
        with timed("meili"):
            resp = _client.post(
                f"{base}/indexes/{INDEX_UID}/search",
                json=body,
                headers=_headers(),
                timeout=TIMEOUT_S,
            )
        resp.raise_for_status()
        hits = [(str(h["id"]), float(h["_rankingScore"])) for h in resp.json()["hits"]]
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, TypeError, KeyError) as e:
        log.warning("meilisearch unavailable, lexical path: %s", type(e).__name__)
        return None
    # counts and timing only: query text is user data and never logged
    log.info("meilisearch ms=%.0f hits=%d", (time.perf_counter() - start) * 1000, len(hits))
    return hits


def _bge_ids(query: str) -> list[str]:
    # The Worker drops hits under its MIN_SCORE (0.46), so when the second-best place is
    # below that, the gap is measured against nothing and a lone hit is kept: a little
    # less abstention than the frozen config (fp32, no floor) had.
    hits = semantic_hits(query, DEPTH)
    if not hits or hits[0][1] < BGE_MIN:
        return []
    if len(hits) > 1 and hits[0][1] - hits[1][1] < BGE_GAP:
        return []
    return [i for i, s in hits if s >= BGE_MIN]


def cascade_page(
    query: str, limit: int, nearest_first: Callable[[list[str]], list[str]] | None = None
) -> list[str] | None:
    """Entry ids for the page, best first; None when Meilisearch can't answer.

    `nearest_first` orders places that Meilisearch scored the same, which is all it may do: the
    page holds the same places as the frozen config's, and better matches stay in front."""
    hits = meili_hits(query, DEPTH)
    if hits is None:
        return None
    page = [i for i, s in hits if s >= MEILI_MIN]
    if not (hits and hits[0][1] >= MEILI_SURE and page):
        page = list(dict.fromkeys(page + _bge_ids(query)))
    page = page[:limit]
    if nearest_first is None:
        return page
    score = dict(hits)  # a place only BGE-M3 found has none, and keeps its place
    out: list[str] = []
    for _, tied in groupby(page, key=lambda i: score.get(i, i)):
        same = list(tied)
        out += nearest_first(same) if len(same) > 1 else same
    return out


def _call(method: str, path: str, body: Any = None) -> Any:
    resp = httpx.request(method, meili_url() + path, json=body, headers=_headers(), timeout=30)
    resp.raise_for_status()
    return resp.json()


def _wait(task: dict[str, Any], ok: tuple[str, ...] = ()) -> None:
    """Wait for a task; an error code in `ok` counts as success."""
    uid = task["taskUid"]
    for _ in range(600):
        state = _call("GET", f"/tasks/{uid}")
        if state["status"] in ("succeeded", "failed", "canceled"):
            error: dict[str, Any] = state.get("error") or {}
            code = error.get("code")
            if state["status"] != "succeeded" and code not in ok:
                raise RuntimeError(
                    f"meilisearch task {uid} {state['status']}: {state.get('error')}"
                )
            return
        time.sleep(0.1)
    raise RuntimeError(f"meilisearch task {uid} still running after 60 s")


def build(entries: list[Entry]) -> int:
    """Replace the index with these entries; returns the document count."""
    _wait(
        _call("POST", "/indexes", {"uid": INDEX_UID, "primaryKey": "pk"}), ("index_already_exists",)
    )
    _wait(_call("PATCH", f"/indexes/{INDEX_UID}/settings", {"searchableAttributes": SEARCHABLE}))
    _wait(_call("DELETE", f"/indexes/{INDEX_UID}/documents"))
    docs = documents(entries)
    _wait(_call("POST", f"/indexes/{INDEX_UID}/documents", docs))
    return len(docs)


if __name__ == "__main__":
    from hakuba_api.places.suggest import load_index

    if not meili_url():
        sys.exit("set HAKUBA_MEILI_URL (and HAKUBA_MEILI_KEY) first")
    print(f"indexed {build(load_index())} places into {INDEX_UID}")
