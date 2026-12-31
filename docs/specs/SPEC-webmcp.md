# Spec: WebMCP browser agent tools

> Status: current.
> Browser-native companion to [SPEC-agent-tools.md](SPEC-agent-tools.md) and [SPEC-ask-maps.md](SPEC-ask-maps.md), living inside `apps/web/`.

## Objective

Give visitors using Chrome with a browser AI agent (Gemini in Chrome, ChatGPT Chrome extension / desktop Site tools, or any WebMCP-compatible client) a Google-Maps-Ask experience directly inside the live map tab — **at \$0 backend LLM cost**, using the user's own AI assistant.

Unlike the remote `/mcp` server (`services/mcp/`), which answers headless chat clients from anywhere, WebMCP runs inside the user's open browser tab so the agent can:
1. Read browser-local context (`My hotel`, saved places, current map view, active filters) without sending personal saved places to any server.
2. Call Hakuba Ski Map's same-origin `/api/*` endpoints with the same strict snow provenance, Hakuba scope, and timetable rules as `services/mcp/`.
3. Actuate the live MapLibre map & 3D terrain table (`control_map`, `reset_map_view`) visibly in front of the user, with every change reversible via one-click **Undo**.
4. Surface an interpretable **Agent Activity HUD** (`apps/web/src/components/AgentActivityHud.tsx`) showing tool steps, latency, data provenance badges, exact map diffs, and shareable deep-links.

## Architecture

| File | Responsibility |
|---|---|
| `apps/web/src/lib/webmcp/protocol.ts` | Feature-detected W3C WebMCP adapter (`document.modelContext` Chrome 150–160+, fallback `navigator.modelContext`), `AbortController` registration lifecycle, `waitForToolsUntil`, `toolactivated`/`toolcancel` listeners, and coded error responses. |
| `apps/web/src/lib/webmcp/scope.ts` | Hakuba Valley + Omachi bounding box (`36.48–36.90`, `137.75–137.95`) and JST time normalization, matching `services/mcp/src/hakuba_mcp/scope.py`. |
| `apps/web/src/lib/webmcp/trace.ts` | In-memory reactive store (`useSyncExternalStore`) for tool call traces, provenance badges, map diffs, and the Undo stack. Never persisted to storage or sent to any backend. |
| `apps/web/src/lib/webmcp/tools.ts` | The 8 WebMCP tools with strict `inputSchema`, `outputSchema`, `ToolAnnotations`, `AbortSignal` forwarding, and strict snow/bus provenance. |
| `apps/web/src/lib/webmcp/map-bridge.ts` | Bridges `control_map` and `reset_map_view` into `apps/web/src/components/MapShell.tsx`, computes structured `MapStateDiff[]`, and captures Undo snapshots. |
| `apps/web/src/lib/webmcp/use-webmcp.ts` | React hook registering all 8 tools once per `MapShell` mount via a ref bridge (no registry thrash on re-renders). |
| `apps/web/src/components/AgentActivityHud.tsx` | Zero-footprint when idle; floating status pill + expandable Trace Drawer + one-click Undo whenever a browser agent calls a tool. |
| `apps/web/src/components/WebMcpConnectSection.tsx` | Browser Agent status detector, Gemini/ChatGPT/Claude setup guide, 8-tool schema inspector, and live client-side tool tester on `apps/web/src/app/connect/page.tsx`. |
| `apps/web/src/components/WebMcpTour.tsx` | Interactive 4-step guided web tour (Gemini in Chrome / ChatGPT extension switcher, live WebMCP & `My hotel` check, copyable prompts, and Agent Activity HUD preview). |

## Tools

Every tool declares explicit `inputSchema`, `outputSchema`, and W3C `ToolAnnotations` (`readOnlyHint`, `consequentialHint: false`, `untrustedContentHint`).

| Tool | Read-only | Purpose |
|---|---|---|
| `get_map_context` | Yes | Local `My hotel`, saved places, active origin/destination/mode/filters/3D table view, and current JST time. |
| `search_place` | Yes | Search Hakuba hotels, stops, resorts, Google Maps URLs, or nationwide Japan resorts (`includeJapan: true`) via `/api/places/suggest`. |
| `get_snow_conditions` | Yes | Reported snow vs Open-Meteo model estimates (`/api/snow/resorts`, `/api/weather`, or `/api/japan/resorts/{id}/forecast`), never presenting model estimates as resort reports and never treating `null` as `0`. |
| `rank_resorts` | Yes | Rank the 10 Hakuba resorts via `/api/rank`, auto-defaulting origin to the active map origin or `My hotel`. |
| `get_next_buses` | Yes | Shuttle options to resorts (`/api/bus/options`), door-to-door/transfers (`/api/bus/to-place`, `/api/bus/journeys`), or stop lines (`/api/bus/stops/{id}/lines`) with `published`/`expected` provenance and untimed `departsFrom`. |
| `get_walking_route` | Yes | Valhalla walking route and ETA (`/api/route`) to a resort ID or coordinate. |
| `control_map` | UI only (Undoable) | Atomically updates the live map (start / `useMyHotel`, `bus`/`walk` mode, Hakuba or Japan resort, pin, filters, 3D `table`/`field` view, `area`, 3D `projection` layer, bus lines, webcams, departure time) and records an Undo snapshot + shareable URL. |
| `reset_map_view` | UI only (Undoable) | Resets the map to the whole Hakuba Valley overview (optionally keeping origin), with one-click Undo. |

## Chrome Origin Trial & Rollout

- **Local / early testers:** Enable `chrome://flags/#enable-webmcp-testing` in Chrome 149+.
- **All Chrome users without flags:** Set `NEXT_PUBLIC_WEBMCP_ORIGIN_TRIAL_TOKEN` in Vercel environment variables; `apps/web/src/app/layout.tsx` emits `<meta http-equiv="origin-trial" content="..." />` automatically.
- **Non-WebMCP browsers (Safari, Firefox, older Chrome):** Feature detection is a clean no-op with zero runtime cost or visual clutter.

## Acceptance Criteria

- [ ] Unit tests (`apps/web/tests/webmcp.test.ts`, `apps/web/tests/AgentActivityHud.test.tsx`) verify Chrome `document.modelContext` + legacy `navigator.modelContext` registration, `AbortSignal` cleanup & fetch cancellation, snow provenance separation, scope/error recovery, map actuation + Undo, and EN/JA i18n parity.
- [ ] Playwright E2E test (`apps/web/e2e/webmcp.spec.ts`) injects a realistic browser-agent `document.modelContext` harness on desktop and phone viewports, executes a multi-step ski-day plan (`get_map_context` → `search_place` → `get_snow_conditions` → `get_next_buses` → `control_map`), asserts live map & URL updates, inspects provenance & map diffs in the Trace Drawer, verifies one-click Undo, and verifies the `/connect` WebMCP Studio.
- [ ] `make docs`, `make check-web`, `make test-web`, and `pnpm --dir apps/web build` pass with zero errors.
