"""Parity check: the production cascade (`hakuba_api.places.cascade`) on dev v5 must give the
frozen config's dev result (67/80 findable, 20/20 absent). Dev only; test v5 is never rerun.

Needs a local Meilisearch on :7700 (empty is fine; this builds the index) and the local BGE-M3
server: `uv run python -m hakuba_search.server --port 8032 --min-score 0 --model BAAI/bge-m3`
(the server's default model is not BGE-M3). Result 2026-12-19: hit@5 67/80, absent 20/20.
Run: HAKUBA_MEILI_URL=http://127.0.0.1:7700 HAKUBA_SEMANTIC_URL=http://127.0.0.1:8032 \
     uv run python experiments/2026-12-18-search/cascade_parity.py
"""

import json
from pathlib import Path

from hakuba_api.places import cascade
from hakuba_api.places import cascade as semantic
from hakuba_api.places.suggest import load_index, suggest

from hakuba_search import meili_eval as me

semantic.TIMEOUT_S = cascade.TIMEOUT_S = 10.0  # local fp32 model on a laptop, not the Worker
cases = json.loads((Path(__file__).parents[2] / "evals" / "eval_dev_v5.json").read_text())
cases = cases["cases"] if isinstance(cases, dict) else cases
entries = load_index()
print(f"indexed {cascade.build(entries)} places")
by_id = {e.id: e for e in entries}
found = absent_ok = n_found = n_absent = 0
for c in cases:
    page = [by_id[s.id] for s in suggest(c["q"], me.NEAR, me.K, use_photon=False) if s.id in by_id]
    ok = me.outcome(c, page)
    if c.get("absent"):
        n_absent += 1
        absent_ok += ok
    else:
        n_found += 1
        found += ok
print(f"dev v5 cascade via production code: hit@5 {found}/{n_found}, absent {absent_ok}/{n_absent}")
