"""BGE-M3 in place of e5, in the v1.9 hybrid and in Meilisearch's own hybrid search.

Experiment only: production does not change. Write-up:
docs/experiments/2026-12-17-bge-m3.md.

Two steps. Step 1 chooses every threshold on the dev set and writes them to a file. Step 2
reads that file and measures the locked test set once; it takes no threshold of its own.

  meilisearch --db-path /tmp/meili --http-addr 127.0.0.1:7700 --no-analytics &
  uv run python -m hakuba_search.bge_m3_eval --tune                       # eval_dev.json
  uv run python -m hakuba_search.bge_m3_eval --cases eval_test_v3.json    # test set, once

Methods (each one goes through production `suggest()` and its gate, as in evaluate.py,
except the two Meilisearch rows, which replace `rank()` as in meili_eval.py):

- `e5+ce`: v1.9 as it is: e5-small recall, cross-encoder + Platt, P >= 0.3. Not tuned again.
- `m3+ce@0.3`: the same pipeline with BGE-M3 dense in place of e5. Nothing else changes.
- `m3+ce`, `m3sparse+ce`, `m3mix+ce`: BGE-M3 dense, sparse (its lexical weights) and
  dense + 0.3 * sparse, each with the cross-encoder, P chosen on dev.
- `m3cos`: BGE-M3 dense with no cross-encoder, cosine threshold chosen on dev.
- `meili`: Meilisearch alone (meili_eval.py, `norm`, threshold 0.35 from its own dev run).
- `meili+m3`: Meilisearch hybrid search, BGE-M3 vectors as a user-provided embedder;
  semanticRatio and the ranking-score threshold chosen on dev.

Tuning rule (fusion_eval and meili_eval): the best hit@5 that gives no more wrong answers
for absent places than production lexical. Ties: the higher P or cosine (fewer guesses);
for Meilisearch the lower threshold, as in meili_eval.
"""

import argparse
import contextlib
import json
import statistics
import time
import urllib.error
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import numpy as np
from hakuba_api.places import semantic
from hakuba_api.places import suggest as suggest_mod
from hakuba_api.places.index import Entry, normalize
from hakuba_api.places.query_clean import clean_query
from hakuba_api.places.rerank import is_out_of_scope
from hakuba_api.places.suggest import load_index, suggest

from hakuba_search import meili_eval
from hakuba_search.embed import BASE_MODEL, Embedder, Hit, entry_text
from hakuba_search.evaluate import EVALS, NEAR, K, hit_at, mean_se, paired_diff
from hakuba_search.reranker import (
    DEFAULT_CROSS_MODEL,
    BiEncoder,
    CrossEncoderWrapper,
    HybridSearcher,
    PlattCalibrator,
)

M3 = "BAAI/bge-m3"
OUT = Path(__file__).parents[2] / "out" / "bge"
DEPTH = 15  # HybridSearcher's recall_k: candidates the cross-encoder rescores
PLATT = PlattCalibrator(0.224, -2.545)  # v1.9, fit on eval_dev
V19_P = 0.3  # v1.9's min_prob
PROBS = tuple(round(0.05 * i, 2) for i in range(1, 20))  # 0.05 … 0.95
COSINES = tuple(round(0.30 + 0.02 * i, 2) for i in range(31))  # 0.30 … 0.90
MEILI_T = tuple(round(0.05 * i, 2) for i in range(0, 20))  # 0 … 0.95
RATIOS = tuple(round(0.1 * i, 1) for i in range(0, 11))  # 0 (keyword only) … 1 (vector only)
SPARSE_W = 0.3  # dense + 0.3 * sparse, the BGE-M3 authors' example weight
MEILI_EMBEDDER = "bge"


# ---- BGE-M3 sparse: per-token weights, relu(linear(hidden state)), as the BGE-M3 paper


def sparse_score(q: dict[int, float], d: dict[int, float]) -> float:
    """Lexical matching score: the sum, over tokens in both texts, of the two weights."""
    if len(q) > len(d):
        q, d = d, q
    return float(sum(w * d[t] for t, w in q.items() if t in d))


