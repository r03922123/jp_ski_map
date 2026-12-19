# Maintenance Mode · 2026-12-19

Active development is closed. The current takeover phase remains **tidy** because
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
- **Transit.** The source page format changed. Automated hash comparison is pending
  manual source mapping. Preserve the reviewed manifest. See [#66](https://github.com/r03922123/jp_ski_map/issues/66).
  Four stops in the master catalogue lack coordinates. Estimates have no observed
  arrival-error study. GTFS has a loop warning at two locations.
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
- [ ] Inspect the winter palette, resort markers, layer controls and search.
- [ ] Check elapsed journey times, boarding, return and missed-service choices.
- [ ] Open a public meeting in a fresh browser without the sender's origin.
- [ ] Verify village categories, directions and shop sources.
- [ ] Review, smoke-test and publish.
