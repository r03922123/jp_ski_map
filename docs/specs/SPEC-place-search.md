# Spec: place-search

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: — . Consumed by: web-app.

## Objective
Let the user find their hotel (or any place) in Hakuba and turn it into an origin coordinate, the way the Google Maps search box works.

*Amended 2026-11-25 ([ADR-0010](../adr/0010-drop-restaurants-and-konbini.md)):* the index holds resorts, stops and lodging only; restaurants and konbini are found through Photon, if at all. The `food` and `convenience` kinds, and the food and shop eval cases below, are history (the hard set keeps 20 of 40 cases, the held-out set 32 of 55).

## Coverage findings (2026-10-28 spot check, 10 well-known hotels)
- 4/10 found by English name in OSM/Photon (Hotel Hakuba, Mominoki, Sierra Resort, Penke Panke).
- 2/10 are in OSM **only under their Japanese name** (白馬東急ホテル, 白馬ハイランドホテル), so English search misses them.
- 4/10 are missing from OSM (Courtyard by Marriott, Hakuba Springs, Phoenix, Morino Lodge).
- Both public Overpass instances returned "at capacity" errors, so live Overpass is unreliable.

> **Superseded (2026-10-30)** by [v1.2](#v12--google-style-suggestions-approved-2026-10-30) (a local suggestion index) and [v1.3](#v13--paste-a-hotel-name-from-bookingcom-approved-2026-10-30) (the Overture Maps lodging snapshot) below. Kept for history; rejecting Google Places still holds.

**Decision (2026-10-28):** stay on OSM (free, no ToS conflict with MapLibre). There is **no curated lodging list**; hotels missing from OSM are reached by pasting a Google Maps link or dropping a pin. Google Places is rejected for v1: it needs billing and an API key, its terms require a Google base map, and it limits caching.

## Input paths
1. **Photon** (`https://photon.komoot.io/api/`) with the location bias set to Hakuba (36.70, 137.86). Results outside the Hakuba bounding box are ranked last.
2. **Pasted Google Maps link**: if the query looks like a Google Maps URL, extract the coordinates from `@lat,lng`, `!3d<lat>!4d<lng>` or `?q=lat,lng`, without calling any Google API. Short links (`maps.app.goo.gl`) are resolved with **one HEAD request to follow the redirect**, and the coordinates are then read from the final URL. The place name is read from the `/place/<name>/` path segment when present.
3. **Map click / long-press** sets a pin (handled in web-app; listed here for completeness).

## Lodging pins
- `data/lodging_osm.json`: a snapshot of Overpass lodging (`tourism~"hotel|guest_house|hostel|apartment|chalet"`, Hakuba bbox), refreshed with `python -m hakuba_api.places.refresh_lodging` (with retry/backoff, run manually or weekly). It is **never queried live at request time.**
- `GET /api/places/lodging?bbox=…` serves the snapshot.

## Interface
- `GET /api/places/search?q=<text>&limit=10` → `Place[]`
- `GET /api/places/lodging?bbox=<s,w,n,e>` → `Place[]`
```jsonc
{ "id": "osm:node/123456 | gmaps-link | pin",
  "name": "Hakuba Tokyu Hotel", "nameJa": "白馬東急ホテル",
  "kind": "hotel|guest_house|hostel|apartment|other",
  "coord": { "lat": 36.7, "lng": 137.85 }, "address": "…",
  "source": "photon|osm-snapshot|gmaps-link" }
```

## Acceptance Criteria
- [ ] The OSM-mapped spot-check hotels are found: the 4 English-named ones by English query, and 白馬東急ホテル / 白馬ハイランドホテル by Japanese query (top 3 results).
- [ ] The 4 spot-check hotels missing from OSM (Courtyard, Hakuba Springs, Phoenix, Morino) can all be set as the origin by pasting their Google Maps link.
- [ ] When a text search has no results, the UI suggests "Paste a Google Maps link or tap the map".
- [ ] Pasting a full Google Maps place URL gives coordinates within 50 m and the place name. Pasting a `maps.app.goo.gl` short link works (live test). URL parsing has unit tests for the 3 coordinate formats.
- [ ] The lodging snapshot has ≥ 20 POIs in the Happo/Echoland bbox. Snapshot refresh survives a 502 using backoff.
- [ ] Empty query → 422. Photon down → 502 `{error, source}`, while link-paste and pin keep working.
- [ ] Contract tests run against recorded fixtures, without network.

## Boundaries
- Always: send a descriptive `User-Agent`, debounce on the client (≥ 300 ms), and cache Photon for 24 h.
- Never: call any Google API, or scrape Google Maps pages. Link parsing reads only the URL the user pasted, plus at most one redirect hop for short links.
- Ask first: adding a keyed or paid geocoder, or a curated lodging list.

## Open Questions
- Contribute the missing hotels and `name:en` tags back to OpenStreetMap? This is optional and benefits everyone, but it's a manual job for the author.

## v1.2 — Google-style suggestions (approved 2026-10-30)
**Problem:** Photon alone misses hotels, knows no Japanese for most, returns far-away places, and is slow (~300 ms per keystroke). Google feels good because suggestions are instant, local, forgiving and ranked.

**Design: a local index first, Photon as fallback.**
- `places/index.py` builds, at startup, one in-memory index from data we already hold: bus stops (EN/JA + aliases), resorts and their base areas (EN/JA), and the lodging snapshot (EN + JA, the refresh now keeps `name:ja`)~~, and the POI snapshot (EN/JA, brand)~~ (POIs removed by ADR-0010). About 1,000 entries; no network.
- Matching (pure, unit-tested): query and names are NFKC-normalised and case-folded; katakana is folded to hiragana so 「ホテル」 and 「ほてる」 match. Score: exact 100 › name-prefix 90 › token-prefix 80 › substring 70 › fuzzy (≤ 2 edits on a token, query ≥ 4 chars) 40–60. Tie-break by straight-line distance to `near` (the map centre), then kind (resort, stop, lodging~~, food, convenience~~).
- `GET /api/places/suggest?q=…&near=lat,lng&limit=8` → `Suggestion[]`: `Place` fields plus `nameJa`, `kind` extended with `resort | stop`~~` | food | convenience`~~, `detail` (e.g. "Bus stop · Line V", "Hotel"~~, "Konbini · 7-Eleven"~~), `match: [start, end]` on `name` for highlighting, `source: "index" | "photon" | "gmaps-link"`.
- A Google Maps URL is still handled first (unchanged). Otherwise: local hits; if fewer than 3 and the query has ≥ 3 characters, Photon results (Hakuba-biased, outside-Hakuba dropped) are appended, de-duplicated against local hits by proximity (< 50 m). If Photon fails, keep usable local results. With no usable result, return 502
  `UPSTREAM_UNAVAILABLE` on a failed Photon lookup, GSI address lookup, short-link request or OSM
  place resolution. An unknown place or a missing link remains a genuine miss.
- Web `SearchBox`: suggestions update per keystroke (150 ms debounce — local is cheap); each row shows an icon by kind (🏨 🚏 ⛷ ~~🍜 🏪~~ 📍), the name with the matched part bold, and `detail`; Enter picks the top row; arrow keys move; an empty focused box shows up to 5 recent picks (`localStorage`, per-viewer convenience). The map centre is sent as `near`.

**Acceptance:**
- [ ] Index unit tests: "tokyu" → Hakuba Tokyu Hotel (stop + lodging) first; 「白馬東急」 → the same; "happo bus" → Happo Bus Terminal; ~~"7-eleven" → konbini;~~ "hakuba" ranks the nearest entries first for a given `near`; "hotl hakuba" (typo) still finds Hotel Hakuba.
- [ ] `/suggest` returns within 20 ms for local hits (no Photon call when ≥ 3 local hits — asserted with respx).
- [ ] Photon down → local results still returned, 200.
- [ ] Web: typing "tok" shows a bolded "Tok" in "Hakuba Tokyu Hotel"; Enter selects it; recents appear on focus; E2E: search "Tokyu" → origin set at the hotel, lodging pins visible (existing spec adapted).
- [ ] Mobile: dropdown fits 390 px with no horizontal scroll.

**Not doing:** Google Places (needs billing, Google basemap, caching limits); server-side query logging.

## v1.3 — Paste a hotel name from Booking.com (approved 2026-10-30)
**Problem (measured):** 29 hotel names as Booking.com lists them → only **10 (34%)** found as the top result; **6** came back as a *confidently wrong* hotel (Photon fallback), and pasted page titles / Booking URLs found nothing. Root causes: (1) coverage, since OSM knows 146 of Hakuba's ~730 stays; (2) matching, since every query word must match ("The Ridge Hotel **&** Apartments") and generic words ("Hotel", "Hakuba") count as much as distinctive ones; (3) no relevance check on Photon results; (4) English vs katakana-only names.

**Decisions:** Overture Maps Places as a second lodging snapshot (each record keeps its provider's licence, see `DATA-LICENSES.md`; ~870 Hakuba lodgings). Rakuten Travel was rejected: its terms (Art. 10(9)/(10), 8.4) forbid a shared stored copy and apps limited to specific people. No Google, no Booking.com scraping. A pasted Booking.com URL is parsed **as text only** (never fetched).

**Design**
1. **Query cleaning** (`places/query.py`, pure): a hotel-site URL → the name words from its path (`booking.com/hotel/jp/hakuba-tokyu.en-gb.html` → "hakuba tokyu"; also Agoda, Expedia, Hotels.com, Trip.com. Rakuten Travel and Jalan URLs carry only a numeric id, so they can't be read); page-title noise is stripped ("– Updated 2026 Prices", "(Japan) Deals", "| Booking.com", "Hotel Reviews", trailing ", Hakuba").
2. **Scoring v2** (`places/index.py`): words are weighted. Generic words (hotel, hakuba, inn, lodge, chalet(s), apartments, resort, house, the, by, &, pension, onsen, japan…) count little; a name must match **every distinctive query word** (prefix or ≤ 2-edit fuzzy). Missing generic words cost a little instead of failing the match. The exact and prefix tiers are unchanged.
3. **Photon gate:** a Photon result is kept only if it shares at least one distinctive word with the query, so "Hotel 24sweets Hakuba" never returns Hakuba Mominoki Hotel.
4. **Overture lodging snapshot** (`places/refresh_overture.py`, run via `uv run --with duckdb`, not a project dependency): the Hakuba bbox of the latest release; taxonomy under `lodging` minus `ski_resort`; confidence ≥ 0.5; booking-feed room suffixes stripped ("Piremon - Economy Twin Room" → "Piremon"); English and Japanese names split from `names.primary` ("Courtyard by Marriott Hakuba - コートヤード…", "マリオンシナノ(Marion Shinano)"); `names.common` and `operating_status` are empty in this release. **De-duplicated** against OSM, then among themselves: ≤ 80 m and either equal names or one name's identifying words contained in the other's. Type words count, so "Phoenix Hotel" and "Phoenix Chalets" stay two places. OSM wins. Output `data/lodging_overture.json` + `.meta.json` (release, licence, counts); the validator checks ids, bbox and no OSM overlap. The map attribution adds "Overture Maps Foundation". *(Built 2026-10-30: release 2026-10-21.0, 886 rows → 755 lodgings.)*
5. **Kana ↔ English** (`places/kana.py`): Japanese lodging names get a romaji *reading*: loanwords become their English word (ホテル → hotel, ロッジ → lodge), common place kanji their names (白馬 → hakuba, 栂池 → tsugaike), the rest Hepburn (グレース → guresu); other kanji are dropped. Readings match by a consonant *sound key* (l→r, c→k/s, j→z, doubled letters folded, then vowels dropped), so "Grace" meets グレース and "Granjam" meets グランジャム. Sound matching applies **only to readings and only to distinctive words**, so "Ridge" can never sound-match "lodge".
6. **Lodging words decide the kind.** A query naming a type of lodging (`hotel`, `inn`, `lodge`, `pension`…; `LODGING_WORDS`) keeps lodging, and other places only if their name carries that same word in any script, or if a bus stop is named only for what the query names. "Hakuba Park Hotel" no longer answers with the "… Parking" bus stop, "Bloom Inn" still finds that stop, and "The Gakusui Hotel" keeps the "The Gakusui" stop. Photon's results follow the same rule.
7. **Chinese hotel words.** When nothing matches, 飯店, 饭店, 酒店 and 旅馆 are retried as ホテル ("東急飯店" → 白馬東急ホテル). It is only a fallback because 白馬飯店 is a real restaurant, and Photon keeps the original words if the retry finds nothing.

**Evaluation** (`tests/places/booking_eval.json` + `python -m hakuba_api.places.eval_search`): each Booking.com-style name with the expected coordinate (reviewed), or `absent`. Any result for an `absent` name counts as wrong.

**Acceptance**
- [x] Eval: top-1 correct for ≥ 85% of the names whose hotel is in our data; **0** confidently wrong lodging results (top-1 a different hotel) across the whole set. *Result on the offline index, 2026-11-09: 26/26 present, 4/4 absent empty, 0 wrong (baseline 10/25 and 6 wrong). The live-Photon run predates the stricter judge.*
- [x] Booking.com, Agoda and Expedia URLs and page titles resolve like the bare name (unit tests).
- [x] The v1.2 index tests still pass (tokyu, 白馬東急, happo bus, 7-eleven, near-ranking, typo).
- [x] Overture refresh is tested against a recorded fixture (no network in tests); the validator checks ids, bbox and dedupe; the attribution is shown.
- [x] `/suggest` stays < 20 ms for local hits with ~1,000 entries. *1,100 entries: median 9 ms, p95 13 ms (`normalize`/`sound_key` memoised).*

**Ranking fixes found in the post-build sweep** (everyday queries against the full 1,100-entry index):
- Sound keys need ≥ 3 consonants ("tokyu" and "tokiwa" both reduce to "tk"); a sound match scores just below a spelled one.
- A reading's score is capped at 85, below the exact and name-prefix tiers, because it approximates the name (乗鞍荘 reads "norikura").
- *Prominence:* a query with only area or generic words ("iwatake", "goryu", "hakuba") boosts resorts by 15, so the ski area leads, not the nearest lodge or stop.

**Not doing:** fetching Booking.com/Agoda pages (their terms; also no coordinates in the URL); Rakuten (terms); a paid geocoder.

## v1.4 — Semantic retrieval beside the lexical index (experiment, 2026-11-11)

**Why:** the lexical index scores 26/26 on `booking_eval.json`, so that set can only catch regressions. It cannot match what isn't spelled in a name: Chinese resort names (八方尾根滑雪場), food and shop categories (ramen, 拉麵, コンビニ), translated hotel names (白馬高地飯店). A multilingual embedding model can, but the look-alike guard below deliberately gives up translated hotel names: a hotel needs a shared distinctive word, so 白馬高地飯店 and 樅之木飯店 stay unmatched.

**Design**
- A separate local embedding server (`ml/search`, `python -m hakuba_search.server`) loads a sentence-embedding model (default `intfloat/multilingual-e5-small`, or a fine-tuned copy under `ml/search/models/`), embeds the same 1,100 index entries (`name | name_ja | aliases | detail`), and answers `GET /search?q=&k=` with `[{id, score}]` above a cosine threshold. ~1,100 vectors fit in one matrix, so search is an exact dot product (no vector database).
- The API calls it only when `HAKUBA_SEMANTIC_URL` is set, with a 300 ms timeout (httpx applies it per phase, so a slow server can hold a request a little longer); any error or timeout falls back to lexical results (logged). It skips the call when lexical already fills the page, and Photon still decides on the lexical count alone, since semantic food and shop hits carry no name check. Production stays unchanged until that variable is set.
- `suggest()` builds the page as lexical hits, then Photon (still only when fewer than 3 lexical hits), then semantic hits, and cuts to the limit once, so semantic hits never push a name-checked Photon hit off the page. A semantic lodging or bus-stop hit must share a distinctive word with the query, and a query of only area and generic words names no place (`names_a_place`), because a look-alike hotel is a confidently wrong answer.
- *Tried and dropped:* reciprocal rank fusion (RRF, k=60). It rewards items both lists rank high, which put Hakuba Grace Inn above the exact "Hotel Grace Hakuba" on `booking_eval.json` (26 → 25 hits). With only the kind filter, hybrid also turned all 4 absent hotels into wrong answers (4 → 0).
- Fine-tuning (`ml/search`): synthetic (query, entry) pairs generated from the index (typos, dropped words, romaji readings, Chinese/variant characters, cuisine and shop words), contrastive training with in-batch negatives (MultipleNegativesRankingLoss) on the Mac's GPU (MPS). Entries are split 80/20 so the synthetic dev set has names the model never trained on.
- Tracking: every eval run logs params and metrics to a local MLflow store (`ml/search/mlflow.db`, gitignored).

**Evaluation**
- `ml/search/evals/hard_queries.json`: 40 hand-written queries in 4 groups. `synth.make_pairs` drops any training or dev query equal to one of them (a test checks it): the first fine-tune had 13 of the 40 word for word in its training pairs. Metric: hit@1 and hit@5 per mode (lexical, semantic, hybrid) and model (base, fine-tuned).
- `booking_eval.json` stays the regression check: hybrid must keep 26/26 present and 4/4 absent empty.
- Latency: p50/p95 of `suggest()` per mode.

**Acceptance**
- [x] Hybrid beats lexical on the hard set at hit@5, with no regression on `booking_eval.json`. *Fine-tuned without any hard-set query in training, calibrated: 0.55 vs 0.15; booking 26/26 present, 4/4 absent empty, 0 wrong.*
- [x] The fine-tuned model is reported against the base model on the hard set and the synthetic dev set, whichever way it comes out. *See the results below.*
- [x] The API falls back to lexical when the server is down or slow (unit tests); API gates green. *Also seen live: `ReadTimeout` → lexical results.*

**Results (2026-11-11, hard set n=40, hit@5)**

| Setup | Threshold | Hard hit@5 | category | hotel | resort-en | resort-zh | booking hit / absent / wrong |
|---|---|---|---|---|---|---|---|
| Lexical only | – | 0.15 | 0.10 | 0.50 | 0.00 | 0.00 | 26 / 4 / 0 |
| Base e5-small, hybrid | 0.84 (guessed) | 0.65 | 0.75 | 0.625 | 0.20 | 0.714 | 26 / 4 / 0 |
| Base e5-small, hybrid | 0.9127 (calibrated) | 0.15 | 0.10 | 0.50 | 0.00 | 0.00 | 26 / 4 / 0 |
| Fine-tuned, 13/40 hard queries leaked into training (first run) | 0.5366 (calibrated) | 0.475 | 0.35 | 0.50 | 0.60 | 0.714 | 26 / 4 / 0 |
| Fine-tuned, hard queries excluded | 0.5387 (calibrated) | **0.55** | 0.45 | 0.625 | 0.60 | 0.714 | 26 / 4 / 0 |
| (same, semantic only) | 0.5387 | 0.60 | 0.45 | 0.75 | 0.80 | 0.714 | – |

- Synthetic dev split (unseen entries, whole index as distractors): recall@1 0.717 → 0.860, MRR@10 0.765 → 0.895 after one epoch (3,604 pairs, ~4 min on MPS, train loss 0.430). The first run, with the leak, gave 0.714 → 0.851.
- Removing the 13 exact copies did not lower the hard-set score (0.475 → 0.55, a 3-query difference, within noise for n=40), so those exact strings didn't carry the gain. 9 of the 40 still have near-duplicates in training (the query plus an area word, e.g. `curry hakuba`, `tsugaike kogen lodge`), so some of the gain may still be overlap.
- Calibrated on dev, the base model keeps almost nothing (its top-1 is rarely 90% right), so the 0.65 row relied on an untested threshold. Fine-tuning made the model usable at a calibrated threshold, and lifted English resort names, but scored lower on food and shop categories than the guessed-threshold base model (0.75 → 0.45): 82% of the training pairs are lodging names.
- The eval patches `semantic_ids` in process, so its hit and latency numbers skip the HTTP hop and the 300 ms timeout; live, a loaded Mac falls back to lexical more often (seen: two `ReadTimeout`s on a cold server).
- Latency on the loaded Mac (load average 25–40): embedding server 30–56 ms warm; `suggest()` hybrid p50 49 ms, p95 81 ms, against lexical p50 33 ms, p95 78 ms.
- Error bars (2026-11-16, same fine-tuned model and threshold, re-run): `evaluate` now prints `n`, the standard error of hit@5 (sample sd / √n; ± one standard error covers about 68%, so a 95% range is roughly double), and each mode's difference from lexical on the same 40 queries. Lexical 0.15 ± 0.057, hybrid 0.55 ± 0.080, semantic only 0.60 ± 0.078; hybrid − lexical = +0.40 ± 0.078 paired (16 queries gained, none lost; as two separate samples it would be ± 0.098), about 5 standard errors, so that gain is real. The step between the two fine-tunes above (0.475 → 0.55), compared the same way from their logged misses: 3 queries gained, none lost, +0.075 ± 0.042, about 1.8 standard errors, so it is suggestive and not established. A standard error of 0 (every query hit, or none) means no spread was seen, not certainty.
- **Next:** rebalance the synthetic pairs by kind and judge it on a *new* held-out query set, since this hard set has now been seen. Semantic search stays off in production until then.

**Boundaries:** local models only ($0); the model and MLflow files are never committed; the app logger and the embedding server (access log off) never log query text. The production API's uvicorn access log already records `/api/places/suggest?q=…`, as before this change.

## v1.5 — Readings for kanji names, and sourced aliases (2026-11-21)

**Problem (found by the owner):** 雪の荘 (Hakuba Style Inn Yukinoso, 北城八方5221) is in the Overture snapshot under its Japanese name only. `kana.to_romaji` drops kanji it doesn't know, so the name reads "no": "yukinoso", "yuki no so" and ゆきのそう found nothing, and "yukinoso" answered with かにさわ館 by sound key (`kns`). Its English names live outside our data, and two sources disagree: Google Maps says "Hakuba style Inn YUKINOSO", LIVE JAPAN "Hakuba Hospitality Inn Yukinoso".

**Decisions**
1. **Generated readings, offline.** `places/refresh_readings.py` splits each Japanese lodging name into words with fugashi and the unidic-lite dictionary (both MIT; run with `uv run --with fugashi --with unidic-lite`, not project dependencies, like DuckDB for the Overture refresh), applies `KANA_OVERRIDES` (荘 → ソウ: the dictionary reads it "shou"), and romanises each word with `kana.to_romaji`, so loanwords and long vowels follow the v1.3 rules ("hakuba tokyu hotel"). Each name gets its kana, a spaced form and, for several words, a joined form ("yuki no so", "yukinoso"). Output: `data/lodging_readings.json` (612 names). pykakasi reads 雪の荘 right too but is GPL-3.0, so it isn't used.
2. **A reading scores just below an equal spelled name.** Readings score `min(score, 85) − 1`: with the spelled-word tiers equal, "bar" is Endless Bar & Restaurant, not ホテル サニーバレー ("sani bare"). Coverage and sound penalties can still bring the two level (review: 7 ties in 1,355 queries, e.g. "abest hakuba"); distance then decides, as before. A rule that a spelled name wins every tie was tried and dropped: "Hotel Grace Hakuba" then gave Hakuba Grace Inn instead of ホテルグレース白馬 (booking_eval 26 → 25).
3. **Aliases are sourced and reviewed.** `data/lodging_aliases.json` lists other names with the `https` page that gives each and a `status`; only `reviewed` ones reach the index, because a wrong alias is a confidently wrong answer. The snapshots stay untouched, so a refresh never erases an alias. Names from Google Maps are not stored (its terms limit caching). The first entry, LIVE JAPAN's name for 雪の荘, starts `unreviewed`.
4. The validator checks that every reading and alias names a lodging we hold, that each alias has an `https` source, and that no lodging lists one alias twice.

**Results (2026-11-21, local index, no Photon)**
- 雪の荘: "yukinoso", "Yukinoso Hakuba", "yuki no so", ゆきのそう and ユキノソウ now put it first. "Hakuba style Inn YUKINOSO" still finds nothing, because "style" is a distinctive word no stored name has; "Hakuba Hospitality Inn Yukinoso" finds it once that alias is reviewed.
- `booking_eval.json`: 26/26 present, 4/4 absent, 0 wrong (unchanged). The v1.4 hard set, lexical only: 6/40 hit@5 (unchanged; it is Chinese names and categories).
- Sweep of 1,905 single-word and two-word queries built from index names: 12 top-1 changes. 10 swap between two places that share the word (Hotel Ogiya → 扇屋旅館, Pals Inn Raicho → ヴィラ雷鳥) or are better ("Pheonix" now also finds ホテルフェニックスウィング白馬の森, read "fenikkusu wingu"). 1 is noise ("s o"). 1 is worse: "tabi tabi" ranks ペンション 旅人 ("pension tabibito") above Tabi-Tabi lodge, because both query words match the one word "tabibito"; "Tabi-Tabi lodge" itself is unaffected.

**Acceptance**
- [x] "yukinoso", "yuki no so" and ゆきのそう find 雪の荘 first (unit test and shipped-data test).
- [x] Only reviewed aliases reach the index (unit test).
- [x] `booking_eval.json` unchanged; API gates green.
- [ ] The owner reviews the 雪の荘 alias; the alias pilot (30 lodgings, each alias with its source) follows in its own PR.

**Known, not fixed here:** a reading can tie a spelled name, and distance decides (Decision 2); a repeated query word can match one name word twice ("tabi tabi"); sound keys still pair "yukinoso" with かにさわ館 (second place now) and "Hakuba style Inn" with シャトレ山彦.

**Next:** the alias pilot; then v1.4's open step, a new held-out query set to re-judge semantic search, which stays off in production.

## v1.6 — Semantic search re-judged on a new held-out set (experiment, 2026-11-21)

**Why:** v1.4's hard set has been seen while tuning, and 82% of the training pairs were lodging names, so v1.4's Next asked for a rebalanced fine-tune judged on a *new* set. Production stays off (`HAKUBA_SEMANTIC_URL` unset).

**Done**
- `ml/search/evals/heldout_v2.json`: 55 hand-written queries (23 category, 13 resort, 8 stop, 11 lodging; Simplified Chinese, translated hotel names, misspellings), committed (b036e92) before any semantic result on them. Every case has a target in the index; two Korean cases were dropped beforehand because their only target is an izakaya tagged korean. `synth.held_out()` bans both sets from training (95 queries, tested), and `evaluate --cases` picks the set.
- `synth.rebalance`: any kind above `--max-kind-share` of the train pairs is sampled down (default 0.5; 1.0 = v1.4). The dev split is left as it is, so calibration compares.
- Two fine-tunes on the v1.5 index, one after the other, one epoch each: **A** unbalanced (4,835 pairs, 75% lodging, 69 s), **B** rebalanced (2,398 pairs, 37 s). Each threshold calibrated on dev before the new set was run: base 0.9129, A 0.5566, B 0.6128.

**Results (hit@5, ± one standard error; differences paired on the same queries)**

| Model | Set | Lexical | Semantic only | Hybrid | Hybrid − lexical |
|---|---|---|---|---|---|
| Base e5-small | new, n=55 | 0.145 | 0.000 | 0.145 | 0 |
| A unbalanced | new, n=55 | 0.145 ± 0.048 | 0.255 ± 0.059 | 0.182 ± 0.052 | +0.036 ± 0.025 (2 gained, 0 lost) |
| B rebalanced | new, n=55 | 0.145 | 0.127 ± 0.045 | 0.164 ± 0.050 | +0.018 ± 0.018 (1 gained) |
| A unbalanced | v1.4 set, n=40 | 0.15 | 0.475 | 0.45 | +0.30 ± 0.073 |
| B rebalanced | v1.4 set, n=40 | 0.15 | 0.275 | 0.30 | +0.15 ± 0.057 |

- `booking_eval.json` 26/26 present, 4/4 absent, 0 wrong in every run.
- A on the v1.4 set gives hybrid 0.45, not v1.4's 0.55: A trained on the v1.5 index (readings: 3,604 → 4,835 pairs) with both held-out sets banned, so it is a different model; which change cost the 4 queries is not isolated.
- Dev split (77% lodging): recall@1 0.565 → A 0.749, B 0.706.
- **On the new set hybrid barely beats lexical** (+0.036, 1.4 standard errors: not established). v1.4's +0.40 on the old set does not carry over: part of it was that set's overlap with the synthetic rules (v1.4 caveat).
- **Rebalancing by sampling down did not help.** Category hit@5 stayed 0.087 in every mode and model; B lost 7 semantic hits to A and gained none (−0.127 ± 0.045). Halving the pairs cost more than the better mix gained, and B's higher threshold keeps fewer hits.
- **Hybrid drops most of A's semantic wins:** semantic alone found 白馬車站, 白马站, 神城車站, Misorano roundabout, 扇屋飯店 and Cortina ski, hybrid did not. By design (v1.4) a semantic stop or lodging hit must share a distinctive word with the query, and semantic is skipped when lexical fills the page; which rule dropped each query is not yet checked.

**Decision:** semantic search stays off in production. The model and MLflow runs stay local (`ml/search/models/`, `mlflow.db`, gitignored).

**Next (not started):** check which guard drops each lost query before relaxing anything; to rebalance, add category pairs (more cuisine and shop phrasings) rather than remove lodging ones. Any change is judged on a third set, since this one has now been seen.

## v1.7 — Embedding bakeoff: is a hosted bge-m3 worth trying? (experiment, 2026-11-23)

**Why:** fine-tune A (487.7 MB as a folder, 470.6 MB of weights) doesn't fit Vercel's 500 MB function bundle beside the API, and a scale-to-zero GPU host would be cold on almost every search (300 ms timeout in `places/cascade.py`). Cloudflare Workers AI serves `BAAI/bge-m3` always warm. Its open weights were run here, locally, to decide whether trying the hosted copy is worth it. No account was created and no query left the Mac.

**Done**
- `embed.prefixes(model)`: e5 models and their fine-tunes keep `query: ` / `passage: `; other models (bge-m3) get plain text, as Workers AI takes it. `calibrate` and `evaluate` use it through the existing `--model` option (unit test).
- Three models, each calibrated on the dev split before any test run (90% top-1 precision): base `intfloat/multilingual-e5-small` 0.9129 (keeps 18% of dev), fine-tune A (`e5-hakuba-v15`, v1.6) 0.5566 (70%), base `BAAI/bge-m3` 0.7490 (44%). Base and A match v1.6, so the index and the setup are unchanged, and A's rows below repeat v1.6 exactly.
- Runs one at a time on the Mac (load average 2–5). `evaluate` runs are logged to `ml/search/mlflow.db` (copied to `jp_ski_map_ml_artifacts/search/bakeoff-2026-11-23/` with the raw outputs); `calibrate` logs nothing, so its thresholds are only in those outputs. Differences are paired on the same queries; ± is one standard error.

**Results (hit@5)**

| Model | Set | Semantic only | Hybrid (production path) | Semantic, no threshold (diagnostic) |
|---|---|---|---|---|
| Base e5-small | heldout_v2, n=55 | 0.000 | 0.145 ± 0.048 | 0.509 ± 0.068 |
| Fine-tune A | heldout_v2, n=55 | 0.255 ± 0.059 | 0.182 ± 0.052 | 0.673 ± 0.064 |
| Base bge-m3 | heldout_v2, n=55 | 0.018 ± 0.018 | 0.145 ± 0.048 | 0.691 ± 0.063 |
| Base e5-small | hard set, n=40 | 0.025 ± 0.025 | 0.15 ± 0.057 | 0.75 ± 0.069 |
| Fine-tune A | hard set, n=40 | 0.475 ± 0.080 | 0.45 ± 0.080 | 0.925 ± 0.042 |
| Base bge-m3 | hard set, n=40 | 0.15 ± 0.057 | 0.20 ± 0.064 | 0.85 ± 0.057 |

Lexical alone is 0.145 ± 0.048 (heldout_v2) and 0.15 ± 0.057 (hard set). `booking_eval.json`: 26/26 present, 4/4 absent, 0 wrong in every hybrid run.

| bge-m3 − fine-tune A, paired | heldout_v2, n=55 | hard set, n=40 |
|---|---|---|
| Hybrid, calibrated | −0.036 ± 0.025 (0 gained, 2 lost) | −0.25 ± 0.069 (0 gained, 10 lost) |
| Semantic, calibrated | −0.236 ± 0.058 (0 gained, 13 lost) | −0.325 ± 0.083 (1 gained, 14 lost) |
| Semantic, no threshold | +0.018 ± 0.080 (10 gained, 9 lost) | −0.075 ± 0.055 (1 gained, 4 lost) |

- **With no threshold, no difference from fine-tune A is shown, without any fine-tuning:** 0.691 vs 0.673 on heldout_v2 (+0.018 ± 0.080; a 95% range of about −0.14 to +0.18, so a gap of up to 7 queries either way is still possible). On the hard set bge-m3 trails: 0.85 vs 0.925 (−0.075 ± 0.055).
- **Its calibrated threshold throws that away.** At 0.7490 its semantic search finds 1 of the 55 heldout_v2 targets, so hybrid equals lexical (0 gained). The threshold comes from the synthetic dev split (77% lodging names), and bge-m3's scores on hand-written queries sit below it. Setting the threshold on a test set instead would be tuning on the test.
- The no-threshold column is a diagnostic only: without a threshold every search returns 5 places, so absent hotels get wrong answers (the reason for the v1.4 threshold).

**Verdict: not worth trying a hosted bge-m3 yet.** Calibration is the first blocker. On the production path (hybrid, calibrated) it adds nothing over lexical on the new set and is 2 to 10 queries worse than fine-tune A. It would become worth trying if a calibration that transfers to hand-written queries (for example a dev split with real query phrasings, judged on a third set) gave bge-m3's hybrid a paired gain over lexical. Until then semantic search stays off, and the Workers AI latency against the 300 ms timeout stays unmeasured.

**Limits:** base bge-m3 ran in fp32 on the Mac's GPU; Workers AI may run it at lower precision, so scores can shift slightly. Both sets have now been seen several times (v1.6 caveat). Local p50 latency (bge-m3 semantic 43–56 ms, A 10–12 ms) says nothing about the hosted service.

## v1.8 — Stage-2 Reranker, Abstention Gate, L1 Cache & Consolidated Evals

**Quality bars & constraints:**
- **Photon suggest latency cap:** `places/suggest.py` caps the Photon fallback at `SUGGEST_PHOTON_TIMEOUT_S = 1.5` s (`places/search` keeps `10.0` s).
- **L1 prefix cache:** thread-safe bounded `TtlCache` (`common.py`, `max_size=1024`, `ttl_s=300`) caches local-complete or non-Photon `suggest()` responses.
- **Stage-2 reranker & abstention gate (`places/rerank.py`):** combines `lexical_norm`, `semantic_score`, `distinctive_iou`, `geo_decay`, and `prominence_prior`. Semantic-only hits below `MIN_RERANK_SCORE = 0.20` or lodging/stop hits lacking both word overlap and `HIGH_CONFIDENCE_SEMANTIC = 0.92` are abstained.
- **Consolidated eval datasets (`ml/search/evals/`):** `eval_dev.json` (98 cases: `hard_queries.json` + `heldout_v2.json` + `booking_eval.json` + 16 extra `absent` negatives) for calibration/tuning only; `eval_test_v3.json` (60 fresh cases, including 12 `absent` negatives) locked as the blind test set. Both are excluded by `synth.held_out()`. Since 2026-12-18 a v4 split adds 200 cases: `eval_dev_v4.json` (100: the 60 `eval_test_v3` cases, which earlier results had been used on, plus 40 new) and `eval_test_v4.json` (100 new cases, never run, the new blind set). Each new split has 40 lodging, 26 bus-stop, 14 resort and 20 `absent` cases, in English, Japanese and Chinese, with typos and aliases. Every label was checked against the place index; both are in `synth.HELD_OUT`. `evaluate.py` still defaults to `eval_test_v3.json`, so pass `--cases` to use v4 or v5. `eval_test_v4.json` was scored once with the lexical baseline on 2026-12-18 and had only 12 Chinese cases to find, too few to compare semantic models, so it is now dev material. The blind set is `eval_test_v5.json` (200 new cases, never scored): English 80, Japanese 50, Traditional Chinese 35, Simplified Chinese 35, each about 20% `absent`, with 80 lodging, 52 bus-stop and 28 resort cases in all. Its tuning set is `eval_dev_v5.json` (100 new cases, 2026-12-18) with the same mix: English 40, Japanese 25, Traditional Chinese 18, Simplified Chinese 17, 20 `absent`; no query repeats or nearly copies (trigram Jaccard ≥ 0.5) a test v4 or v5 query. It supersedes `eval_dev_v4.json`, which stays for comparison. Cases whose label is uncertain carry `doubt` tags: `self_translated` (a Chinese name we translated ourselves), `dual_match` (the label accepts more than one place or entry), `outside_knowledge` (needs more than the indexed names) and `spelling_mismatch` (the data spells the name differently); 37 of test v5 and 20 of dev v5 have one. They stay in the sets and are reported as their own slice. `evaluate.py` reports `hit5_lang_*`, `absent_ok_lang_*`, `hit5_doubt_*` and `hit5_clean` (the cases without a `doubt` tag) next to the total. Report each language slice and the doubt slice as well as the total.

## v1.9 — Query-side OOS Guard, Cross-Encoder Reranking & Readiness Probe

- **Query-side NIL/OOS guard (`places/rerank.py` `is_out_of_scope`):** queries explicitly naming non-Hakuba ski regions (e.g. Niseko, Nozawa, Naeba, Rusutsu) short-circuit to `[]` before semantic or Photon calls. *(Since v1.19 the map's own box answers them with the resort.)*
- **Cross-Encoder + Platt Scaling (`ml/search/src/hakuba_search/reranker.py`, `server.py --reranker <id>`, since 2026-12-27 as one artefact: [SPEC-model-registry](SPEC-model-registry.md)):** Bi-Encoder (`e5-small`) recall followed by multilingual Cross-Encoder (`cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`) and Platt calibration (`a=0.224, b=-2.545` fit on `eval_dev.json`, `min_prob=0.3`).
- **Blind test (`eval_test_v3.json`, `56.4 ms/query`):** Lexical `0.771 ± 0.061 (37/48)` vs Hybrid `0.792 ± 0.059 (38/48)`, paired `+0.021 ± 0.021` (`1 gained, 0 lost`), `absent_ok = 11/12`; `eval_dev.json` `absent_ok = 20/20`; `booking_eval.json` `26/26` present, `4/4` absent.
- **Demo readiness (`main.py` `/api/readyz`, `scripts/demo_preflight.py`):** deep readiness probe checking index entries, Valhalla matrix reachability, and optional semantic server status.

## v1.10 — Exact search vs HNSW (experiment)

**Question:** should the vector search behind semantic search use an approximate index (HNSW) instead of comparing the query with every place (exact)? Plan written before any result.

- **Data:** the app's own index, plus every Overture lodging in Japan outside the Hakuba bbox (release 2026-11-18.0, confidence ≥ 0.5) as distractors, so there is a real larger corpus to test. Three nested sizes: Hakuba only, 10,000, all. The records are cleaned and de-duplicated by the v1.3 rules, then stored in the gitignored `ml/search/out/ann/` as Parquet, vectors (`.npy`) and a manifest naming the model and a hash of the texts. Nothing here reaches the app.
- **Fixed:** model `intfloat/multilingual-e5-small`, FAISS for both methods (`IndexFlatIP`, `IndexHNSWFlat` with M = 16, efConstruction = 100), one thread, one query at a time.
- **Queries:** synthetic ones from `synth.make_pairs`, split by place. The `train` places' queries (a sample of 500) choose `efSearch`; the `dev` places' queries report. `eval_dev.json` (hand-written) checks the user-visible result. `eval_test_v3.json` stays locked: an index choice does not need it.
- **Metrics:** *recall@10*, the share of the exact top 10 that HNSW also returns; *hit@5*, whether a correct place is in the top 5 (paired, with standard error); *p50 and p95 search time* in ms, without the time to embed the query.
- **Choice of efSearch:** the smallest of 10, 20, 40, 80, 160, 320 with recall@10 ≥ 0.99 on the tuning queries (320 if none).
- **Decision rule:** at the Hakuba size, use HNSW only if its recall@10 is ≥ 0.99, it loses no hit@5 query, and it saves at least 1 ms at p95. Otherwise keep exact.

**Results (2026-12-09, M1 Mac, FAISS 1.16.1).** 65,579 raw Japan lodgings → 62,156 kept outside Hakuba → 61,498 after de-duplication. Recall on 989 synthetic queries (any also used for tuning are dropped, a leak the review found), hit@5 on 52 hand-written ones (`eval_dev.json` without its absent and booking cases). Three runs gave the same recall and hits; times are from the third run.

| Places | efSearch | HNSW recall@10 | hit@5 exact → HNSW | Exact p50 / p95 ms | HNSW p50 / p95 ms | HNSW build |
|---|---|---|---|---|---|---|
| 1,015 (Hakuba) | 160 | 0.995 ± 0.001 | 24 → 23 (−0.019 ± 0.019) | 0.036 / 0.040 | 0.075 / 0.085 | 0.04 s |
| 10,000 | 320 (target missed) | 0.981 ± 0.002 | 22 → 21 (−0.019 ± 0.019) | 0.36 / 0.42 | 0.24 / 0.35 | 0.9 s |
| 62,513 | 320 (target missed) | 0.911 ± 0.005 | 20 → 15 (−0.096 ± 0.041) | 2.21 / 2.74 | 0.53 / 0.82 | 11 s |

**Decision: keep exact.** At the Hakuba size HNSW passes on recall but loses a hit@5 query and is about 2× slower at p95, because visiting 160 graph candidates costs more than one scan of 1,015 rows. The rule's 1 ms saving was out of reach at this size, since exact takes 0.04 ms: HNSW could not have passed whatever its recall. At 10,000 the p95 order changes between runs, so it is a tie.

**Why HNSW's recall is low** (exploratory): [the ablation study](../experiments/2026-12-09-exact-vs-hnsw.md). At efSearch 320 `efConstruction` is the build setting that matters most; the base graph reaches 0.99 only at efSearch 2560, where it is slower than exact; and query text is harder for the graph than place text.

**Limits:** one embedding model, one library, one machine; most queries are synthetic; times leave out embedding the query. In the larger sizes a same-named place elsewhere in Japan counts as a hit, for both methods alike.

## v1.11 — Latest data and hybrid search by rank fusion (experiment, 2026-12-09)

**Why:** check what the newest public data (Overture 2026-11-18, OSM of 2026-12-09) and a standard hybrid method (Reciprocal Rank Fusion of lexical and embedding rankings, with v1.9's cross-encoder + Platt as the score) do against production. The method changes once at a time against the data: [the write-up](../experiments/2026-12-09-latest-data-and-rrf.md).

**Results (eval_test_v3, 48 present + 12 absent):** production lexical 37/48 hit@5, 11/12 absent, p95 44 ms. RRF on the same data 40/48, 11/12, p95 130 ms (+0.050 ± 0.028 paired over 60). The latest data loses 5 test places that OSM mappers deleted on 2026-11-26 (lexical 32/48; −0.083 ± 0.036).

**Decision:** production unchanged. The latest data is not committed until a refresh flags vanished known places for review. RRF stays an experiment: the gain is 1.8 standard errors on a set used once before, and its cross-encoder doesn't fit the free Vercel function (v1.7).

`evaluate.matches` now scores coordinate cases (`expect`, 150 m), so `--cases eval_dev.json` no longer crashes on its 26 booking cases.

## v1.12 — BGE-M3 semantic search in production (2026-12-18)

**Why:** production was lexical only, because no embedding model fits the Vercel bundle (v1.7). Cloudflare Workers AI hosts BGE-M3, and a cutoff chosen on the hand-written dev set removes v1.7's blocker.

**How:** `services/search-worker` embeds the query with `@cf/baai/bge-m3` and compares it with the places' vectors, which ship with it as int8 (`export_vectors.py`). It answers the v1.4 contract, so `suggest()` is unchanged: lexical hits first, semantic hits only in the empty slots and through the abstention gate, lexical alone after 300 ms. There is no cross-encoder. The API now reuses one connection.

**Results** (the deployed Worker through production `suggest()`, Photon off; cosine ≥ 0.46, chosen on dev; ± is one standard error; differences are paired over all cases):

| Set | Lexical | With BGE-M3 | Absent places right | Difference |
|---|---|---|---|---|
| `eval_dev.json`, n=78 + 20 | 36/78 | 52/78 | 20/20 → 20/20 | +0.163 ± 0.038 |
| `eval_test_v3.json`, n=48 + 12 | 37/48 | 43/48 | 11/12 → 10/12 | +0.083 ± 0.043 |

Latency of the semantic step from the API in `hnd1`, 77 queries on a preview: p50 78 ms, p95 153 ms, 1 over 300 ms.

**Limits:** the test set has been used several times, so it is no longer blind, and its gain is about 2 standard errors. One absent hotel (Hakuba Velvet Moon Villa) now gets a look-alike. A place added to the index is not found by meaning until its vectors are exported and the Worker is deployed again. Search text goes to Cloudflare.

## v1.13 — Meilisearch → BGE-M3 cascade in production (2026-12-19)

**Why:** on test v5 (200 queries, scored once) the cascade answered 180/200, Meilisearch alone 165, BGE-M3 alone 157, the lexical matcher 132 ([report](../experiments/2026-12-18-search-preprocessing-dev-v5.md)).

**How:** `places/cascade.py` asks Meilisearch first and keeps hits with ranking score ≥ 0.35. If its best score is under 0.95, BGE-M3 (the v1.12 Worker) adds hits with cosine ≥ 0.50, but only when its top two differ by ≥ 0.05. The cascade gives at most 5 places, the page size it was scored on. The numbers come from `ml/search/experiments/2026-12-18-search/frozen-v5.json`. `clean_query` and the out-of-region rule run first, as before.

- Unchanged around it: an address query (`parse_hakuba_address`) skips the cascade and takes the old path to the address lookup, and when the cascade finds fewer than 3 places Photon fills in, so restaurants and konbini are still found (ADR-0010). Photon was not part of the scored config.
- On when `HAKUBA_MEILI_URL` is set; production also needs `HAKUBA_MEILI_KEY` (the search-only key). If Meilisearch is off, down or slower than 300 ms, search takes the v1.12 lexical path, and that page is cached for 5 minutes like any other.
- Not like the frozen config: the Worker drops BGE-M3 hits under 0.46, so when the second-best place is under that, BGE-M3 keeps a lone top hit instead of measuring the gap. Matched-text highlighting (`match`) and v1.10's semantic abstention gate are not used on the cascade path.
- Meilisearch 1.57 runs on Cloud Run in Tokyo (`infra/meilisearch/`). The index is baked into the image as a Meilisearch dump, so the service holds no state. It runs as its own service account, which may read only the master key, and scales to zero with at most one instance; Artifact Registry keeps the last 3 images. That keeps it in the free tier. After an idle period, the first search waits for a cold start and falls back to the lexical path.
- Rebuild after the place data changes: `infra/meilisearch/deploy.sh`.

**Parity:** the production code on dev v5 with fp32 BGE-M3 gives the frozen config's result exactly: hit@5 67/80, absent 20/20 (`cascade_parity.py`). Production calls the Worker's int8 vectors, whose scores can differ slightly.

## v1.14 — A kind of place is a filter (physical test, 2026-12-26)

**Problem.** "coffee near Happo" gave eight cafés up to 2,450 m away, then restaurants from 260 m: a page with room left was
filled up with every food tag.

- The words decide which OpenStreetMap tags answer (`places/query.py`): coffee words get cafés and coffee shops, bar
  words bars and pubs, "bakery" bakeries, onsen words baths. Only food words ("food", "restaurant", "ramen", "lunch") and
  the Food & drink chip get every food tag. A page is never filled up with another kind.
- Inside the kind, places go by the distance each row shows, from the place the query names.
- None within 3 km: the same kind within 15 km ("coffee near Cortina").
- The kind is the OpenStreetMap tag, so a café mapped as a restaurant (ルーツカフェ) comes with "food", not with "coffee".
- The search box: while someone types, "Plan route" is its icon alone, so "coffee near Happo" fits. A longer text scrolls
  with the caret, and shows its start again once the box is left (`e2e/search-text.spec.ts`).

## v1.15 — "No matches" only when somebody looked (production, 2026-12-26)

**Problem.** At 22:03 "coffee near Happo" said "No matches found". The log: `photon category search failed: ReadTimeout`. From
Vercel Photon takes 1.0 to 1.5 s and the limit was 1.5 s, so after each deploy, with the cache empty, the first search
could time out, and the API answered 200 with an empty list.

- A kind of place has no other source than Photon. When Photon fails and nothing was found, the API answers 502 (503 while
  it spares Photon) and the search box says that search is unavailable. What was found before the failure is still shown.
- Such a search waits up to 4 s. A name search keeps 1.5 s, since it has local results.
- The box asks once more after a 503.
- Every deploy is checked for it: `e2e-prod/smoke.spec.ts` fails when "coffee near Happo" gives no café or anything else.

## v1.16 — "ホテル" goes by distance on the live site too (production, 2026-12-26)

**Problem.** With the whole valley in view "ホテル" gave ホテルそよ風 first, 1.9 km from the village, and not Hotel Hakuba. The web
app sent the village as `near`, but Meilisearch is never told it, and it scores every name with "ホテル" in it about the same.
CI has no Meilisearch, so its tests passed on the lexical ranker, which does use the distance.

- A query of nothing but words for lodging ("ホテル", "hotel", "pension") skips the cascade and takes the lexical ranker: best
  match, then nearest to `near`. Every other query keeps the cascade's frozen config.
- For such a query lodging comes first and bus stops after it (v1.17): the "Hotel Hakuba" stop at the hotel's door had the
  same name and distance, and won the tie. A stop still comes up by its own name.
- `tests/places/test_cascade.py` runs it with Meilisearch answering; `e2e-prod/smoke.spec.ts` checks each deploy's first row.

## v1.18 — "Nearest" is on foot (2026-12-27)

**Problem.** Search ordered by the straight line. In a valley with a river and few bridges that misleads: Cortina's nearest
hotel by it is 2.7 km away and 7.6 km on foot.

- `places/near.py` orders every list that goes by distance: the chips, "coffee near Happo", and names that match equally
  well. The straight line only picks the 100 places that are measured, in one matrix call (4 to 13 ms).
- The live search gets it too, but only for places Meilisearch scored exactly the same. The page keeps the same places in
  the same order of quality, so the frozen config and its scores (v1.13) still hold for hit@5.
- `distanceM` and `distanceKind` (`walk` or `straight-line`) are on the rows ordered by distance. A place that can't be
  reached on foot comes last, with its straight line.
- Without routing (down, or `near` outside the valley) the straight line orders the list and every row says so. When routing
  failed, it is logged as an error.
- Evals call `suggest` without routing, so their numbers don't move.
- **Not yet:** the address lookup still breaks ties by the straight line, and "hotels near Cortina" is still read as a
  name, not as a kind of place.

## v1.19 — Every ski resort in Japan (2026-12-29)

`GET /api/places/suggest?japan=true` adds the resorts of [SPEC-japan-resorts](SPEC-japan-resorts.md); `places/resolve` takes
their `jp:` ids. Only the map's own search box sends it. Without it nothing changes: the From and To boxes, the MCP tools and
the evals keep the v1.9 guard and their answers.

- They come first when their name fits better than anything in the valley ("niseko"). Otherwise they take at most the last
  two rows, and only for a word spelled or half typed, not a guess at a typo.
- "norikura" and "happo" are the valley's first, whatever else starts that way.
- Names that fit equally well go by the number of lifts: "niseko" is Niseko United, not the nearer Niseko Moiwa.
- Words for lodging, and "coffee near Happo", never bring one.
- The Resorts chip with the map outside the valley lists the nearest of the whole country, by straight line.
- **Not measured:** no frozen eval covers these resorts. Tests in `services/api/tests/japan/` hold the rules above.
