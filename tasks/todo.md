# Maintenance Mode · 2026-12-19

Active development is closed, except the [Hakuba table](../docs/specs/SPEC-hakuba-table.md). The current takeover phase remains **tidy** because
the [catalogue follow-up](../docs/ARCHITECTURE.md#follow-ups) is incomplete.
Use the [handoff](../docs/HANDOFF.md) for release checks and recovery. The
[pre-closeout backlog](https://github.com/r03922123/jp_ski_map/blob/34796a8/tasks/todo.md)
preserves older tasks, UX evidence and partial experiments.

## Completed

- [x] Deploy multilingual place search and record the frozen comparisons.
- [x] Consolidate agent evaluation and offline regression checks in MLflow.
- [x] Ship reviewed shuttle schedules, labelled estimates, GTFS and the stop layer.
- [x] Verify the public demo, seven MCP tools and dependency alerts.
- [x] Record [experimental limitations](../docs/EXPERIMENT_SUMMARY.md) and release evidence.

## Deferred limitations

- **Catalogue.** Cortina lacks a comparable day-ticket price. Night skiing remains
  unknown for Hakuba47, Happo-One, Iwatake, Norikura and Cortina. Check dated
  operator sources before changing any missing value.
- **Transit.** The scheduled timetable watch was removed on 2026-12-20; check the operator
  page by hand before each season. Preserve the reviewed manifest.
  Four stops in the master catalogue lack coordinates. Estimates have no observed
  arrival-error study. GTFS has a loop warning at two locations.
- **Agent eval.** Since 2026-12-28 `route` takes a resort's nearest entrance, so walk labels made
  with the main one are old. In `trip_questions_heldout.json`: `t5-walk-sunvalley-goryu` (12.4, now
  0.4 min), `t5-walk-courtyard-happo` (25.6, now 24.2; also in the blind set), `t5-walk-misorano-happo`
  (23.1, now 21.5). Relabel them before the next held-out run; `check_heldout.py --live` finds them.
- **Reliability.** No physical iPhone walk, keyboard, installed-app or landscape
  acceptance. The earlier intermittent cleared-origin issue and remaining [UX findings](../docs/ux/2026-11-23-ux-panel.md)
  have no new resolution evidence.
- **Rebuilds.** Upstream lodging snapshots and road extracts can change. Preserve
  the deployed tiles. Alias matching, reading provenance and dependency attribution
  caveats remain in the archived debt list.
- **Evidence.** No human judge calibration, production trace collector, measured
  monthly cost or capacity claim. Old research drafts are outside the supported build.

These are limitations and maintenance triggers. No additional development is scheduled.

## Winter map release
- [x] Inspect the winter palette, resort markers, layer controls and search.
- [x] Check elapsed journey times, boarding, return and missed-service choices.
- [x] Open a public meeting in a fresh browser without the sender's origin.
- [x] Verify village categories, directions and shop sources.
- [x] Review, smoke-test and publish.

Production build `c6b7b1e` went live via the direct Vercel production script and
is now in main. All five deployed smoke checks and six winter journeys
passed. Locally, 723 unit tests and 28 selected browser checks passed across
runs, including separate reruns for resort details and the sheet handle.
The venue pilot uses five approximate pins. A physical phone walk and the
proposed first-time user study remain unverified.

## Public MCP · tidy

- [x] Test anonymous access, private compatibility and abuse controls.
- [x] Publish connector instructions and verify a live client and the map.

Production build `53d15e5` includes the winter map and anonymous MCP. All seven
tools answered a credential-free SDK client. Five deployed smoke tests and the
phone connector test passed. The MCP suite passed 439 tests. Both releases
are now in main.

## Directory publication · tidy

- [x] Check tool titles, annotations, privacy, help and listing assets.
- [x] Submit to Claude for directory review.
- [x] Verify Claude directory search while signed out and test both tools in a signed-in chat.

Production build `39e62c9` exposes both title fields for all seven tools. The
official MCP Inspector called all seven successfully. Claude detected anonymous
access and seven read-only tools. OpenAI required publisher verification before
upload. Track actual approval separately in the publisher portals.

Searching for Hakuba while signed out returned the [public listing](https://claude.ai/directory/hakuba-ski-map)
first with **Sign in to add**. The existing account used the place and shuttle
tools successfully. First-time installation on another account remains untested.
The map tour passed the 360 px playback check and all nine connector and winter tests.
OpenAI blocks even a draft upload on individual developer verification.
The owner paused this submission at the payment prompt. Leave billing unchanged.

## Static avatar · tidy

- [x] Replace custom portraits with a bundled bear and retire Gemini generation.
- [x] Confirm the old POST returns 404 and the map displays the local image.

The web suite passed 717 tests. The API run passed 668 with the GTFS module
excluded because its local pandas and pandera dependencies were missing.
The MCP suite passed 439 tests. Production passed five smoke tests and eight
connector and winter map checks.

## Winter map milestone · tidy

- [x] Recheck the live map, connector and anonymous tool access.
- [x] Preserve seconds when calculating the departure after a village errand.
  Rounding down can make a shuttle look reachable up to 59 seconds too early.
