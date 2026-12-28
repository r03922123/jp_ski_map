# ml/search: semantic place search

Embedding retrieval beside the API's lexical index, its fine-tuning, and its evals.
Design and acceptance: [SPEC-place-search.md v1.4](../../docs/specs/SPEC-place-search.md).

| File | What it does |
|---|---|
| `src/hakuba_search/embed.py` | Embeds the 1,100 index entries (`name \| name_ja \| aliases \| detail`) with `intfloat/multilingual-e5-small`; exact cosine search as one matrix product |
| `src/hakuba_search/server.py` | The local server the API calls when `HAKUBA_SEMANTIC_URL` is set |
| `src/hakuba_search/synth.py` | Synthetic (query, entry) pairs from the index: typos, dropped area words, romaji readings, Chinese characters, stop and resort words; split 80/20 by entry |
| `src/hakuba_search/finetune.py` | Contrastive fine-tune (MultipleNegativesRankingLoss, each query with a hard negative, no duplicate entries per batch; stops if the data leaks) on the Mac's GPU (MPS) |
| `src/hakuba_search/leakage.py`, `textsim.py` | Checks training data against the blind sets, and makes hard negatives ([SPEC-model-registry](../../docs/specs/SPEC-model-registry.md)) |
| `src/hakuba_search/blindsets.py`, `gate.py`, `cases.py` | The sealed sets, and the gate that scores a candidate against production on one, once |
| `src/hakuba_search/registry.py`, `artefact.py`, `calibrate_platt.py` | Which model may serve; the reranker as one hashed folder; its calibration and drift check |
| `src/hakuba_search/calibrate.py` | Per-model cosine threshold: the lowest score whose top-1 answers on the dev split are ≥ 90% correct. Fine-tuning moves the score scale (0.9127 → 0.5387), so a threshold never carries over between models |
| `src/hakuba_search/evaluate.py` | lexical vs semantic vs hybrid on `evals/hard_queries.json` (40 hand-written queries) and the API's `booking_eval.json` regression set; logs to MLflow |
| `src/hakuba_search/fusion.py`, `fusion_eval.py` | [Latest data and RRF experiment](../../docs/experiments/2026-12-09-latest-data-and-rrf.md) (SPEC v1.11): rank fusion of lexical and embedding results, with two floors; compare with production lexical on any data snapshot |
| `src/hakuba_search/ann_corpus.py`, `ann_bench.py`, `ann_ablation.py` | [Exact vs HNSW experiment](../../docs/experiments/2026-12-09-exact-vs-hnsw.md) (SPEC v1.10): collect and embed Japan's lodgings into `out/ann/`, then compare recall, hit@5 and search time |

## Commands

```bash
uvx --from 'uv==0.9.30' uv sync                       # once; downloads torch and the model on first use
uv run pytest -q                                       # unit tests (synthetic pairs, eval predicates)
uv run python -m hakuba_search.calibrate               # base model's threshold on the dev split
uv run python -m hakuba_search.evaluate --min-score 0.9127   # base model, all three modes
uv run python -m hakuba_search.finetune                # writes models/e5-hakuba (gitignored)
uv run python -m hakuba_search.calibrate --model models/e5-hakuba          # → 0.5387
uv run python -m hakuba_search.evaluate --model models/e5-hakuba --min-score 0.5387
uv run python -m hakuba_search.server --port 8032 --embedder e5-hakuba --candidate   # ids from ml/registry/models.json
HAKUBA_SEMANTIC_URL=http://127.0.0.1:8032 uv run --project ../../services/api fastapi dev ../../services/api/src/hakuba_api/main.py --port 8030
uv run --with duckdb python -m hakuba_search.ann_corpus     # exact vs HNSW: build the corpus (~2 min)
uv run --with faiss-cpu python -m hakuba_search.ann_bench   # ...then compare
uv run mlflow ui --backend-store-uri sqlite:///mlflow.db  # compare runs
```

## Results

Numbers and caveats: [SPEC-place-search.md v1.4](../../docs/specs/SPEC-place-search.md); MLflow (`mlflow.db`, gitignored) has every run.

## Caveats

- The hard set has 20 queries (40 until ADR-0010 dropped its food and konbini cases), so one query is 5 points. The same author wrote it and the synthetic rules, so gains on groups the rules target (Chinese resort words) partly measure that overlap, not only generalisation. The synthetic dev split (unseen entries) is the cleaner signal for the fine-tune.
- Latency numbers were taken while other jobs loaded the Mac (load average 25–40), so they are upper bounds.
