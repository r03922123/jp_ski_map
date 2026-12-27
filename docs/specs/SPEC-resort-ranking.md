# Spec: resort-ranking

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: resort-catalog, routing, snow-conditions. Consumed by: web-app (🚶 Walk tab).

*2026-11-25: Drive mode removed. The travel-time key is `walk_time` (a walk matrix; measured 0.042 s median, n=5, local, vs 0.05 s for the road matrix), and `maxDriveMin` is `maxWalkMin`.*

*2026-11-25: the web offers two sorts, walk time and terrain size, so each card's Details shows only their factors (walk time, runs) ~~plus crowd until it is removed~~. The API still returns every factor for the MCP `rank_resorts` tool. Snow stays on the card's ❄ line, with its source.*

*2026-11-25, later: `terrain_size` is the total run length each resort reports (`totalRunsM`, m), no longer its run count. Resorts count runs differently: Tsugaike reports 11 runs (7th of 10) but 20.5 km (2nd), Cortina 16 runs (2nd) but 13.3 km (5th). The factors also carry `runs` and `area_ha`, so a card shows all three sizes.*

*2026-11-25, last: `terrain_size` is gone. `runs`, `area` and `run_length` are each a sort key of their own, all with the lift tiebreak, and the web offers all three beside walk time. A card's Details lists only these sizes: walk time is in its header, ~~the crowd score and reasons are in Sources & weights,~~ and the snow time moved into the snow source there.*

*2026-12-22: two more keys, `new_snow` and `lifts_open`. The web offers new snow (its default), snow depth, nearest (`walk_time`) and lifts open, in rows with four fixed cells ([SPEC-snow-presentation](SPEC-snow-presentation.md)); the sizes are on the resort's page. The API's own default stays `walk_time`.*

