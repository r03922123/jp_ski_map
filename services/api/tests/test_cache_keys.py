import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

import hakuba_api
from hakuba_api.cache_keys import CACHES, NOTHING_FOUND_S, cache_control
from hakuba_api.common import TtlCache, UpstreamError

SRC = Path(hakuba_api.__file__).parent
REPO = SRC.parents[3]


def cache() -> TtlCache[str, list[int]]:
    return TtlCache[str, list[int]]("places:gsi")


def test_an_unlisted_cache_cannot_be_made():
    for name in ("places:new", "http:snow"):  # not there, or of another kind
        with pytest.raises(LookupError):
            TtlCache[str, int](name)
    with pytest.raises(LookupError):
        cache_control("places:gsi", 60)


def test_every_listed_cache_is_used_and_no_header_is_written_by_hand():
    code = {str(p): p.read_text() for p in SRC.rglob("*.py") if p.name != "cache_keys.py"}
    text = "\n".join(code.values())
    for name, rule in CACHES.items():
        if rule.where != "browser":
            assert f'"{name}"' in text, name
    assert [n for n, t in code.items() if re.search(r'f?"public, ', t)] == []


def test_the_service_workers_caches_are_listed():
    worker = (REPO / "apps/web/public/sw.js").read_text()
    names = set(re.findall(r'_(?:CACHE|PREFIX) = "([a-z-]+?)-(?:v\d+)?"', worker))
    assert {f"browser:{n}" for n in names} == {n for n in CACHES if n.startswith("browser:")}


def test_a_header_keeps_to_its_limit():
    assert cache_control("http:snow", 99_999) == "public, max-age=0, s-maxage=1800"
    assert cache_control("http:bus", 3600, browser=True) == "public, max-age=3600"


def test_nothing_found_is_kept_a_short_while(monkeypatch: pytest.MonkeyPatch):
    clock = [0.0]
    monkeypatch.setattr(time, "monotonic", lambda: clock[0])
    c = cache()
    c.set("empty", [])
    c.set("full", [1])
    clock[0] = NOTHING_FOUND_S
    assert c.get("empty") == []
    clock[0] += 1
    assert (c.get("empty"), c.get("full")) == (None, [1])


def test_requests_that_miss_together_ask_once():
    c, asked, waiting = cache(), [0], threading.Barrier(8)

    def make() -> list[int]:
        asked[0] += 1
        time.sleep(0.1)  # the others arrive meanwhile
        return [1]

    def ask(_: int) -> list[int]:
        waiting.wait()
        return c.get_or_make("k", make)

    with ThreadPoolExecutor(8) as pool:
        assert list(pool.map(ask, range(8))) == [[1]] * 8
    assert asked == [1]


def test_a_failure_reaches_everyone_and_is_not_kept():
    c = cache()

    def fail() -> list[int]:
        raise UpstreamError("gsi")

    with pytest.raises(UpstreamError):
        c.get_or_make("k", fail)
    assert c.get("k") is None
    assert c.get_or_make("k", lambda: [2]) == [2]
