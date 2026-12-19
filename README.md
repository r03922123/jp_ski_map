# Hakuba Ski Map

**Which shuttle can I catch from my hotel, and would walking be faster?**
This phone-first trip planner connects multilingual place search, shuttle timetables
and walking routes across the ten ski resorts of Hakuba Valley, Japan.

[Live demo](https://jp-ski-map.vercel.app/) · [Walk to Happo-One](https://jp-ski-map.vercel.app/?from=36.69711,137.85393&mode=walk&resort=happo-one) · [Find a shuttle](https://jp-ski-map.vercel.app/?from=36.69711,137.85393&mode=bus)

**Use your own AI chat.** Open the live demo above and choose **Explore Hakuba**
→ **Connect an AI assistant**, or open `/connect` on the same site. Copy the
server URL into a remote MCP connector with authentication set to None.
[Setup and example](services/mcp/README.md#connect-your-ai-chat).

Open **Explore Hakuba** to compare rental shops by the walk with gear, plan a
grocery stop or share a meeting time. Friends can choose their own starting point.
The five village pins are approximate. Check the linked business for current hours
and rental availability.

Open **Map layers**, select **Bus lines** and tap a stop. Pick a shuttle code to
follow one line. Stop pins still show the whole network. For a winter example, set **Leave after**
to 08:00 JST on January 12, 2027. Check the [operator timetable](https://www.hakubavalley.com/en/access_en/shuttlebus_en/)
before travel. Outside the season, the app can show the next service date.

<img src="docs/screenshots/production-map.png" width="265" alt="Colour-coded shuttle routes and resort pins in Hakuba Valley"> <img src="docs/screenshots/production-stop.png" width="265" alt="JR Hakuba Station departures, boarding rules and service dates">

Production screenshots, December 2026. Map data © OpenStreetMap contributors.
Timetables from Hakuba Valley Promotion Board. [Sources and attribution](DATA-LICENSES.md).

## Three decisions backed by experiments

| Question | Evidence | Decision |
|---|---|---|
| When should search use embeddings? | 180/200 correct with a cascade vs 165 with Meilisearch alone, including absent places | Ask BGE-M3 only for uncertain matches |
| Can an agent justify its trip plan? | MLflow grades passed 95/100 dev and 97/100 held-out saved answers before the timetable rule was added | Test tool calls and table times offline. Use model judges separately |
| Can a model transcribe a shuttle poster? | All four single-model drafts parsed, only two passed validation | Keep model drafts offline. Serve reviewed schedules covering 374 trips |

[Experiment summary](docs/EXPERIMENT_SUMMARY.md) covers test splits, costs, failure cases and uncertainty.

## Architecture

```mermaid
flowchart LR
  U[Skier] --> W[Next.js and MapLibre]
  C[Agent] --> M[Seven MCP tools]
  W --> A[FastAPI on Vercel]
  M --> A
  A --> V[Valhalla road tiles]
  A --> MS[Meilisearch on Cloud Run]
  A -->|Uncertain matches| B[BGE-M3 on Workers AI]
  A --> D[(Reviewed JSON and estimates)]
  P[Offline timetable drafts] --> R[Validation and human review]
  R --> D
  D --> G[GTFS export]
  M -. Saved evaluation calls .-> E[MLflow offline evaluation]
```

| Component | Reason for choosing it | Verification |
|---|---|---|
| Next.js and MapLibre GL | One interactive map for walking and shuttle journeys | Chromium smoke tests and a phone-sized stop card check |
| FastAPI and Pydantic | A shared typed contract for the browser and agent | API tests and data validation |
| Valhalla | Local road routing works without a routing API per request | [Comparison with the routing server](docs/specs/SPEC-deploy.md) |
| Meilisearch and BGE-M3 | Fast name lookup with multilingual retrieval when needed | Paired comparison with lexical, single-engine and managed alternatives |
| Reviewed JSON and GTFS | Auditable edits and a portable transit feed | Pandera, feed regeneration and MobilityData validation |
| MCP and MLflow | Inspect the calls behind an answer and replay failures | Three CI examples and a negative test for invented departures |

[Runtime details](docs/ARCHITECTURE.md) · [Production acceptance](docs/HANDOFF.md) · [Release notes](CHANGELOG.md)

## Run locally

Use Node 24+, pnpm, uv and Docker. From the repository root, prepare the dependencies
and start the routing service. The first run builds road tiles.

```sh
pnpm --dir apps/web install --frozen-lockfile
uvx --from 'uv==0.9.30' uv sync --directory services/api --frozen
docker compose -f infra/docker-compose.yml up -d valhalla
```

Start the API and browser in separate terminals.

```sh
uvx --from 'uv==0.9.30' uv run --directory services/api --frozen fastapi dev src/hakuba_api/main.py --port 8010
pnpm --dir apps/web dev
```

Open [localhost:3000](http://localhost:3000). Without hosted search configuration
the app uses local lexical matching. [Offline checks](docs/EXPERIMENT_SUMMARY.md#reproduce-safely)
exercise search, timetable validation and agent grading without paid inference.

## Limitations and future work

**Maintenance Mode.** The demo covers one valley. Times are schedules or marked road
estimates. Snow values are modelled. The most useful missing evidence is observed
arrival error, human agreement with model judges and real-device testing.
Production tracing is disabled. See [remaining limitations](tasks/todo.md).

[MIT licence](LICENSE) for code. [Separate terms](DATA-LICENSES.md) apply to data.
