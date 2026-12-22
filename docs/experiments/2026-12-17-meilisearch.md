# Experiment: Meilisearch in place of the hand-built lexical matcher

Date: 2026-12-17. Language: simplified English, in the style of ASD-STE100.

## Conclusion

1. **Meilisearch, with its default settings, scores the same as production.** On the locked test set it finds 38 of 48 places (production lexical: 37) and gives 11 of 12 absent places an empty page (production: 11). The paired difference over the 60 queries is +0.017 ± 0.050. That is noise.
2. **The two methods make different mistakes.** Meilisearch gains 5 queries and loses 4. Thus the standard error of the difference (0.050) is more than 2 times the error of the v1.9 hybrid (0.021), which only adds results.
3. **Production stays as it is.** This is an experiment branch. Nothing in the API calls Meilisearch.

## Setup

- **Data:** production data, 1,015 entries (the same snapshot as SPEC v1.9 and the 2026-12-09 experiment).
- **Engine:** Meilisearch 1.60.1, the official Linux binary, local, default ranking rules (words, typo, proximity, attribute, sort, exactness) and default typo tolerance.
- **Documents:** one per entry. Searchable fields, in this order: `name`, `name_ja`, `aliases`, `readings` (romaji and kana from `lodging_readings.json`). The field order is a Meilisearch ranking rule.
- **The same front door as production:** `clean_query` (pasted hotel-site titles and URLs) and the out-of-region rule (Niseko, Nozawa, ...) run before the search. Meilisearch replaces only `rank()`.
- **Empty page for an absent place:** Meilisearch shows a page when any document matches a query word. Thus an empty page needs a threshold on its ranking score (0 to 1). Results with a score under the threshold are removed (`rankingScoreThreshold` does the same thing on the server).
- **Script:** `ml/search/src/hakuba_search/meili_eval.py`. It runs in the API environment, because it needs no model.

## Step 1: choose the settings on the dev set

Tuning rule (the same as `fusion_eval --tune`): the best hit@5 that gives no more wrong answers for absent places than production. 3 text variants × 20 thresholds (0 to 0.95), on `eval_dev.json` (78 present, 20 absent).

| Variant on the dev set | Best threshold that keeps 20/20 absent | hit@5 (78) |
|---|---|---|
| Production lexical | | 36 (0.462) |
| `plain`: the text as it is | 0.35 | 45 |
| `norm`: production `normalize()` on both sides (NFKC, case fold, katakana → hiragana) | 0.35 | **46** |
| `jpn`: `norm`, and the Japanese tokenizer forced for fields and queries | 0.35 | 46 |

- **Without a threshold, Meilisearch answers most absent places** (8 of 20 empty). The threshold is necessary.
- **We kept `norm`, threshold 0.35.** `jpn` gave the same score with one more setting.
- **Matching strategy `frequency`** (drop the most common query word first) was worse on the dev set: to keep 20/20 absent it needed threshold 0.70 (36 of 78). We kept the default, `last`.

## Step 2: measure once on the test set

`eval_test_v3.json`, 48 present + 12 absent. The settings were fixed before this step. The hybrid and RRF rows are copied from SPEC v1.9 and the 2026-12-09 experiment. Their per-query results are production lexical plus the queries they gained (they lost none).

| Method | hit@5 (48) | Absent correct (12) | All correct (60) |
|---|---|---|---|
| **Production lexical** (run again here) | 0.771 ± 0.061 (37) | 11 | 48 |
| Meilisearch, `norm`, threshold 0.35 | 0.792 ± 0.059 (38) | 11 | 49 |
| v1.9 hybrid (e5 + cross-encoder, fills empty slots) | 0.792 ± 0.059 (38) | 11 | 49 |
| RRF + cross-encoder (2026-12-09) | 0.833 ± 0.054 (40) | 11 | 51 |

Paired differences on the same 60 queries (± one standard error):

| Change | Difference | Gained | Lost |
|---|---|---|---|
| Lexical → Meilisearch | +0.017 ± 0.050 | 鹿岛枪, 爺岳滑雪場, Echoland Main Street, Hakuba 47 Entrance, Iwatake Mirage Chalet (absent) | Hakuba Jigatake, 白馬之森入口, Double Blak Hotel, 白馬幻影雪屋 (absent) |
| v1.9 hybrid → Meilisearch | +0.000 ± 0.048 | | |
| RRF → Meilisearch | −0.033 ± 0.047 | | |

Misses of each method (present queries not in the top 5, and absent queries that got a page):

- **Production lexical:** 佐野坂滑雪場, 白马コルチナ, 白馬乘鞍滑雪場, 鹿岛枪, 爺岳滑雪場, Echoland Main Street, 五龍本通西, 白馬五龍巴士站, Hakuba 47 Entrance, 八方第三停車場, 白馬桑塔納民宿; absent: Iwatake Mirage Chalet.
- **Meilisearch:** 佐野坂滑雪場, 白马コルチナ, 白馬乘鞍滑雪場, Hakuba Jigatake, 五龍本通西, 白馬五龍巴士站, 白馬之森入口, 八方第三停車場, Double Blak Hotel, 白馬桑塔納民宿; absent: 白馬幻影雪屋.

Search time on this Linux container: lexical p50 45 ms, Meilisearch p50 2 ms (HTTP to a local server). These are different processes on a different machine from the Mac numbers, so do not compare them with the earlier tables.

## Why the lost queries were lost

| Query | What Meilisearch did | Production rule that helps |
|---|---|---|
| Hakuba Jigatake | No place has both words. The `last` strategy drops the last word, "jigatake", and shows 5 places named "Hakuba". | "hakuba" is a generic word (`GENERIC` in `index.py`); it never decides the match. |
| 白馬之森入口 | 之森入口 does not match a token. Only 白馬 matches, so it shows lodgings named 白馬. | Bus stop aliases and readings for Chinese and Japanese forms. |
| Double Blak Hotel | It found Double Black Hotel, but at score 0.33, under the threshold. | Production allows 1 typo from 4 letters; Meilisearch from 5 letters by default. |
| 白馬幻影雪屋 (absent) | 白馬 matches, score 0.50, so it shows 5 lodgings named 白馬. | The same generic-word rule: 白馬 alone is not a match. |

All 4 come from one gap: Meilisearch does not know that "Hakuba" / 白馬 says where a place is, not which place it is. Meilisearch has stop words (`stopWords`) for this. We did not test them, because the test set is now used.

## Limits

- **Small sets.** 1 query is approximately 2 points of hit@5. +0.017 ± 0.050 is 0.3 standard errors.
- **The test set is not blind.** It was used by SPEC v1.9 and by the 2026-12-09 experiment. This was its third measurement.
- **The hybrid and RRF rows were not run again.** They come from their write-ups, on the same data and the same cases.
- **One engine version and default settings.** We tested 3 text variants, 2 matching strategies and 20 thresholds, on the dev set only.

## Next steps (not done)

1. On the dev set: add "hakuba", 白馬 and the other area words as Meilisearch stop words, and set `typoTolerance.minWordSizeForTypos.oneTypo` to 4. Then judge on a new held-out set.
2. If Meilisearch is kept, it is one more service to host. Production lexical runs inside the API function today.

## How to run it again

```bash
meilisearch --db-path /tmp/meili --http-addr 127.0.0.1:7700 --no-analytics &
cd services/api
uv run --frozen python ../../ml/search/src/hakuba_search/meili_eval.py --tune        # dev set
uv run --frozen python ../../ml/search/src/hakuba_search/meili_eval.py \
  --cases eval_test_v3.json --variant norm --threshold 0.35 --label meili          # test set, once
```
