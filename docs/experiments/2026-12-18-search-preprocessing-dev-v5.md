# Search pre-processing fixes on dev v5 (2026-12-18)

Dev v5 only (`ml/search/evals/eval_dev_v5.json` at `8a993d0`: 80 findable, 20 absent; EN 40, JA 25, zh-TW 18, zh-CN 17; 20 tagged `doubt`). Test v5 was not run. Local only: Meilisearch 1.57 (Homebrew), BGE-M3 open weights in fp32; no production code or Worker change.

**Every number here was tuned and reported on the same 100 cases, so all of them are optimistic.** Use them to pick a config, not to state an accuracy.

## Conclusion

1. **The biggest fix is how BGE-M3 says "no result".** Abstaining when the top-1 and top-2 places score within 0.03 of each other, instead of using one absolute cosine cutoff, takes BGE-M3 alone from 17 to 58 of 80 while every absent place stays empty.
2. **One vector per name variant and dropping `| Hotel` made BGE-M3 worse**, not better (58 → 52 and 58 → 49 with the same kind of abstention).
3. **Character folding and production's typo setting changed nothing measurable in Meilisearch** (55/80, 20/20 for all four variants). Folding changes the top 3 for 10 queries, but not whether the target is in the top 5.
4. **Meilisearch first, BGE-M3 only when Meilisearch is unsure (cascade) is best: 67/80, 20/20.** RRF fusion gives the same pages. +0.15 hit@5 over Meilisearch alone (95% CI +0.07 to +0.23), 12 gained, 0 lost.
5. **No single value of production's 0.92 gate works for BGE-M3.** No true cross-script match reaches 0.92; any value low enough to let real matches through lets in more wrong ones.

## Each fix on its own (tuned on dev v5)

