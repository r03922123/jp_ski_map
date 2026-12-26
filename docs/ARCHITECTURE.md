# How a trip is planned

The [system diagram](../README.md#architecture) shows the deployed services. This page
follows the requests and explains which data each component owns.

## From a hotel to a resort

1. The [web app](../apps/web/src/components/MapShell.tsx) owns the map, selected
   origin, journey cards and shareable route state. Browser storage holds saved places.
   A search returns stable IDs and coordinates. Picking an origin is separate from
   viewing a search result.
2. [Place search](../services/api/src/hakuba_api/places/cascade.py) normalizes a query
   and filters outside-region requests. The API asks Meilisearch on Cloud Run first.
   It keeps scores of at least 0.35. Below a best score of 0.95, BGE-M3 can add
   results with cosine similarity at least 0.50 and a top-two gap of at least 0.05.
   A lone candidate has no gap to measure. The Worker filters low scores before this
   comparison. Address lookups bypass the cascade. Photon can fill short result lists.
   [Failure handling and parity](specs/SPEC-place-search.md) cover the lexical fallback.
3. The [ranking service](../services/api/src/hakuba_api/ranking.py) combines the resort
   catalogue with walking times and modelled snow. A sort by total runs uses resort
   facts. The walking times come from a Valhalla matrix. A selected walk requests
   path geometry and instructions from [routing](../services/api/src/hakuba_api/routing).
4. [Bus planning](../services/api/src/hakuba_api/bus) uses local dates in Japan,
   stop order, boarding restrictions and the walk to each stop. A named hotel's
   own pickup can require zero walking. The UI distinguishes a departure from an
   arrival at an alight-only stop. The [line layer](../apps/web/src/components/map/BusLinesLayer.tsx)
   fetches GeoJSON on demand.
5. A [stop card](../apps/web/src/components/StopLines.tsx) shows service periods,
   fare rules and times. The official timetable is authoritative. A scheduled
   departure, estimated arrival and live vehicle position are different observations.

## Data boundaries

| Source | Published form | Refresh and failure behaviour |
|---|---|---|
| [Resorts](../data/resorts.json) and lodging snapshots | JSON and indexes | Review changes, then refresh search indexes. Unknown facts remain missing |
| [Open-Meteo adapter](../services/api/src/hakuba_api/snow) | Weather model estimates | Keep the observation timestamp visible when cached data is used |
| [Operator timetable](../data/bus/sources.json) | Reviewed JSON, estimates, route shapes and derived GTFS | Offline drafts require human review. Preserve boarding rules and mark estimates. [Feed checks](specs/SPEC-bus-schedules.md) guard publication |
| [Road tiles](../infra/valhalla) | In-process Valhalla on Vercel | Local development uses Docker. CI selects tiles by checksum before staging a production build |

## Agent boundary

The [MCP service](../services/mcp/README.md) exposes seven read-only tools for search,
ranking, snow, walking routes, departures, stop lines and line stops. They use the same
API as the browser. The separate optional Ask Maps flow has a smaller tool set.
The public demo requires no model judge.

The [evaluation runner](../services/mcp/evals/run_eval.py) records full synthetic
trajectories locally. The [runtime instrumentation](../services/mcp/src/hakuba_mcp/tracing.py)
records only tool names, declared argument names, duration, status and sanitized errors
when enabled. Production has no configured tracking server. The [offline evaluation](EXPERIMENT_SUMMARY.md)
does not measure production latency or user satisfaction.

## Follow-ups

Takeover remains **tidy**. [The catalogue](../data/resorts.json) still has one missing
day-ticket price and five unknown night-skiing flags. The price field definition
is in [ADR-0003](adr/0003-day-ticket-price.md). Unknown values cannot support
a complete comparison. [Maintenance notes](../tasks/todo.md) list the remaining gaps.

[Data provenance](../DATA-LICENSES.md) records the replacement of the final 15
Google My Maps coordinates. Four stops lack coordinates. The original architecture
audit and its 12 follow-ups remain in [the pre-closeout revision](https://github.com/r03922123/jp_ski_map/blob/34796a8/docs/ARCHITECTURE.md#follow-ups).
Crowd estimates were retired under [ADR-0011](adr/0011-remove-crowd-estimate.md).

## Operations

[Production acceptance and recovery](HANDOFF.md) covers validation and deployment.
[Module specifications](specs/SPEC.md) preserve version-specific contracts.
