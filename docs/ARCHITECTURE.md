# How it works: a guided tour

Hakuba Ski Map answers one question: which shuttle can I catch from my hotel, and would walking be faster? It is a
web map (`apps/web`) in front of one Python API (`services/api`). The API reads reviewed JSON files, a road engine that
runs inside its own process, and a few public snow and weather sources. An MCP server (`services/mcp`) gives the same
answers to AI assistants. There is no database and no user account. Data changes through pull requests, and saved
places stay in the visitor's browser.

```text
 skier ──> apps/web (Next.js, MapLibre)       AI assistant ──> services/mcp (7 tools)
                     │                                            │
                     └────────────────> services/api <────────────┘
                                             │
    ┌──────────────────┬─────────────────────┼───────────────────────┐
 data/*.json     Valhalla, in process   snow and weather        place search
 resorts, stops,  walks and roads       the resorts' own pages  Meilisearch, then
 timetables,                            Weathernews, SURF&SNOW  services/search-worker
 lodging                                Open-Meteo (model)      (BGE-M3) when unsure

 offline, by hand:  pipeline/ + ml/timetable_vlm ──> drafts ──> human review ──> data/
                    ml/search ──> thresholds and vectors for place search
                    services/mcp/evals ──> grades for the seven tools
```

## Read these files in this order

| # | File | What it owns | The one idea in it |
|---|---|---|---|
| 1 | `data/resorts.json`, `data/bus/timetables/` | The facts | Unknown is `null`, never a guess |
| 2 | `services/api/src/hakuba_api/common.py` | Shared types, time zone, errors, caches | Every module speaks these few types |
| 3 | `services/api/src/hakuba_api/main.py` | The whole app: routers, limits, errors | One error type becomes one HTTP answer, here only |
| 4 | `services/api/src/hakuba_api/snow/report.py` | `ResortSnow`, the one snow record | What is reported goes ahead of the model |
| 5 | `services/api/src/hakuba_api/ranking.py` | The resort list and the morning brief | One sort key at a time, unknowns last |
| 6 | `services/api/src/hakuba_api/bus/query.py` | Which bus to take | Pure functions: walks, a time and timetables in, options out |
| 7 | `services/api/src/hakuba_api/routing/client.py` | Walks and roads | The same Valhalla, in process or over HTTP |
| 8 | `services/api/src/hakuba_api/places/cascade.py` | Search engines and their thresholds | Ask the second engine only when the first is unsure |
| 9 | `services/api/src/hakuba_api/places/suggest.py` | The search box's answer | Every engine may fail; the local list still answers |
| 10 | `services/mcp/src/hakuba_mcp/server.py` | The seven tools | Each trims one API answer to what a planner needs |
| 11 | `apps/web/src/lib/url-state.ts` | What a shared link says | The view is in the URL |
| 12 | `apps/web/src/lib/use-trip.ts` | From, to, stops, mode | One trip; the panels and the map both read it |
| 13 | `apps/web/src/components/MapShell.tsx` | The page | Holds the state and hands it to the map and the panels |
| 14 | `apps/web/src/components/MapView.tsx` | The map | Draws what it is given; decides nothing |
| 15 | `services/mcp/evals/run_eval.py` | The agent eval | Grade the tool calls behind an answer, not only its words |

The browser's types come from the API: `apps/web/src/lib/api-types.ts` is generated from its OpenAPI schema by
`pnpm --dir apps/web gen:api`. Change the Python model, never that file.

## Snow

**Where:** `services/api/src/hakuba_api/snow/`, then `apps/web/src/lib/snow-contract.ts`.

1. `reported.py` reads each resort's page and Weathernews, once per half hour. `openmeteo.py` reads the model hourly.
2. `router.py` (`get_snow`) puts them together, and it is the only place that does.
3. `report.py` writes one `ResortSnow` per resort, each value with its source and its time.
4. `/api/snow/resorts` serves it to the map, the lists and the cards. `/api/rank` and the MCP tools use the same values.

**Must not break:** reported first, then the model, labelled as one. No data is `null` and shows as "—", never 0.

**Lift counts: which page shows which.** The API sends a lift count only when the resort updated it today (Japan time).
- **The home list shows the last count this browser knows.** `snow-contract.ts` keeps the last answer for 10 minutes,
  and for longer when a refresh fails, as it does offline. The count's own time is shown with its source.
- **`/today` shows only what was reported today.** The server builds it from `/api/brief`, and `reported_today` in
  `ranking.py` drops anything older, along with the model's snow.

So a list left open, or one opened just before a resort's update, can differ from `/today`. That is by design.

## Search