Rule: the best hit@5 that keeps every absent place empty (the lexical matcher's 20/20 on this set); ties go to the stricter setting.

| Meilisearch variant | Cutoff | hit@5 | Absent |
|---|---|---|---|
| `norm` (2026-12-17 setup) | 0.35 | 55/80 | 20/20 |
| + typo from 4 letters (production's rule) | 0.35 | 55/80 | 20/20 |
| + Simplified/Traditional/Japanese folding, 酒店/饭店/宾馆 → ホテル | 0.35 | 55/80 | 20/20 |
| both | 0.35 | 55/80 | 20/20 |

| BGE-M3 place vectors | Absolute cutoff | Top-1 − top-2 gap | Both |
|---|---|---|---|
| one per place, `name \| name_ja \| aliases \| detail` (production) | 17/80 (≥ 0.80) | **58/80** (gap ≥ 0.03) | 58/80 (≥ 0.50, gap ≥ 0.03) |
| one per place, no `detail` | 20/80 | 38/80 | 49/80 |
| one per name variant, max over them, no `detail` | 37/80 | 50/80 | 52/80 |

All rows keep 20/20 absent.

## The four methods (best variant of each part)

| Method | Config | hit@5 (95% CI) | Absent | All right | p50 / p95 ms |
|---|---|---|---|---|---|
| Lexical (reference) | production, semantic off | 37/80 (0.36–0.57) | 20/20 | 57 | 21 / 44 |
| Meilisearch alone | `norm`, cutoff 0.35 | 55/80 (0.58–0.78) | 20/20 | 75 | 1.4 / 2.9 |
| BGE-M3 alone | production vectors, ≥ 0.30, gap ≥ 0.03 | 58/80 (0.62–0.81) | 20/20 | 78 | 42 / 48 |
| Cascade | Meilisearch ≥ 0.35; BGE-M3 added when Meilisearch's best < 0.95; BGE ≥ 0.50, gap ≥ 0.05 | **67/80 (0.74–0.90)** | 20/20 | 87 | 42 / 48 |
| RRF | Meilisearch ≥ 0.35, BGE ≥ 0.50, gap ≥ 0.05, k = 10, BGE weight 0.5 | 67/80 (0.74–0.90) | 20/20 | 87 | 42 / 48 |

Latency: Meilisearch is one local HTTP call; BGE-M3 is the local query embedding (the hosted Worker was measured at p50 78 ms from `hnd1`). Combined methods run both in parallel.

Paired difference with Meilisearch alone (95% CI):

| Method | All 100 | hit@5 (80) |
|---|---|---|
| Lexical | −0.18 (−0.26 to −0.10) | −0.225 (−0.32 to −0.13) |
| BGE-M3 alone | +0.03 (−0.07 to +0.13) | +0.04 (−0.09 to +0.17) |
| Cascade / RRF | +0.12 (+0.06 to +0.18) | +0.15 (+0.07 to +0.23) |

### Slices (hit@5; absent places were all right in every slice)

| Slice | Lexical | Meilisearch | BGE-M3 | Cascade |
|---|---|---|---|---|
| EN (32) | 20 | 26 | 23 | 30 |
| JA (20) | 13 | 17 | 15 | 18 |
| zh-CN (14) | 1 | 6 | 10 | 10 |
| zh-TW (14) | 3 | 6 | 10 | 9 |
| lodging (40) | 29 | 30 | 30 | 36 |
| stop (25) | 8 | 17 | 19 | 21 |
| resort (15) | 0 | 8 | 9 | 10 |
| clean labels (60) | 36 | 50 | 47 | 55 |
| `doubt` labels (20) | 1 | 5 | 11 | 12 |

Cascade's remaining Chinese and Japanese misses: 爺ヶ岳, いわたけスキー場, 星之家民宿, 白馬冰河飯店, 黑部景觀飯店, 栂池纜車山麓站, 白馬佐野坂度假區, 白马五龙馆酒店, 榉木酒店, 和田野门户站, 八方第三停车场. Not analysed one by one.

## Production's 0.92 cross-script gate

The top 5 BGE-M3 candidates (production vectors) that are lodging or bus stops and share no word with the query:

| Cutoff | True targets kept (of 27) | Wrong places kept (of 318) |
|---|---|---|
| 0.92 (production) | 0 | 0 |
| 0.80 | 2 | 4 |
| 0.75 | 6 | 16 |
| 0.70 | 11 | 34 |
| 0.60 | 20 | 127 |

True cross-script matches score 0.42–0.82 (median 0.69); wrong ones reach 0.83. **Suggestion:** an absolute value cannot separate them. If one number must stay, 0.80 is the most it can do (2 found, 4 wrong). The gap rule above is the better replacement. Not changed in code.

## How it was built

- Scripts: [`v5_dev.py`](../../ml/search/experiments/2026-12-18-search/v5_dev.py) (dev tuning) and [`v5_score.py`](../../ml/search/experiments/2026-12-18-search/v5_score.py) (test, reads [`frozen-v5.json`](../../ml/search/experiments/2026-12-18-search/frozen-v5.json)). It reuses `meili_eval.py` (index, HTTP, `matches`) and production's `clean_query`, out-of-region rule, `names_a_place`.
- Character folding: a 3,048-character Traditional → Simplified map made with macOS ICU (`Hant-Hans`, through JavaScript for Automation, [`hant2hans.js`](../../ml/search/experiments/2026-12-18-search/hant2hans.js); nothing installed), plus 41 Japanese forms by hand (沢→泽, 駅→驿, 乗→乘, ...). Index and query are folded the same way.
- Grid sizes: Meilisearch cutoff 0–0.95; BGE cutoff 0.30–0.90, gap 0–0.15; cascade trigger 0–0.95; RRF k ∈ {10, 30, 60}, BGE weight ∈ {0.5, 1, 2}. So many settings were tried on 100 cases that the winners partly fit noise.

## Frozen config for test v5 (written before test v5 was run)

Frozen on 2026-12-18 from the dev v5 table above, at commit `8a993d0` (`eval_test_v5.json`, 200 cases). No setting below changes after the test run.

| Method | Config |
|---|---|
| Lexical (reference) | production `suggest()`, semantic off, Photon off |
| Meilisearch alone | `norm` variant (production `normalize()` both sides, no folding, default typo settings), ranking-score cutoff 0.35, matching strategy `last` |
| BGE-M3 alone | local `BAAI/bge-m3` fp32, one vector per place from `name \| name_ja \| aliases \| detail` (production's text); show results ≥ 0.30 only when top-1 − top-2 ≥ 0.03, else empty |
| Cascade | Meilisearch as above; if its best score is under 0.95 (or it has nothing), add BGE-M3 results (≥ 0.50, only when top-1 − top-2 ≥ 0.05) after Meilisearch's |
| RRF | Meilisearch ≥ 0.35 and BGE-M3 (≥ 0.50, gap ≥ 0.05), k = 10, Meilisearch weight 1, BGE-M3 weight 0.5 |

All methods: production `clean_query` and out-of-region rule first; top 5; an absent place is right only with an empty page.

## Test v5 results (scored once, 2026-12-18, with the frozen config above)

`eval_test_v5.json`: 160 findable, 40 absent; EN 80, JA 50, zh-TW 35, zh-CN 35; 37 tagged `doubt`. Test v5 has now been used once; any further change scored on it is tuning on the test.

| Method | hit@5 (95% CI) | Absent right (95% CI) | All right (95% CI) | p50 / p95 ms |
|---|---|---|---|---|
| Lexical (reference) | 92/160 (0.50–0.65) | 40/40 (0.91–1.00) | 132/200 (0.59–0.72) | 20 / 41 |
| Meilisearch alone | 125/160 (0.71–0.84) | 40/40 (0.91–1.00) | 165/200 (0.77–0.87) | 1.4 / 2.2 |
| BGE-M3 alone | 120/160 (0.68–0.81) | 37/40 (0.80–0.97) | 157/200 (0.72–0.84) | 41 / 46 |
| **Cascade** | **142/160 (0.83–0.93)** | 38/40 (0.83–0.99) | **180/200 (0.85–0.94)** | 41 / 46 |
| RRF | 142/160 (0.83–0.93) | 38/40 (0.83–0.99) | 180/200 (0.85–0.94) | 41 / 46 |

Paired difference with Meilisearch alone (95% CI):

| Method | All 200 | hit@5 (160) | Gained | Lost |
|---|---|---|---|---|
| Lexical | −0.165 (−0.22 to −0.11) | −0.206 (−0.28 to −0.13) | 4 | 37 |
| BGE-M3 alone | −0.040 (−0.11 to +0.03) | −0.031 (−0.11 to +0.05) | 18 | 26 |
| Cascade / RRF | **+0.075 (+0.03 to +0.12)** | **+0.106 (+0.06 to +0.15)** | 17 | 2 |

The cascade's 2 losses are absent places that now get a page: 松本城 (JA) and 松本站 (zh-CN), both outside the valley.

Slices (hit@5, then absent right):

| Slice | Lexical | Meilisearch | BGE-M3 | Cascade |
|---|---|---|---|---|
| EN | 49/64, 16/16 | 56/64, 16/16 | 54/64, 16/16 | 62/64, 16/16 |
| JA | 33/40, 10/10 | 35/40, 10/10 | 30/40, 8/10 | 37/40, 9/10 |
| zh-CN | 3/28, 7/7 | 15/28, 7/7 | 14/28, 6/7 | 20/28, 6/7 |
| zh-TW | 7/28, 7/7 | 19/28, 7/7 | 22/28, 7/7 | 23/28, 7/7 |
| lodging | 57/80 | 68/80 | 70/80 | 77/80 |
| stop | 31/52 | 41/52 | 37/52 | 44/52 |
| resort | 4/28 | 16/28 | 13/28 | 21/28 |
| absent | 40/40 | 40/40 | 37/40 | 38/40 |
| clean labels | 82/123, 40/40 | 107/123, 40/40 | 101/123, 37/40 | 116/123, 38/40 |
| `doubt` labels | 10/37 | 18/37 | 19/37 | 26/37 |

Cascade's Chinese and Japanese misses (not analysed one by one): 栂池高原スキー場, いわたけ, ハクバ47, 岩岳雪場, 白馬火車站, 白馬高原大飯店, 八方空中纜車, 白馬綠色廣場飯店, 栂池滑雪度假区, 白马47滑雪场, 白马枞木酒店, 白马山之酒店, 界阿尔卑斯酒店, 白马太阳谷酒店, 白马公园酒店, 白马全景酒店.

The dev v5 gain (+0.15 hit@5) shrank to +0.106 on test, as expected after tuning on dev; it still holds with a 95% CI above zero. BGE-M3 is the local fp32 model; production would call Workers AI (int8 place vectors, p50 78 ms from `hnd1`).

## Vertex AI Search as a comparison arm (protocol written before any run)

**Status: run 2026-12-18; results below the protocol.** The protocol was fixed before Vertex AI Search saw dev or test v5.

Why: a managed commercial search service is the obvious "why not just use Google?" baseline. It is a comparison arm, **not ground truth**: Google's answers are scored against the same human labels as every other arm, and where it disagrees with a label it is just another system that may be wrong.

| Item | Choice |
|---|---|
| Service | Vertex AI Search (Discovery Engine API v1), project `jp-ski-map`, location `global`, Standard edition, generic search app over one structured data store |
| Records | the same 1,015 places from `load_index()`, fields `name`, `name_ja`, `aliases`, `detail`, plus `text` = `name \| name_ja \| aliases \| detail` (the exact text BGE-M3 embeds); all searchable, nothing boosted |
| Settings | Google's defaults (spell correction and query expansion on auto); no synonyms, boosts or tuning |
| Front door | production `clean_query` and out-of-region rule first, like every other arm |
| Abstention ("no such place") | the request's own `relevanceThreshold`; an empty page means "not found". The level is chosen on **dev v5 only**, with the rule used for every other arm: best hit@5 that keeps every absent place empty (20/20), ties to the stricter level |
| Test | test v5 run **once** with the frozen level (`frozen-vertex.json`); the script refuses a second run |
| Scoring | `meili_eval.outcome`, top 5; hit@5 on 160, absent right on 40, all right on 200, Wilson 95% CI; slices by language, category and `doubt` |
| Paired difference | vs the cascade (main comparison) and vs Meilisearch alone, same paired-difference CI as above. The cascade's pages are rebuilt from `raw-test-v5.json`, and the script stops unless they reproduce 180/200 (Meilisearch 165/200) |
| Latency | wall time of each HTTPS call from the machine that runs it (a network round trip, unlike the local arms) |
| Cost | list price $1.50 per 1,000 queries (Standard edition, pricing page 2026-12-18); about 460 dev and 180 test queries. The page also lists 10,000 free queries per account per month |
| Label check (pooling) | queries where Vertex AI Search and the cascade return the **same top-1** and the label disagrees (including absent places where both return a page). These go to human review; no label is changed by this step |

Script: [`vertex_v5.py`](../../ml/search/experiments/2026-12-18-search/vertex_v5.py) (`setup`, `dev`, `test`).

### Vertex AI Search results

Dev v5 chose `relevanceThreshold` **MEDIUM** (hit@5 67/80, absent 20/20, 87/100; LOW kept only 14/20 absent places empty). The first test attempt hit Google's per-minute search quota (HTTP 429) before any page was saved or scored; the script now waits and retries on 429, and test v5 was rerun with the same frozen level, so it was still scored once (`frozen-vertex.json` records both).

| Test v5 (n = 200) | hit@5 (160) | Absent right (40) | All right (200) | p50 / p95 |
|---|---|---|---|---|
| Meilisearch alone | 125 | 40 | 165 | 1.4 ms (local) |
| Cascade (frozen) | 142 | 38 | 180 (0.84–0.94) | 41 ms (local) |
| **Vertex AI Search, MEDIUM** | **141** (0.82–0.92) | **40** | **181** (0.86–0.94) | 154 / 417 ms (HTTPS from Taiwan) |

- **Vertex vs cascade:** all right +0.005 (95% CI -0.044 to +0.054), hit@5 -0.006 (-0.065 to +0.053); 13 questions only Vertex gets, 12 only the cascade gets. No measurable difference.
- **Vertex vs Meilisearch alone:** all right +0.080 (+0.022 to +0.138).
- **By language (hit@5):** en 60/64, ja 36/40, zh-TW 25/28, zh-CN 20/28 (cascade: 62/64, 37/40, 23/28, 20/28); every absent place right in every language.
- **Label check:** no question where Vertex and the cascade share a top-1 that the label disagrees with, so pooling flags no label for review.
- **Cost:** 174 test + 460 dev queries, $0.95 at list price; within the 10,000 free queries a month listed on the pricing page.
- Raw pages and the result file are kept outside the repo in `jp_ski_map_ml_artifacts/search-v5-2026-12-18/`.