class M3Sparse:
    """BGE-M3's sparse output, from the same weights as the dense one (one model in memory).

    The sparse head (`sparse_linear.pt`, a 1024 → 1 linear layer) sits beside the weights in
    the model's folder. Special tokens (cls, eos, pad, unk) get no weight, and a token that
    appears twice keeps its higher weight.
    """

    def __init__(self, entries: list[Entry], dense: Embedder, model: str = M3) -> None:
        import torch

        st = dense.model
        self._st = st
        path = _model_file(model, "sparse_linear.pt")
        state = torch.load(path, map_location="cpu")
        self._head = torch.nn.Linear(state["weight"].shape[1], 1)
        self._head.load_state_dict(state)
        tok = st.tokenizer
        self._skip = {tok.cls_token_id, tok.eos_token_id, tok.pad_token_id, tok.unk_token_id}
        self.ids = [e.id for e in entries]
        self.docs = self.weights([entry_text(e) for e in entries])

    def weights(self, texts: Sequence[str]) -> list[dict[int, float]]:
        import torch

        hidden = self._st.encode(list(texts), output_value="token_embeddings", batch_size=32)
        out = []
        for text, h in zip(texts, hidden, strict=True):
            ids = self._st.tokenizer(text, truncation=True, max_length=self._st.max_seq_length)[
                "input_ids"
            ]
            assert len(ids) == len(h), "tokens and hidden states must line up"
            with torch.no_grad():
                w = torch.relu(self._head(h.float().cpu())).squeeze(-1).tolist()
            vec: dict[int, float] = {}
            for t, x in zip(ids, w, strict=True):
                if t not in self._skip and x > 0:
                    vec[t] = max(vec.get(t, 0.0), x)
            out.append(vec)
        return out

    def scores(self, query: str) -> np.ndarray:
        q = self.weights([query])[0]
        return np.array([sparse_score(q, d) for d in self.docs])

    def search(self, query: str, k: int, min_score: float = 0.0) -> list[Hit]:
        return _top(self.ids, self.scores(query), k, min_score)


class M3Mix:
    """dense + SPARSE_W * sparse, the two BGE-M3 outputs added."""

    def __init__(self, dense: Embedder, sparse: M3Sparse) -> None:
        self.dense, self.sparse = dense, sparse

    def search(self, query: str, k: int, min_score: float = 0.0) -> list[Hit]:
        q = self.dense.model.encode([query], normalize_embeddings=True, convert_to_numpy=True)
        s = self.dense.matrix @ q[0] + SPARSE_W * self.sparse.scores(query)
        return _top(self.dense.ids, s, k, min_score)


def _top(ids: list[str], scores: np.ndarray, k: int, min_score: float) -> list[Hit]:
    top = np.argsort(-scores)[:k]
    return [Hit(ids[i], float(scores[i])) for i in top if scores[i] >= min_score]


def _model_file(repo: str, name: str) -> str:
    if Path(repo).is_dir():
        return str(Path(repo) / name)
    from huggingface_hub import hf_hub_download

    return hf_hub_download(repo, name)


# ---- the v1.9 hybrid path: suggest() with a semantic source and a threshold


class Cached:
    """Every candidate of a searcher for each query, scored once at threshold 0, so a
    threshold grid costs nothing. Cutting a sorted list at `t` and then at `k` gives what
    `search(q, k, t)` gives (Embedder, HybridSearcher and M3Sparse all sort, then filter)."""

    def __init__(self, searcher: BiEncoder | HybridSearcher) -> None:
        self._s = searcher
        self._hits: dict[str, list[Hit]] = {}

    def hits(self, q: str) -> list[Hit]:
        if q not in self._hits:
            self._hits[q] = self._s.search(q, DEPTH, 0.0)
        return self._hits[q]

    def at(self, t: float) -> Callable[[str, int], list[str]]:
        return lambda q, k: [h.id for h in self.hits(q) if h.score >= t][:k]


def suggest_oks(
    cases: list[dict[str, Any]], ids: Callable[[str, int], list[str]] | None
) -> list[bool]:
    """Right or wrong for each case, through production suggest(); `ids` None is lexical."""
    semantic.semantic_ids = ids or (lambda q, k: [])
    suggest_mod.clear_cache()  # its key holds id() of the source, which Python reuses
    out = []
    for c in cases:
        page = list(suggest(c["q"], NEAR, K, use_photon=False))
        out.append(not page if c.get("absent") else hit_at(c, page, K))
    return out


# ---- Meilisearch hybrid