*2026-11-26: the crowd estimate is removed ([ADR-0011](../adr/0011-remove-crowd-estimate.md)). The `crowd` sort key, the `crowd` factor and field, and the `date` parameter (it only chose the crowd estimate's day) are gone; `sort=crowd` is a 422. "Sources & weights" is now "Sources".*

*2026-12-27: the model no longer ranks. `new_snow` and `snow_depth` use reports only, and a resort without one has `rank: null`. `fresh_snow` (it mixed in a forecast) is removed: `sort=fresh_snow` is a 422 that lists the valid sorts.*

## Objective
From the user's origin, rank all resorts by **one criterion the user chooses**, and show every factor's value so the user can compare resorts themselves.

**Decision (2026-10-28):** v1 has no combined "best overall" score. Every factor is a separate sort option. A weighted or learned "best" score is a research item (see Open Questions).

## Criteria (sort keys)
| key | Meaning | Better = |
|---|---|---|
| `walk_time` (default) | Valhalla walking duration to the nearest access point | lower |
| ~~`fresh_snow`~~ | ~~`new_snow` + 0.5 × next24h~~ (removed 2026-12-27) | ~~higher~~ |
| `new_snow` | new snow today, as the resort reports it | higher |
| `lifts_open` | lifts open out of all, as the resort reports today | higher |
| `snow_depth` | depth the resort reported in the last 48 h | higher |
| ~~`crowd`~~ | ~~crowd score for the date~~ (removed 2026-11-26) | ~~lower~~ |
| `runs` | runs, as the resort counts them, then lifts as tiebreak | higher |
| `area` | skiable area (ha), then lifts as tiebreak | higher |
| `run_length` | total run length (m), as the resort reports it, then lifts as tiebreak | higher |
| `vertical` | vertical drop | higher |
| `price` | day ticket JPY | lower |

Filters: `nightSkiing`, `hakubaValleyPass`, `maxWalkMin`.

## Interface
- `GET /api/rank?from=lat,lng&sort=walk_time&nightSkiing=&hakubaValleyPass=&maxWalkMin=` → `RankedResort[]`
```jsonc
{ "resortId": "hakuba47", "name": "…", "rank": 1,             // null if sortValue is
  "sortValue": 840,                       // raw value of the chosen key (null if unknown)
  "walkS": 840, "walkDistanceM": 9200, "accessPointId": "hakuba47-base",
  "factors": { "walk_time": 840, "new_snow": 22, "snow_depth": 110,
               "runs": 8, "area": 32, "run_length": 13570,
               "vertical": 818, "price": 7500 },  // raw values
  "snow": { …SnowReport }, "statsSource": "…", "website": "…" }
```

## Rules
- Sort by the raw value in the key's direction. Ties are broken by `walk_time`, then by `resortId`.
- The morning brief (`GET /api/brief`, [SPEC-share-cards](SPEC-share-cards.md)) has no origin: it uses the `new_snow` sort on reported
  values only, with ties to more lifts open.
- `null` sorts last for its key and is shown as "—" in the UI. It also gets no place: `rank` is `null`.
- **Snow and lifts rank by reports only.** A resort that reported nothing comes after the ranked ones, as "not
  reported". For `new_snow` and `snow_depth` it may carry `modelFallback: {value, source: "model", provider, asOf}`, to
  show beside it with its label.
- Weathernews' depth has no time, so it can't be shown to be under 48 h old and doesn't rank. A reported depth of 0
  ranks only for a resort that says it is closed.
- The answers for one recorded day are in `services/api/tests/fixtures/ranking/`. A change to them is a change to review.
- Walk time comes from one Valhalla walking matrix call (origin → all access points), taking the min per resort.
- Ranking is a pure function `rank(resorts, factors, sort, filters) -> list[RankedResort]`. Data fetching happens in the router.

## Acceptance Criteria
- [ ] Each sort key orders correctly on a fixture set (unit tests, no network).
- [ ] Null handling: a resort with a null price comes last under `price` and is unaffected under the other keys.
- [ ] Filters remove the right resorts (unit tests). `maxWalkMin` uses the walk time from the matrix.
- [ ] Unknown `sort` → 422.
- [ ] The response contains all resorts that pass the filters, in < 1 s locally.

## Performance (measured 2026-10-29, local)
- Valhalla matrix (1 origin → 12 access points): ~0.11 s. A warm `/api/rank`: ~0.05 s.
- A cold `/api/rank` takes ~1.3 s, because the hourly snow cache misses and Open-Meteo takes ~1.2 s. If that becomes noticeable, warm the snow cache on startup or in the background (not done in v1).

## Boundaries
- Ask first: adding any combined score (weighted, ML or personalized) before the research item below is done.

## Open Questions (research backlog)
- **"Best overall":** how to combine factors. Options: user weight sliders, sensible preset profiles ("powder chaser", "beginner family", "short drive"), or learning from user choices. Decide after v1 is in use.

## v1.1: Sources and weights, one tap away (2026-11-19, draft)

> ~~Its crowd parts (contributions, weights, the Crowd row)~~ were removed on 2026-11-26 with the crowd estimate
> ([ADR-0011](../adr/0011-remove-crowd-estimate.md)). The disclosure is now called "Sources" and lists the sources only. The rest of this section is the
> record of the original change.

**Objective.** A skier who doubts a number in the ranked list can see where it came from and, for the crowd
score, how it was added up, without that detail cluttering the list. Today each row's "Details" shows the raw
factor values and the crowd reasons, but no source links and no weights (checked 2026-11-19 in
`apps/web/src/components/ResortList.tsx`).

**What changes.**
1. **API, crowd-level.** `CrowdEstimate` gains `contributions: [{ "label": str, "weight": float }]`, one entry
   per term the heuristic added, in the order it added them: day type, the counted peak period, powder, resort
   prior, season edge. `weight` is the exact amount added (season edge is negative). An overlapping peak period
   that wasn't counted (only the largest counts) is listed with weight 0, so `contributions` and `reasons`
   carry the same labels in the same order. `reasons` stays unchanged: the web app and the MCP tool
   (`services/mcp/src/hakuba_mcp/server.py`, `crowdReasons`) read it. `score` stays `clamp(0..1, round(sum))`.
2. **API, resort-ranking.** `RankedResort` gains `statsSource` and `website`, copied from the catalog
   (`Resort.stats_source`, `Resort.website`). `statsSource` is free text with URLs in it, as stored.
3. **Web.** Inside each row's existing "Details", a second `<details>` named "Sources & weights", closed by
   default (that is the "hidden" part: two taps to reach it, zero extra height in the list). It shows:

   | Factor | Source shown |
   |---|---|
   | Walk time | "OpenStreetMap roads, Valhalla router" → https://www.openstreetmap.org/copyright |
   | Fresh snow, snow depth | "Open-Meteo model" (or "reported" when `depthCm.source` says so) → https://open-meteo.com/ |
   | Crowd | each contribution as `label  +0.30`, then `sum`, then "capped to 0–1" if the sum was outside, then the level thresholds (< 0.30 low, < 0.55 medium, < 0.80 high) |
   | Resort stats (was: Runs, vertical, price) | `statsSource` with each `http(s)://` URL turned into a link, then the resort `website` |

   Links open in a new tab with `rel="noopener noreferrer"`. Only `http:` and `https:` URLs become links;
   anything else stays plain text.

**Assumptions (decided, say if wrong).**
- "Hidden" = a closed disclosure inside Details, not a tooltip: tooltips don't work on touch, and this app is
  phone-first (SPEC-web-app v1.9).
- Peak-period `source` text in `data/crowd_periods.json` isn't a URL ("approx. NSW/VIC term dates"), so it isn't
  shown; adding real URLs there is a data task, not this change.
- English labels, like the rest of the list.
- No new dependency: the URL-to-link split is a small regex in the component.

**Done when.**
- [ ] pytest: for the two crowd fixtures in [SPEC-crowd-level](https://github.com/r03922123/jp_ski_map/blob/f2d6a83/docs/specs/SPEC-crowd-level.md), `sum(c.weight for c in contributions)`, rounded
  and clamped, equals `score`, and every weight equals its `CrowdConfig` or `crowd_periods.json` value.
- [ ] pytest: Jigatake (prior 0) has no prior entry; two overlapping peak periods give one counted entry and one
  weight-0 entry; `contributions` labels == `reasons`.
- [ ] pytest: `/api/rank` rows carry `statsSource` and `website` equal to the catalog.
- [ ] `src/lib/api-types.ts` regenerated with `pnpm --dir apps/web gen:api`, not hand-edited.
- [ ] vitest (`tests/ResortList.test.tsx`): "Sources & weights" is closed by default; opened, it shows a link per
  URL in `statsSource` with the exact href, the Open-Meteo and OSM links, and each crowd weight with its sign;
  a `javascript:` string in `statsSource` renders as text, not a link.
- [ ] Screenshot of one opened row at phone width (375 px), list height unchanged while closed.
- [ ] All CI checks (`make check`, `make test`) pass for services/api, services/mcp and apps/web.

**Commands.** `uv run --directory services/api --frozen pytest -q`, then `ruff check`, `ruff format --check`,
`pyright`; `pnpm --dir apps/web gen:api` (API on :8010), `pnpm --dir apps/web test tests/ResortList.test.tsx`,
`pnpm --dir apps/web exec biome ci`, `pnpm --dir apps/web typecheck`.

**Files.** `services/api/src/hakuba_api/crowd/{models,heuristic}.py`, `ranking.py` (+ where RankedResort is
built), their tests; `apps/web/src/lib/api-types.ts`; `apps/web/src/components/ResortList.tsx`, its test.
About 150 changed lines: one PR.

**Boundaries.**
- Always: keep `reasons` and every existing field; additive API change only.
- Ask first: changing any weight or the score formula; a combined ranking score (see Open Questions).
- Never: render a non-http(s) URL as a link; fetch the source pages from the client.
