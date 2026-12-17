"""Optional semantic retrieval from the embedding server at HAKUBA_SEMANTIC_URL
(SPEC-place-search v1.4): services/search-worker in production, or ml/search locally."""

import logging
import os
import time

import httpx

from hakuba_api.common.timing import timed

log = logging.getLogger(__name__)
# httpx logs every full URL at INFO, which Vercel keeps: that is search text and the server's key.
logging.getLogger("httpx").setLevel(logging.WARNING)

TIMEOUT_S = 0.3  # typing must stay responsive; lexical results stand on their own

# One client for every search: opening a connection each time costs more than the search itself.
_client = httpx.Client(limits=httpx.Limits(keepalive_expiry=60))


def base_url() -> str:
    """The embedding server's address, or "" when semantic search is off."""
    return os.environ.get("HAKUBA_SEMANTIC_URL", "").strip().rstrip("/")


def semantic_hits(query: str, k: int) -> list[tuple[str, float]]:
    """(entry_id, cosine_score) pairs from the embedding server; [] when off, down or slow."""
    base = base_url()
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


def semantic_ids(query: str, k: int) -> list[str]:
    """Entry ids from the embedding server, best first; [] when it is off, down or slow."""
    return [entry_id for entry_id, _ in semantic_hits(query, k)]


_DEFAULT_SEMANTIC_IDS = semantic_ids
