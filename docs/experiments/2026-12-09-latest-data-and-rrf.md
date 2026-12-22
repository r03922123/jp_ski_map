# Experiment: the latest place data, and hybrid search by rank fusion

Date: 2026-12-09. Language: simplified English, in the style of ASD-STE100.

## Conclusion

1. **Do not ship the latest data as it is.** It loses 5 places that the test set searches for. OpenStreetMap (OSM) mappers deleted them on 2026-11-26. Production hit@5 falls from 37 to 32 of 48 present queries.
2. **Hybrid search by rank fusion is better, but the result is not yet proven.** It finds 3 more test places (+0.050 ± 0.028 of 60 queries, paired: 1.8 standard errors) and gives no more wrong answers for absent places. Search time at p95 is approximately 3 times longer (44 → 130 ms on the Mac).
3. **Production stays as it is.** Fusion needs a cross-encoder model. The e5 model and the cross-encoder together are larger than the 500 MB Vercel function limit (SPEC v1.7), so they cost money to host.

## What we compared

```mermaid
flowchart LR
  subgraph Data
    d0["Production data<br/>Overture 2026-10-21<br/>OSM snapshot in the repo<br/>1,015 entries"]
    d1["Latest data<br/>Overture 2026-11-18<br/>OSM 2026-12-09<br/>1,019 entries"]
  end
  subgraph Method
    m0["Lexical<br/>(production)"]
    m1["Lexical + meaning,<br/>fused by RRF"]
  end
  d0 --> m0 & m1
  d1 --> m0 & m1
  m0 & m1 --> t["The same 60 test queries<br/>hit@5 · absent · time"]
  classDef prod fill:#d7f0dd,stroke:#2e7d32,color:#000
  class d0,m0 prod
```

We changed one thing at a time: the data, the method, or both. Thus each difference has one cause.

| Term | Meaning |
|---|---|
| Lexical search | Production search. It finds places whose name contains the words of the query. |
| Embedding | A list of numbers that shows the meaning of a text. Model: `multilingual-e5-small`. |
| Cross-encoder | A model that reads the query and one place together, and gives a score. Model: `mmarco-mMiniLMv2-L12`. |
| Platt calibration | A function that changes a score into a probability. Here it is P(the place is the correct place). |
| RRF (Reciprocal Rank Fusion) | Each ranking gives a place the score 1 / (k + rank). The two scores are added. |
| hit@5 | A correct place is in the first 5 results. Only for places that exist. |
| Absent | The query names a place that is not in Hakuba. The correct answer is an empty page. |
| Paired difference | We compare the two methods query by query on the same queries. This removes the difficulty that both methods share. |

## Step 1: get the latest data

We ran the 3 refresh scripts of the project into a copy of `data/`. Then we ran the data validator.

| Source | Production | Latest | Removed | Added | Changed |
|---|---|---|---|---|---|
| Overture lodging | 755 | 766 | 18 | 29 | 106 |
| OSM lodging | 146 | 139 | 8 | 1 | 0 |
| Readings (kana, romaji) | 612 | 615 | | | |

- **The validator stopped 2 aliases.** "Hakuba Brownie Cottages" and "Pension Tabibito" pointed to removed places. We removed these 2 aliases from the copy.
- **The OSM removals were made upstream.** 5 of the removed OSM places were in the test set. All 5 OSM nodes were added on 2026-10-15 and deleted on 2026-11-26 (OSM edit history). We do not know why they were deleted.
- **Some new records are not lodging.** For example, Overture adds "白馬村" (the name of the village) as lodging.

## Step 2: make the method on the dev set

The dev set (`eval_dev.json`, 98 queries) is for tuning. The test set (`eval_test_v3.json`, 60 queries) is for the last measurement only.

**Problem found.** For "Tsugaike Kogen", production lexical shows 5 lodgings whose names start with 栂池高原. The resort is not on the page. The v1.4 hybrid cannot help, because it adds meaning results only to empty slots. RRF lets both rankings vote on each slot.

```mermaid
flowchart TB
  q["Query"] --> lex["Lexical top 20"]
  q --> emb["Embedding top 20"]
  emb --> ce["Cross-encoder + Platt<br/>P(correct place)"]
  lex --> g{"Lexical found<br/>a place?"}
  g -- "no" --> a{"Best P ≥ 0.25?"}
  a -- "no" --> empty["Empty page<br/>(abstain)"]
  a -- "yes" --> rrf
  g -- "yes" --> rrf["RRF, k = 60<br/>(meaning hits with P ≥ 0.25)"]
  rrf --> top["First 5 results"]
  classDef stop fill:#fde7c8,stroke:#b26a00,color:#000
  class empty stop
```

