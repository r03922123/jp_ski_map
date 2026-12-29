"""Every cache of this app: what its key holds, what makes an entry wrong, and how long it may live
(SPEC-api-contract, "Caches"). A cache that is not listed here can't be made.
"""

from dataclasses import dataclass
from typing import Literal

MINUTE, HOUR, DAY = 60, 3600, 86_400
NOTHING_FOUND_S = 10 * MINUTE  # an answer that found nothing is asked again soon


@dataclass(frozen=True)
class CacheRule:
    key: str  # what the key holds
    fresh_by: str  # what a changed answer changes: the version in the key, or only time
    max_s: int | None  # an entry lives no longer; None: until its version changes
    owner: Literal["snow", "places", "bus", "catalog", "terrain", "web"]
    where: Literal["process", "http", "browser"]


CACHES: dict[str, CacheRule] = {
    # in the API's memory; a new deploy starts empty
    "places:suggest": CacheRule(
        "query, place, filters and the engine", "time", 5 * MINUTE, "places", "process"
    ),
    "places:photon": CacheRule("query, limit", "time", DAY, "places", "process"),
    "places:photon-near": CacheRule(
        "place to 3 decimals, tags, limit, radius, query", "time", DAY, "places", "process"
    ),
    "places:gsi": CacheRule("address", "time", DAY, "places", "process"),
    "snow:model": CacheRule("hour, fetcher", "the hour", HOUR, "snow", "process"),
    "snow:reported": CacheRule("half hour", "the half hour", HOUR, "snow", "process"),
    "snow:history": CacheRule("asset URL", "time", HOUR, "snow", "process"),
    "snow:weather": CacheRule("quarter hour, fetcher", "the quarter", HOUR // 4, "snow", "process"),
    "snow:japan-list": CacheRule("half hour", "the half hour", HOUR, "snow", "process"),
    "snow:japan-forecast": CacheRule("spot, half hour", "the half hour", HOUR, "snow", "process"),
    "snow:japan-model": CacheRule("resort, hour, fetcher", "the hour", HOUR, "snow", "process"),
    "snow:japan-last-model": CacheRule(
        "resort, fetcher", "a later answer", 6 * HOUR, "snow", "process"
    ),
    # the CDN and the browser, through Cache-Control; the key is the address
    "http:snow": CacheRule("address", "the half hour's end", HOUR // 2, "snow", "http"),
    "http:bus": CacheRule("address", "time", HOUR, "bus", "http"),
    "http:catalog": CacheRule("address", "time", HOUR, "catalog", "http"),
    "http:elevation": CacheRule("address", "time", DAY, "terrain", "http"),
    # the service worker's (apps/web/public/sw.js); after the name comes a version, or for the
    # shell the build
    "browser:hakuba-shell": CacheRule("address", "the build in the name", None, "web", "browser"),
    "browser:hakuba-data": CacheRule("address", "the name", None, "web", "browser"),
    "browser:hakuba-tiles": CacheRule("address", "the name", None, "web", "browser"),
}


def longest(name: str, where: str) -> int:
    """How many seconds an entry of this cache may live."""
    found = CACHES.get(name)
    if found is None or found.where != where or found.max_s is None:
        raise LookupError(f"{name} is not a registered {where} cache (cache_keys.py)")
    return found.max_s


def cache_control(name: str, seconds: int, *, browser: bool = False) -> str:
    """The header for an answer that may be shared. `browser`: visitors keep it too."""
    seconds = min(seconds, longest(name, "http"))
    return f"public, max-age={seconds}" if browser else f"public, max-age=0, s-maxage={seconds}"
