# Experiment: Meilisearch vs BGE-M3 place search on the v4 sets

Date: 2026-12-18. Experiment only: nothing in the API or the Worker changed, nothing was deployed.

## Conclusion

1. **Meilisearch alone is the strongest single method.** On test v4 it finds 68 of 80 places in the top 5 and gives all 20 absent places an empty page: 88 of 100 right, against 79 for the hand-written lexical matcher (+0.09 ± 0.038, paired).
2. **BGE-M3 alone is not usable as a search.** Every query has a nearest place, so to keep absent places empty its cutoff has to be high (cosine 0.74, chosen on dev), and then it finds only 32 of 80.
3. **Adding BGE-M3 to Meilisearch gave no measurable gain on test.** RRF fusion: 69/80 and 19/20, the same 88/100 (+0.00 ± 0.025: 3 gained, 3 lost). Meilisearch's native hybrid did worse (81/100). On dev the fusion was ahead by +0.04 ± 0.024; that gain did not hold on test.
4. **Test v4 is no longer blind.** It has now been scored twice: once earlier today (production lexical vs production lexical + BGE-M3 Worker) and once here for the five configs below. Any further choice made on it is tuning on the test.

## Setup

- **Data:** the committed place index (`load_index()`, 1,015 entries), the same snapshot the Worker's vectors were made from.
- **Front door for every method:** production `clean_query` and the out-of-region rule (Niseko, Nozawa, ...), then the method. An absent place counts as right only with an empty page.
- **Meilisearch:** 1.57.0 (Homebrew, already installed), local on 127.0.0.1:7700. The `norm` variant from the 2026-12-17 experiment: production `normalize()` on both sides, searchable `name`, `name_ja`, `aliases`, `readings`, matching strategy `last`. Cutoff: ranking score.
- **BGE-M3:** the open `BAAI/bge-m3` weights, local, fp32 (the model `export_vectors.py` used for the Worker's place vectors). Production serves the same model through Workers AI with int8 place vectors, so scores can differ slightly. Cutoff: cosine.
- **Hybrids:**
  - *native:* Meilisearch `hybrid` with a `userProvided` embedder holding the same BGE-M3 place vectors; the query vector is sent with the search. Tuned: `semanticRatio` 0.1 … 0.9 and a ranking-score cutoff.
  - *RRF:* reciprocal rank fusion of the Meilisearch and BGE-M3 lists (top 20 each), each list cut first. Tuned: both cutoffs and k ∈ {10, 60}.
  - *fill:* Meilisearch first, BGE-M3 only in empty slots (the shape production uses). It gave the same pages as RRF on both sets, so it is not listed separately.
- **Tuning rule (dev only, fixed before test):** the best hit@5 that gets no more absent places wrong than the hand-written lexical matcher on dev (19/20; SPEC v1.3: a wrong place for a missing one is the worst answer); ties go to the stricter config. Chosen: Meilisearch t = 0.45; BGE-M3 cosine ≥ 0.74; native ratio 0.2, t = 0.80; RRF Meilisearch t = 0.65, cosine ≥ 0.74, k = 10.
- **Statistics:** 95% Wilson intervals; paired differences over the same queries, ± one standard error.

## Results

hit@5 over 80 present places, absent right over 20, all right over 100. Latency is per query on the M1 Mac (p50 / p95): Meilisearch is one HTTP call to the local server; BGE-M3 is the local query embedding (it dominates); hybrids add the two in parallel, native adds the call after the embedding.

### dev v4 (tuning)

| Method | hit@5 (95% CI) | Absent right | All right | p50 / p95 ms |
|---|---|---|---|---|
| Lexical (reference, not a candidate) | 66/80 (0.73–0.89) | 19/20 | 85 | 19 / 40 |
| (a) Meilisearch | 68/80 (0.76–0.91) | 19/20 | 87 | 1.0 / 1.8 |
| (b) BGE-M3 | 41/80 (0.41–0.62) | 19/20 | 60 | 37 / 46 |
| (c) native hybrid | 65/80 (0.71–0.88) | 19/20 | 84 | 40 / 49 |
| (c) RRF | 72/80 (0.82–0.95) | 19/20 | 91 | 37 / 46 |

### test v4 (scored once per config)

| Method | hit@5 (95% CI) | Absent right (95% CI) | All right (95% CI) | p50 / p95 ms |
|---|---|---|---|---|
| Lexical (reference) | 61/80 (0.66–0.84) | 18/20 (0.70–0.97) | 79 (0.70–0.86) | 20 / 43 |
| Production: lexical + BGE-M3 Worker (reference, scored earlier today) | 68/80 (0.76–0.91) | 15/20 | 83 | see note |
| (a) Meilisearch | 68/80 (0.76–0.91) | 20/20 (0.84–1.00) | 88 (0.80–0.93) | 1.1 / 1.6 |
| (b) BGE-M3 | 32/80 (0.30–0.51) | 19/20 (0.76–0.99) | 51 (0.41–0.61) | 38 / 43 |
| (c) native hybrid | 65/80 (0.71–0.88) | 16/20 (0.58–0.92) | 81 (0.72–0.88) | 40 / 46 |
| (c) RRF | 69/80 (0.77–0.92) | 19/20 (0.76–0.99) | 88 (0.80–0.93) | 38 / 43 |

Production row: Photon off, semantic timeout raised from 300 ms to 2 s so the Mac's network did not decide a case; from the Mac the Worker call took p50 241 / p95 691 ms (45 of 116 calls over 300 ms). SPEC v1.12 measured p50 78 / p95 153 ms from the API in `hnd1`.

### Paired differences on test v4

| Change | All right (n = 100) | hit@5 (n = 80) | Gained | Lost |
|---|---|---|---|---|
| Meilisearch − lexical | +0.090 ± 0.038 | +0.087 ± 0.044 | 12 | 3 |
| BGE-M3 − Meilisearch | −0.370 ± 0.054 | −0.450 ± 0.064 | 3 | 40 |
| native − Meilisearch | −0.070 ± 0.033 | −0.037 ± 0.033 | 2 | 9 |
| RRF − Meilisearch | +0.000 ± 0.025 | +0.013 ± 0.028 | 3 | 3 |

RRF over Meilisearch gained Satomi bus stop, 白馬阿爾卑斯飯店, White Hil Lodge and lost Happo One ski resort, Kirikubo entrance, Hakuba Crystal Lake Hotel.

## Limits

- One run per config; the Mac was also running the agent eval, so latencies are rough.
- The absent floor makes BGE-M3 alone look worst: without a cutoff it would find more places but answer every absent query.
- Native hybrid needed a high ranking-score cutoff (0.80) on dev to keep absent places empty, and on test it still gave 4 absent places a page.
- Scripts: [`meili_bge.py`](../../ml/search/experiments/2026-12-18-search/meili_bge.py) (this experiment) and [`search_v4.py`](../../ml/search/experiments/2026-12-18-search/search_v4.py) (the production reference) reuse `meili_eval.py` and `evaluate.py`.
