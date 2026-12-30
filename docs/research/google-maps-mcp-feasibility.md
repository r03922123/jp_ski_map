# Google Maps MCP Feasibility Study

> Checked on 2026-12-30 against production `9e412a7`, [SPEC.md](../specs/SPEC.md),
> [SPEC-agent-tools.md](../specs/SPEC-agent-tools.md), [ADR-0010](../adr/0010-drop-restaurants-and-konbini.md),
> and Google Maps Platform's published documentation for **Maps Experience agent tools**
> (formerly **Maps Grounding Lite**).

## Decision summary

**Do not migrate Hakuba MCP to Google's MCP server, and do not add server-side Google Maps Platform calls to `jp_ski_map` right now.**

1. **Keep Hakuba MCP (`services/mcp/`)** as the specialist server for Hakuba Valley ski operations: resort snow reports, lift status, resort ranking, reviewed shuttle timetables (`next_buses`, `stop_lines`, `line_stops`), and Valhalla walking routes to resort entrances. Google's MCP server has none of these datasets.
2. **Keep outbound Google Maps URLs** (shipped in PR #386 on resort and hotel cards) as the default for nearby restaurants and turn-by-turn directions: zero API calls, zero keys, zero billing exposure, and no licensing conflict with our OpenStreetMap/MapLibre base map.
3. **Evaluate Google's Maps Experience agent tools MCP only as an optional, user-authenticated peer MCP server** in external AI clients (such as Claude Desktop) for restaurants, general POI discovery, and non-Hakuba transit — never to plot points on our MapLibre map, and never funded anonymously from an unauthenticated public endpoint.

---

## Current state in this repository

Verified at commit `9e412a7`:

| Component | Current state |
| --- | --- |
| Outbound Google Maps links (PR #386) | Deployed on resort and hotel cards (`Nearby restaurants`, `Directions`) in EN and JA; uses plain `https://www.google.com/maps/...` URLs with no API calls or keys. |
| Hakuba MCP (`services/mcp/src/hakuba_mcp/server.py`) | Deployed anonymously at `/mcp` with seven read-only tools: `search_place`, `rank_resorts`, `next_buses`, `stop_lines`, `line_stops`, `route`, `snow_conditions` (plus `plan_ski_day` prompt). `search_place` already accepts pasted Google Maps URLs. |
| Google Maps Platform API / MCP integration | None in the repository. All prior Google Places JS/UI Kit calls were removed in [ADR-0010](../adr/0010-drop-restaurants-and-konbini.md). |
| Unverified gaps from PR #386 | End-to-end destination accuracy after tapping outbound links and native iPhone Google Maps app handoff remain unverified on physical hardware. |

---

## Google Maps MCP capabilities (Maps Experience agent tools)

Google's managed MCP server is **Maps Experience agent tools** (renamed from **Maps Grounding Lite** on 2026-10-28), served over Streamable HTTP at `https://mapstools.googleapis.com/mcp` (with matching REST endpoints).

| MCP tool | Capabilities | Relevant to `jp_ski_map`? |
| --- | --- | --- |
| `search_places` | Natural-language place discovery returning AI summaries, Place IDs, coordinates, Google Maps links, and an optional 10-minute `contentToken` for Places UI Kit. | Useful for restaurants, gear shops, and general POIs outside our lodging/resort catalogue. |
| `search_along_route` | Places along a route with detour distance and duration (always Pro SKU). | Low value for car-free Hakuba Valley skiers; potentially useful for broader Japan travel. |
| `compute_routes` | Distance, duration, optional polylines, alternatives, `BICYCLE` / `TRANSIT`, and traffic-aware routing (Pro). | Useful for inter-city transit (e.g., Tokyo/Nagano to Hakuba or Niseko), but lacks Hakuba Valley's seasonal shuttle timetables. |
| `lookup_weather` | Current weather, hourly/daily forecasts, air quality (Pro adds pollen & historical AQ). | Redundant with our elevation-specific Open-Meteo + Weathernews + resort snow pipeline; does not provide ski-resort snowfall reports or base/summit downscaling. |
| `resolve_names`, `resolve_maps_urls` | Batch resolve names, addresses, and Google Maps URLs to Place IDs and `saveToMapsUrl`. | Potentially useful for normalizing pasted Google Maps links, though `search_place` already extracts coordinates/queries without billing. |

---

## Cost, quotas and billing model

Source: [Maps Experience agent tools](https://developers.google.com/maps/ai/maps-experience-agent-tools) and [Resolution API](https://developers.google.com/maps/ai/maps-experience-agent-tools/resolution-api) (checked December 2026). Note that Google's former \$200/month credit ended on March 1, 2025 and was replaced by per-SKU monthly free caps.

| SKU | Included free / month | Pay-as-you-go rate after cap | Triggering calls |
| --- | ---: | ---: | --- |
| Maps Grounding Essentials | 10,000 requests | \$7.00 / 1,000 requests | Standard `search_places`, `compute_routes`, `lookup_weather` |
| Maps Grounding Pro | 5,000 requests | \$14.00 / 1,000 requests | All `search_along_route` requests, extended place details, >5 places, live traffic routing, 11–25 waypoints, pollen/historical AQ |
| Resolution API (`resolve_names`, `resolve_maps_urls`) | Unlimited within quotas | \$0 (Places API Text Search Essentials IDs Only SKU) | Batch name/URL resolution (still requires a billing-enabled GCP project for production) |

**Authentication and cost-risk notes:**

- Prototyping is possible at \$0 with a **Maps Demo Key** (daily limits, no GCP billing account).
- Production requires a **Google Cloud project with billing enabled** plus an API key or OAuth 2.0 credentials.
- Under [SPEC.md](../specs/SPEC.md#boundaries), adding any paid API, API key, or new account requires explicit owner approval with expected costs.
- Because `jp_ski_map`'s `/mcp` endpoint is publicly accessible without login ([SPEC-agent-tools.md](../specs/SPEC-agent-tools.md)), proxying Google Maps MCP through our server would expose the owner's billing account to abuse unless gated behind strict per-user auth and hard server-side caps.

---

## Licensing, attribution and MapLibre compatibility

These terms directly constrain how `jp_ski_map` could use Google Maps MCP output:

1. **No display on a non-Google map (blocking for map pins/routes).** Under the [Google Maps Platform Service Specific Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) (Section 15.2 for Places API, and matching clauses for Routes/Directions), Google Maps Platform content **must not be used in conjunction with a non-Google map**. Because `jp_ski_map` renders on MapLibre GL JS over OpenFreeMap/Protomaps (OpenStreetMap), we cannot plot coordinates or route polylines returned by `search_places` or `compute_routes` onto our flat map, 3D table, or parchment map. This is the same constraint that led to [ADR-0010](../adr/0010-drop-restaurants-and-konbini.md).
2. **Strict text and link attribution.** Per the [Maps Experience agent tools attribution guidelines](https://developers.google.com/maps/ai/maps-experience-agent-tools/attribution), every grounded answer must immediately show the returned `attribution` sources and Google Maps URLs (reachable within one interaction), must never alter, wrap, or localize `"Google Maps"` (HTML must set `translate="no"`), and must never synthesize guessed URLs.
3. **Caching restrictions.** Google Maps Platform Terms prohibit caching Google Maps content except where expressly permitted (for example, up to 30 days for lat/lng under specific APIs). We cannot build or refresh a versioned `data/*.json` restaurant/POI snapshot from Google Maps MCP responses.

---

## Architectural recommendation

### Keep separate responsibilities

| Domain | Recommended owner | Why |
| --- | --- | --- |
| Snow reports, lift status, resort ranking, Hakuba shuttle timetables, Valhalla walking routes to resort entrances | **Hakuba MCP (`services/mcp/`)** | Specialist, audited domain data with strict provenance; unavailable in Google Maps. |
| Nearby restaurants & directions from the web UI | **Outbound Google Maps URLs (PR #386)** | \$0 cost, no API keys, native Google Maps app handoff on iPhone, compliant with MapLibre/OSM. |
| Conversational restaurant discovery, opening hours, inter-city transit | **User-connected Google Maps MCP (optional peer)** | Users who want both in an AI client (e.g., Claude) can enable `https://mapstools.googleapis.com/mcp` alongside Hakuba MCP with their own credentials, keeping billing and Google attribution off `jp_ski_map`. |

### Prerequisites if server-side integration is ever reconsidered

Only revisit server-side integration (for example, inside `/ask` text-only answers, never rendered on MapLibre) if all of the following are approved by the owner:

1. Explicit owner sign-off on a GCP billing account, monthly budget alert, and hard server-side request cap well within the 10,000 Essentials free tier.
2. Strict output isolation: Google Maps MCP responses stay in cited text/link cards only (using `translate="no"` and verbatim returned URLs), never plotted as pins or polylines on MapLibre.
3. Separate abuse controls / authentication so anonymous traffic cannot exhaust the owner's monthly quota.
4. No replacement of Hakuba MCP's seven specialist tools or `data/` catalogues.
