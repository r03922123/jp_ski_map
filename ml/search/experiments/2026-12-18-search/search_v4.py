"""Score production lexical vs production hybrid (lexical + deployed BGE-M3 Worker) on one v4 file.

Run from ml/search with HAKUBA_SEMANTIC_URL set:  python search_v4.py eval_dev_v4.json
Hybrid = production suggest() unchanged (Photon off, as SPEC v1.12 measured), with the
semantic timeout raised from 300 ms to 2 s so the Mac's network does not decide a case;
each semantic call's latency is recorded so calls over 300 ms can be reported.
"""

import json
import math
import sys
import time
from pathlib import Path

from hakuba_api.places import semantic
from hakuba_api.places.suggest import suggest

from hakuba_search import evaluate as ev

cases_file = ev.EVALS / sys.argv[1]
assert semantic.base_url(), "HAKUBA_SEMANTIC_URL is not set"

lex = ev.run("lexical", None, 0.0, cases_file)  # run() sets semantic_ids to "no hits"

semantic.semantic_ids = semantic._DEFAULT_SEMANTIC_IDS  # back to the HTTP client
semantic.TIMEOUT_S = 2.0
lat_ms: list[float] = []
fails = 0
_real = semantic.semantic_hits


def timed_hits(q: str, k: int):
    global fails
    t = time.perf_counter()
    out = _real(q, k)
    lat_ms.append((time.perf_counter() - t) * 1000)
    fails += not out
    return out


semantic.semantic_hits = timed_hits
ev.searcher = lambda mode, emb, ms: lambda q: list(suggest(q, ev.NEAR, ev.K, use_photon=False))
hyb = ev.run("hybrid", None, 0.0, cases_file)


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


d, se = ev.paired_diff(lex["hits5"], hyb["hits5"])
gained, lost = ev.changed_queries(lex["present_queries"], lex["hits5"], hyb["hits5"])
summary = {"cases": sys.argv[1]}
for name, r in (("lexical", lex), ("hybrid", hyb)):
    lo, hi = wilson(r["hit5_count"], r["n"])
    summary[name] = {
        "hit5": f"{r['hit5_count']}/{r['n']}",
        "hit5_ci95": [round(lo, 3), round(hi, 3)],
        "hit1": round(r["hit1"], 3),
        "absent_ok": f"{r.get('absent_ok')}/{r.get('absent_n')}",
        "absent_misses": r.get("absent_misses"),
        "by_group": {
            k: round(v, 3)
            for k, v in r.items()
            if k.startswith("hit5_") and k != "hit5_se" and k != "hit5_count"
        },
        "booking": [r.get("booking_hit"), r.get("booking_ok_absent"), r.get("booking_wrong")],
    }
summary["paired_hybrid_minus_lexical"] = [round(d, 3), round(se, 3)]
summary["gained"], summary["lost"] = gained, lost
lat_ms.sort()
summary["semantic_calls"] = len(lat_ms)
summary["semantic_empty_or_failed"] = fails
summary["semantic_over_300ms"] = sum(x > 300 for x in lat_ms)
summary["semantic_p50_p95_ms"] = [
    round(lat_ms[len(lat_ms) // 2]),
    round(lat_ms[int(len(lat_ms) * 0.95)]),
]
summary["hybrid_misses"] = hyb["misses"]
out = Path(sys.argv[2]) if len(sys.argv) > 2 else None
text = json.dumps(summary, ensure_ascii=False, indent=1)
print(text)
if out:
    out.write_text(text)
