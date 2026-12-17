# Hakuba Ski Map

A Google-Maps-style trip planner for skiers staying in **Hakuba Valley** (Nagano, Japan). Search for your hotel, then choose how to reach the slopes:

| Mode | What you get |
|---|---|
| 🚌 **Bus** | The nearest shuttle stops, the walk to them, the next departures, and arrival times at each resort, from transcribed 2026–27 timetables |
| 🚶 **Walk** | All 10 resorts ranked by walk time or resort size (total runs, skiable area, run length), and a walking route and ETA to a resort or any place |

It also has stops along the way, saved places (kept in your browser only), turn-by-turn "pilot" guidance for phones, and a light pixel-game layer (stamps and quests for the resorts you visit).

> Status: a personal project, built for the author and friends planning Hakuba trips, and open to anyone as a demo. It covers only Hakuba Valley, but the data model doesn't hard-code the region.

**ML or AI engineer?** Start with [docs/ml-tour.md](docs/ml-tour.md): where the models sit, what each is judged on, and six decisions with runnable toy examples.

## Try it

Live at **https://jp-ski-map.vercel.app** (free hosting, best on a phone). Each link below starts from a hotel in Hakuba:

- [Try a walk to Happo-One](https://jp-ski-map.vercel.app/?from=36.69711,137.85393&mode=walk&resort=happo-one): a working walking route to Happo-one. On a phone, tap **Start** or **Preview** and allow location: away from Hakuba the route plays as a simulated trip, with turn-by-turn guidance.
- [Bus departures](https://jp-ski-map.vercel.app/?from=36.69711,137.85393&mode=bus): the next shuttle departures to each resort. Outside the ski season it shows the next service date; set **Leave after** to a January date to see a full day.
- [Walk ranking](https://jp-ski-map.vercel.app/?from=36.69711,137.85393&mode=walk): the 10 resorts ranked by walk time; change the sort to a resort size.

The first request after a quiet spell can take about 5 s while the server starts.

## Stack

- **Web:** Next.js 16, React 19, MapLibre GL (via react-map-gl), Tailwind, TanStack Query, in `apps/web`
- **API:** FastAPI + Pydantic (Python 3.12, uv), in `services/api`; the web app talks only to `/api` (OpenAPI docs are disabled in production)
- **Routing:** self-hosted [Valhalla](https://github.com/valhalla/valhalla) in Docker, on road tiles built only for Hakuba Valley (`infra/valhalla`)
- **Data:** JSON files in `data/`, reviewed as git diffs and validated on every load. There's no database
- **Place search & weather:** place search uses our own lexical index first, then BGE-M3 embeddings on Cloudflare Workers AI (`services/search-worker`) for what it misses, with [Photon](https://photon.komoot.io) as a fallback; weather comes from [Open-Meteo](https://open-meteo.com). Core map, search, and routing use free/open sources; optional `/ask` (Ask Maps) uses Anthropic Claude when enabled.

## Run it locally

Needs Node 24+, pnpm, [uv](https://docs.astral.sh/uv/) and Docker.

```bash
# one-time
pnpm install --dir apps/web
uv sync --project services/api
docker compose -f infra/docker-compose.yml up -d valhalla   # first run builds the routing tiles (~10–20 min)

# dev: API on :8010, web on :3000
uv run --project services/api fastapi dev services/api/src/hakuba_api/main.py --port 8010
pnpm --dir apps/web dev
```

To try it on a phone on the same network, run `pnpm --dir apps/web dev:https` instead of `dev`. It serves `https://<your-computer's-IP>:3443` with a self-signed certificate.

## Tests and quality gates

```bash
make check   # lint, typecheck, and docs check across all projects
make test    # unit/contract tests and data validation
pnpm --dir apps/web e2e   # Playwright; needs the API and Valhalla running
```

- **Unit:** pytest for the API (ranking, the bus query, validators, adapters on recorded fixtures); Vitest + Testing Library for the web app.
- **End to end:** about 330 Playwright tests, organised by user goal (set the start, reach a destination, plan a bus trip, stops and navigation, resilience to failing endpoints) on phone and laptop sizes, with real touch events. Known bugs are kept as `test.fail()` with an id, so a fix shows up as "expected to fail, but passed".
- **WebKit in the default run:** `touch-targets.spec.ts` also runs on WebKit (it sizes form controls its own way), so a full `pnpm e2e` needs `pnpm --dir apps/web exec playwright install webkit` once.
- **iPhone (WebKit):** `npx playwright test -c playwright.iphone.config.ts` runs key journeys on WebKit with iPhone emulation, the engine every iOS browser uses.
- **CI** (GitHub Actions) runs lint, type checks, unit tests, data validation and the production build on every push.

## How it's built

Every feature goes through written stages (see [CONTRIBUTING.md](CONTRIBUTING.md)):

1. **Spec:** [docs/specs/SPEC.md](docs/specs/SPEC.md) holds the capability map. Each module has its own `docs/specs/SPEC-<module>.md`, with objective, rules, boundaries and acceptance criteria.
2. **Plan and tasks:** these live in [tasks/plan.md](tasks/plan.md) and [tasks/todo.md](tasks/todo.md).
3. **Changelog:** notable changes are tracked in [CHANGELOG.md](CHANGELOG.md).
4. **Test-first implementation.**
5. **Review.**

UX work starts from evidence. `docs/ux/` holds a four-evaluator heuristic review and a goal-by-device journey matrix. It also holds *behaviour cards* that record how Google Maps behaves for the same task, so we can say what we adopt and what we don't. Those cards are observed by a person, with [REA](https://github.com/morluto/rea) capturing only accessibility trees. REA browser scenarios also give step-by-step before/after comparisons of our own app for each fix.

## Project layout

```text
apps/web/          Next.js 16 frontend (src/components, src/lib, tests/, e2e/, e2e-iphone/)
services/api/      FastAPI service (src/hakuba_api, tests/)
services/mcp/      Read-only MCP server & /ask endpoint (src/hakuba_mcp, evals/, tests/)
ml/search/         Offline semantic search & Stage-2 reranker (src/hakuba_search, evals/, tests/)
ml/timetable_vlm/  Offline 2-VLM shuttle timetable compiler (src/timetable_vlm, tests/)
pipeline/          Offline data-rebuild stage DAG (src/hakuba_pipeline, seeds/, tests/)
data/              Resorts, bus stops, timetables, estimates, and lodging snapshots (JSON)
infra/             Docker Compose and the Valhalla tile build
docs/              Architecture, specs/ (SPEC*.md), ADRs, ml-tour, UX evidence
scripts/           CI, deploy, retro, and doc-check helpers
tasks/             Plan and active task backlog
Makefile           Uniform check, test, docs, and dev targets
```

## Licence and data

The code is under the [MIT licence](LICENSE). The bundled data comes from third parties under their own licences, and map data is © OpenStreetMap contributors. See [DATA-LICENSES.md](DATA-LICENSES.md) for sources and attribution.

Bus timetables are transcribed from the operators' published 2026–27 timetables for trip planning. Always check the official timetable before you travel.