def build_meili(entries: list[Entry], vectors: np.ndarray) -> str:
    """meili_eval's `norm` index, with each entry's BGE-M3 vector as `_vectors.bge`."""
    uid = "places_norm_bge"
    with contextlib.suppress(urllib.error.HTTPError, RuntimeError):  # no index yet
        meili_eval.wait(meili_eval.call("DELETE", f"/indexes/{uid}"))
    meili_eval.wait(meili_eval.call("POST", "/indexes", {"uid": uid, "primaryKey": "pk"}))
    settings = {
        "searchableAttributes": meili_eval.SEARCHABLE,
        "embedders": {
            MEILI_EMBEDDER: {"source": "userProvided", "dimensions": int(vectors.shape[1])}
        },
    }
    meili_eval.wait(meili_eval.call("PATCH", f"/indexes/{uid}/settings", settings))
    docs = [
        {
            "pk": i,
            "name": normalize(e.name),
            "name_ja": normalize(e.name_ja or ""),
            "aliases": [normalize(a) for a in e.aliases],
            "readings": [normalize(r) for r in e.readings],
            "_vectors": {MEILI_EMBEDDER: [round(float(x), 6) for x in vectors[i]]},
        }
        for i, e in enumerate(entries)
    ]
    meili_eval.wait(meili_eval.call("POST", f"/indexes/{uid}/documents", docs))
    return uid


def hybrid_body(q: str, vector: list[float], ratio: float, limit: int) -> dict[str, Any]:
    return {
        "q": normalize(q),
        "vector": vector,
        "hybrid": {"embedder": MEILI_EMBEDDER, "semanticRatio": ratio},
        "limit": limit,
        "showRankingScore": True,
        "matchingStrategy": meili_eval.STRATEGY,
    }


def meili_hybrid_hits(
    uid: str, cases: list[dict[str, Any]], dense: Embedder, ratio: float
) -> list[list[tuple[int, float]]]:
    out = []
    for c in cases:
        q = clean_query(c["q"])  # the same front door as production suggest()
        if is_out_of_scope(q):
            out.append([])
            continue
        v = dense.model.encode([dense.query + q], normalize_embeddings=True)[0]
        res = meili_eval.call(
            "POST", f"/indexes/{uid}/search", hybrid_body(q, v.tolist(), ratio, K)
        )
        out.append([(h["pk"], h["_rankingScore"]) for h in res["hits"]])
    return out


def meili_oks(
    cases: list[dict[str, Any]], hits: list[list[tuple[int, float]]], entries: list[Entry], t: float
) -> list[bool]:
    return [
        meili_eval.outcome(c, meili_eval.at_threshold(h, entries, t))
        for c, h in zip(cases, hits, strict=True)
    ]


# ---- tuning and reporting


def counts(oks: list[bool], cases: list[dict[str, Any]]) -> tuple[int, int]:
    """(present hits, absent right)."""
    hit = sum(o for o, c in zip(oks, cases, strict=True) if not c.get("absent"))
    absent = sum(o for o, c in zip(oks, cases, strict=True) if c.get("absent"))
    return hit, absent


def pick(
    grid: list[tuple[Any, list[bool]]],
    cases: list[dict[str, Any]],
    floor: int,
    key: Callable[[Any], Any],
) -> Any:
    """The setting with the best hit@5 among those with at least `floor` absent right;
    `key(setting)` breaks ties (higher wins). None when no setting keeps the floor."""
    ok = [(counts(o, cases)[0], key(s), s) for s, o in grid if counts(o, cases)[1] >= floor]
    return max(ok, key=lambda x: (x[0], x[1]))[2] if ok else None


def report(name: str, oks: list[bool], cases: list[dict[str, Any]]) -> str:
    present = [float(o) for o, c in zip(oks, cases, strict=True) if not c.get("absent")]
    hit, absent = counts(oks, cases)
    m, se = mean_se(present)
    n_abs = len(cases) - len(present)
    return f"{name:12} hit@5 {hit}/{len(present)} ({m:.3f} ± {se:.3f})  absent {absent}/{n_abs}"


