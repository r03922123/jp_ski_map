"""Score test v5 once with the configs frozen in frozen-v5.json (nothing is tuned here).

Run from ml/search with a local Meilisearch on :7700:  python v5_score.py OUTDIR
"""

import importlib.util
import json
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("v5", HERE / "v5_dev.py")
v5 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v5)
from hakuba_api.places.suggest import load_index  # noqa: E402

OUT = Path(sys.argv[1])
frozen = json.loads((HERE / "frozen-v5.json").read_text())
entries = load_index()
index = {e.id: e for e in entries}
cases = json.loads((v5.me.EVALS / "eval_test_v5.json").read_text())["cases"]
rows = v5.collect(entries, cases)
(OUT / "raw-test-v5.json").write_text(json.dumps(rows, ensure_ascii=False))

res = {n: v5.oks(c, cases, rows, index) for n, c in frozen.items()}
table = {}
for n, o in res.items():
    s = v5.st(o, cases)
    sl = {}
    for key, fn in (
        ("lang", lambda c: c["lang"]),
        ("group", lambda c: c["group"]),
        ("doubt", lambda c: "doubt" if c.get("doubt") else "clean"),
    ):
        g: dict[str, list] = defaultdict(list)
        for c, x in zip(cases, o, strict=True):
            g[fn(c)].append((x, bool(c.get("absent"))))
        sl[key] = {
            k: {
                "hit5": [sum(x for x, a in v if not a), sum(not a for _, a in v)],
                "absent": [sum(x for x, a in v if a), sum(a for _, a in v)],
            }
            for k, v in sorted(g.items())
        }
    table[n] = {
        "hit5": [s["hit5"], s["n"]],
        "hit5_ci95": v5.wilson(s["hit5"], s["n"]),
        "absent": [s["absent"], s["absent_n"]],
        "absent_ci95": v5.wilson(s["absent"], s["absent_n"]),
        "all": [s["all"], len(cases)],
        "all_ci95": v5.wilson(s["all"], len(cases)),
        "p50_p95_ms": v5.p50_p95(v5.latency(frozen[n], rows)),
        "slices": sl,
        "wrong": [(c["q"], c["lang"], c["group"]) for c, x in zip(cases, o, strict=True) if not x],
    }
pres = [not c.get("absent") for c in cases]
paired = {}
for n, o in res.items():
    if n == "meili":
        continue
    b = res["meili"]
    for label, mask in (("all", [True] * len(cases)), ("hit5", pres)):
        d, se = v5.me.paired_diff(
            [x for x, m in zip(b, mask, strict=True) if m],
            [x for x, m in zip(o, mask, strict=True) if m],
        )
        paired.setdefault(n, {})[label] = [
            round(d, 3),
            round(d - 1.96 * se, 3),
            round(d + 1.96 * se, 3),
        ]
    paired[n]["gained"] = [c["q"] for c, x, y in zip(cases, b, o, strict=True) if y and not x]
    paired[n]["lost"] = [c["q"] for c, x, y in zip(cases, b, o, strict=True) if x and not y]
out = {"frozen": frozen, "table": table, "paired_vs_meili": paired}
(OUT / "result-test-v5.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
for n, t in table.items():
    print(n, t["hit5"], t["hit5_ci95"], "absent", t["absent"], "all", t["all"], t["p50_p95_ms"])
for n, p in paired.items():
    print(n, "all", p["all"], "hit5", p["hit5"], "+", len(p["gained"]), "-", len(p["lost"]))