**Where:** `services/api/src/hakuba_api/places/`; the second engine is `services/search-worker/index.js`.

1. `/api/places/suggest` gives the text to `suggest.py`. A kind of place ("coffee"), a bare "ホテル" (hotel) and an
   address have their own lookups there and skip the two engines below.
2. `cascade.py` asks Meilisearch and keeps scores of at least 0.35. At 0.95 or more it stops there.
3. Below that it asks BGE-M3, which must reach cosine 0.50 and lead its runner-up by 0.05.
4. Photon (OpenStreetMap) fills a short list, only with names that share a distinctive word with the query.
5. With Meilisearch off or slow (0.3 s), `index.py` ranks the names in memory instead.

**Must not break:** no answer beats a confident wrong hotel. The numbers were set on the dev set and scored once on the
test set ([place search](specs/SPEC-place-search.md)). A new number needs a new dev run.

## Timetable and routing

**Where:** `services/api/src/hakuba_api/bus/` and `routing/` beside it; `apps/web/src/components/BusPanel.tsx`.

1. `/api/bus/options` gets the walk to every stop from Valhalla. A hotel's own pickup stop is a walk of 0.
2. `season.py` picks the day's timetables: published, or last season's moved forward and marked `expected`.
3. `query.py` tries each trip, boarding stop and resort, and keeps the best three options for each resort.
4. The panel lists them. Choosing one draws its walk (`/api/routes`) and its ride (`/api/route/path`).

**Must not break:** a printed time, an estimate ("≈") and an unknown time stay three different things. Only reviewed
timetables are served, and board-only and alight-only stops are respected. `gtfs.py` exports a feed from the same files;
it is never edited by hand.

## The 3D table

**Where:** `apps/web/src/components/MapView.tsx`, `components/map/ProjectionLayers.tsx` and `components/map/TableLight.tsx`
under `apps/web/src/`.

1. `lib/table.ts` is the arithmetic: where the camera stands, how labels stack, when a device is too slow.
2. `lib/use-table-stage.ts` sets the table around the terrain, and gives up 3D when frames come late.
3. `ProjectionLayers.tsx` colours the ground with one thing at a time: weather, new snow, lifts, shuttles or sun.
4. `TableLight.tsx` runs a second canvas of light over the map. `lib/table-light/scene.ts` draws it.

**Must not break:** the table shows the same API values as the flat map. Light is decoration, so the light may switch off
and the map must not change. A person's own choice of 3D or flat wins over the frame guard.

## MCP

**Where:** `services/mcp/src/hakuba_mcp/`.

1. `remote.py` receives a call at `/mcp`, checks its limits and passes it to `server.py`.
2. The tool makes at most two GET calls to the API and returns ids, names, minutes and centimetres.
3. `tracing.py`, when switched on, records tool names, argument names and durations, never their values.
4. `ask.py` is the separate, optional Ask Maps answer. It has five of the seven tools and a spending limit.

**Must not break:** seven read-only tools and their schemas. Assistants already connected depend on both.

## Eval

**Where:** `services/mcp/evals/` for the agent, `services/api/src/hakuba_api/places/eval_search.py` for search in CI,
`ml/search/` and `ml/timetable_vlm/` for the models.

1. `run_eval.py` asks an agent the trip questions, or loads saved answers with `--grade-only`.
2. `graders.py` checks the tools called and their arguments. `mlflow_scorers.py` runs the same checks in MLflow.
3. CI grades three saved answers and compares them with `services/mcp/evals/baselines/main.json`. It calls no model.

**Must not break:** a test set is scored once; tune on dev. Numbers from different sets or dates never share a table.
[Experiment summary](EXPERIMENT_SUMMARY.md) has the results, their splits and their dates.

## From a commit to production

`.github/workflows/ci.yml` runs every check. On `main` it then stages a build on Vercel, tests that build with
`apps/web/e2e-prod/`, and moves the domain to it only if the tests pass. [Production acceptance](HANDOFF.md) covers
recovery, [the specs](specs/SPEC.md) hold each module's contract, and [the ADRs](adr/) record the decisions.

## Follow-ups

[The catalogue](../data/resorts.json) still has one missing day-ticket price and five unknown night-skiing flags.
[ADR-0003](adr/0003-day-ticket-price.md) defines the price field. Four stops have no coordinates.
[Maintenance notes](../tasks/todo.md) list the rest, and [data provenance](../DATA-LICENSES.md) says where each file
comes from. The first architecture audit and its 12 follow-ups are in
[an earlier version of this page](https://github.com/r03922123/jp_ski_map/blob/34796a8/docs/ARCHITECTURE.md#follow-ups).