**Tuning rule.** The best hit@5 that gives no more wrong answers for absent places. A wrong hotel for a hotel that is not in Hakuba is the worst answer (SPEC v1.3).

| Step on the dev set (latest data) | hit@5 (78 present) | Absent correct (20) |
|---|---|---|
| Production lexical | 0.462 | 20 |
| RRF, cosine floor 0.80 | 0.692 | **8** |
| RRF, the best cosine floors that keep 20 absent correct | 0.487 | 20 |
| RRF, cross-encoder probability floors 0.25 | **0.538** | 20 |

- **The cosine score did not do the 2 tasks.** No cosine floor from 0.80 to 0.95 kept all 20 absent queries correct with hit@5 above 0.487. A floor that keeps the hits also answers the absent queries.
- **The calibrated probability did better on the dev set** (4 more of 78 queries; Platt was fitted on this dev set). Thus we used the cross-encoder probability for the floors.
- **The value of k did not change the result** (5, 10, 30 and 60 gave the same score). We kept k = 60, the usual value.

## Step 3: measure once on the test set

The settings were fixed before this step: k = 60, rank floor 0.25, answer floor 0.25.

| Data | Method | hit@5 (48) | Absent correct (12) | All correct (60) | p50 / p95 ms |
|---|---|---|---|---|---|
| Production | **Lexical (production)** | 0.771 ± 0.061 (37) | 11 | 0.800 | 23 / 44 |
| Production | RRF + cross-encoder | 0.833 ± 0.054 (40) | 11 | 0.850 | 67 / 130 |
| Latest | Lexical | 0.667 ± 0.069 (32) | 11 | 0.717 | 23 / 43 |
| Latest | RRF + cross-encoder | 0.729 ± 0.065 (35) | 11 | 0.767 | 66 / 122 |

Paired differences in "all correct" on the same 60 queries (± one standard error). The absent results did not change, so each difference comes from the present queries:

| Change | Difference | Gained | Lost |
|---|---|---|---|
| Method only (lexical → RRF) | +0.050 ± 0.028 | Echoland Main Street, Hakuba 47 Entrance, 白馬桑塔納民宿 | none |
| Data only (production → latest) | −0.083 ± 0.036 | none | KuDo's Lodge, Soma Residence, Oak Village Hakuba, 白馬ブラウニー, 鬼無里の湯コテージ |
| Both (production → latest RRF) | −0.033 ± 0.047 | the 3 above | the 5 above |

The production lexical result (37 of 48) is the same as in SPEC v1.9. This shows that the test harness agrees with the earlier run.

## Limits

- **The test set is not fully blind.** SPEC v1.9 used it once before. The data finding (the 5 lost places) came from this test run. Thus a rule such as "keep the places that OSM deleted" must be judged on a new set.
- **The Platt values were fitted on the same dev set** that we used to select the floors (SPEC v1.9). The test result does not have this problem.
- **Small sets.** 1 query is approximately 2 points of hit@5. +0.050 is 1.8 standard errors. It is a sign, not proof.
- **Times are from one Mac** and include the cross-encoder on the Mac GPU. A hosted service gives different times.
- **We did not test** a fine-tuned embedding model, BM25, or a different cross-encoder.

## Next steps (not done)

1. Make the data refresh fail if a known place disappears, and show the diff for a person to review.
2. Make a new held-out query set from real user queries. Then judge RRF and the data rules on it.
3. Before the latest data is shipped, decide what to do with the 5 deleted places, for example confirm them on the hotels' own pages.

## How to run it again

```bash
cp -R data /tmp/data_new                       # any empty folder
export HAKUBA_DATA_DIR=/tmp/data_new
uv run --directory services/api --frozen python -m hakuba_api.places.refresh_lodging
uv run --directory services/api --frozen --with duckdb python -m hakuba_api.places.refresh_overture
uv run --directory services/api --frozen --with fugashi --with unidic-lite python -m hakuba_api.places.refresh_readings
uv run --directory services/api --frozen python -m hakuba_api.data.validate
cd ml/search
uv run python -m hakuba_search.fusion_eval --tune --scorer cross            # dev set
uv run python -m hakuba_search.fusion_eval --cases eval_test_v3.json --scorer cross \
  --k 60 --floor 0.25 --answer-floor 0.25 --label new                       # test set, once
unset HAKUBA_DATA_DIR                                                       # then the same with --label old
uv run python -m hakuba_search.fusion_eval --compare out/fusion/old-eval_test_v3.json out/fusion/new-eval_test_v3.json
```

OSM and Overture change. Thus a new run gets different data.