def diff_line(a: str, b: str, oa: list[bool], ob: list[bool], qs: list[str]) -> str:
    d, se = paired_diff(oa, ob)
    gained = [q for q, x, y in zip(qs, oa, ob, strict=True) if y and not x]
    lost = [q for q, x, y in zip(qs, oa, ob, strict=True) if x and not y]
    return f"{a} → {b}: {d:+.3f} ± {se:.3f}  gained {gained}  lost {lost}"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--cases", default="eval_dev.json")
    p.add_argument("--tune", action="store_true", help="choose thresholds (dev set only)")
    p.add_argument("--settings", type=Path, default=OUT / "settings.json")
    p.add_argument("--no-meili", action="store_true", help="skip the two Meilisearch rows")
    p.add_argument("--m3", default=M3, help="BGE-M3 name or local folder")
    p.add_argument("--e5", default=BASE_MODEL)
    p.add_argument("--cross", default=DEFAULT_CROSS_MODEL)
    args = p.parse_args()
    if args.tune and args.cases != "eval_dev.json":
        raise SystemExit("--tune runs on eval_dev.json only")
    if not args.tune and args.cases == "eval_dev.json":
        raise SystemExit("the dev set is for --tune; pass --cases eval_test_v3.json")
    chosen: dict[str, Any] = {} if args.tune else json.loads(args.settings.read_text())

    entries = load_index()
    cases = json.loads((EVALS / args.cases).read_text())["cases"]
    qs = [c["q"] for c in cases]
    t0 = time.perf_counter()
    e5 = Embedder(entries, args.e5)
    m3 = Embedder(entries, args.m3)
    sparse = M3Sparse(entries, m3, args.m3)
    cross = CrossEncoderWrapper(args.cross)
    print(f"models loaded and {len(entries)} entries embedded in {time.perf_counter() - t0:.0f} s")

    def ce(bi: BiEncoder) -> HybridSearcher:
        return HybridSearcher(entries, bi, cross, PLATT, recall_k=DEPTH)

    searchers: dict[str, BiEncoder | HybridSearcher] = {
        "e5+ce": ce(e5),
        "m3+ce": ce(m3),
        "m3sparse+ce": ce(sparse),
        "m3mix+ce": ce(M3Mix(m3, sparse)),
        "m3cos": m3,
    }
    sources = {name: Cached(s) for name, s in searchers.items()}
    lexical = suggest_oks(cases, None)
    floor = counts(lexical, cases)[1]
    rows: dict[str, list[bool]] = {"lexical": lexical}
    ms: dict[str, list[float]] = {}

    # fixed settings, never tuned: v1.9 with e5, and v1.9 with BGE-M3 swapped in
    rows["e5+ce"] = suggest_oks(cases, sources["e5+ce"].at(V19_P))
    rows["m3+ce@0.3"] = suggest_oks(cases, sources["m3+ce"].at(V19_P))

    for name in ("m3+ce", "m3sparse+ce", "m3mix+ce", "m3cos"):
        grid_vals = COSINES if name == "m3cos" else PROBS
        if args.tune:
            grid = [(t, suggest_oks(cases, sources[name].at(t))) for t in grid_vals]
            chosen[name] = pick(grid, cases, floor, key=lambda t: t)
        if chosen.get(name) is not None:
            rows[name] = suggest_oks(cases, sources[name].at(chosen[name]))

    if not args.no_meili:
        uid = meili_eval.build(entries, "norm")
        meili_hits = [meili_eval.meili_search(uid, "norm", q, K) for q in qs]
        rows["meili"] = meili_oks(cases, meili_hits, entries, 0.35)  # its own dev choice
        huid = build_meili(entries, m3.matrix)
        ratios = RATIOS if args.tune else (chosen["meili+m3"][0],)
        by_ratio = {r: meili_hybrid_hits(huid, cases, m3, r) for r in ratios}
        if args.tune:
            grid = [
                ((r, t), meili_oks(cases, by_ratio[r], entries, t)) for r in ratios for t in MEILI_T
            ]
            chosen["meili+m3"] = pick(grid, cases, floor, key=lambda s: (-s[1], -s[0]))
        if chosen.get("meili+m3") is not None:
            r, t = chosen["meili+m3"]
            rows["meili+m3"] = meili_oks(cases, by_ratio[r], entries, t)
            start = time.perf_counter()
            meili_hybrid_hits(huid, cases, m3, r)
            ms["meili+m3"] = [(time.perf_counter() - start) * 1000 / len(cases)]

    for name, s in searchers.items():  # one query's semantic step: embed, search, rescore
        t_ms = []
        for q in qs[:20]:
            start = time.perf_counter()
            s.search(q, DEPTH, 0.0)
            t_ms.append((time.perf_counter() - start) * 1000)
        ms[name] = t_ms

    print(f"cases={args.cases} n={len(cases)} settings={chosen}")
    for name, oks in rows.items():
        print(report(name, oks, cases))
    print("paired differences over all cases (± one standard error):")
    names = list(rows)
    for base in ("lexical", "e5+ce", "meili"):
        if base in rows:
            for name in names[names.index(base) + 1 :]:
                print("  " + diff_line(base, name, rows[base], rows[name], qs))
    print("semantic step ms p50:", {k: round(statistics.median(v), 1) for k, v in ms.items()})
    for name, oks in rows.items():
        print(f"wrong, {name}:", [q for q, o in zip(qs, oks, strict=True) if not o])

    OUT.mkdir(parents=True, exist_ok=True)
    if args.tune:
        args.settings.write_text(json.dumps(chosen))
        print(f"wrote {args.settings}")
    out = OUT / f"{Path(args.cases).stem}.json"
    out.write_text(json.dumps({"queries": qs, "settings": chosen, **rows}, ensure_ascii=False))
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
