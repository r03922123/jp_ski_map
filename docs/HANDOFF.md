# Maintenance handoff

**Maintenance Mode · 2026-12-19.** Active development is closed. Preserve the supported
demo, investigate regressions and refresh seasonal data when verified sources change.
[Architecture](ARCHITECTURE.md) explains the runtime. [Experiment summary](EXPERIMENT_SUMMARY.md)
records the evidence. [Open limitations](../tasks/todo.md) are deferred, not a sprint plan.

## Winter map milestone · 2026-12-19

Production build `39e62c9` adds walking and waiting time to shuttle comparisons,
village errands, rental comparisons, meeting links and a bundled bear avatar.
The public MCP serves seven read-only tools. Directory reviews are tracked
[separately](../tasks/todo.md#directory-publication--tidy).

The live site passed all five production smoke checks and all eight winter and
connector browser checks. The anonymous MCP smoke test found Hotel Hakuba.
For a repeatable example, compare Hotel Hakuba to Hakuba47 at 08:00 JST on
20 January 2027. The [screenshot](screenshots/winter-journey.png) shows three options.

## Earlier production acceptance

The reference deployment is [34796a8](https://github.com/r03922123/jp_ski_map/commit/34796a8).
[All 12 jobs](https://github.com/r03922123/jp_ski_map/actions/runs/50412865512) passed,
including staging, smoke checks and promotion. The closeout also corrects the offline source watch. The deployed planning logic is unchanged.

| Verified | Evidence and scope |
|---|---|
| Search | [#227](https://github.com/r03922123/jp_ski_map/pull/227) recorded the frozen comparisons. [#231](https://github.com/r03922123/jp_ski_map/pull/231) added the [cascade](../services/api/src/hakuba_api/places/cascade.py). The deployed search found Hotel Hakuba and set it as the origin. A successful result alone cannot identify the backend used. |
| Agent evaluation | [#225](https://github.com/r03922123/jp_ski_map/pull/225) graded saved answers. [#234](https://github.com/r03922123/jp_ski_map/pull/234) switched the report and CI to [MLflow scorers](../services/mcp/evals/mlflow_scorers.py), replaced Langfuse and updated the README. CI passed 435 MCP tests and 3/3 offline examples. The negative test rejects an invented time even when the agent put it in a tool argument. |
| Transit | [#228](https://github.com/r03922123/jp_ski_map/pull/228) exported GTFS. [#229](https://github.com/r03922123/jp_ski_map/pull/229) and [#232](https://github.com/r03922123/jp_ski_map/pull/232) added and shipped estimates. [#233](https://github.com/r03922123/jp_ski_map/pull/233) added shapes and stop cards. The CI validator found zero blocking errors. Locally, `python -m hakuba_api.data.validate` returned `data OK` and `pytest -q tests/bus/test_gtfs.py` passed 11 tests including Pandera and feed regeneration. |
| Browser | From `apps/web`, `PROD_URL=<demo-origin> pnpm exec playwright test -c e2e-prod/playwright.config.ts` passed 5/5 on Chromium. Coverage includes headers, search, a departure and journey, a ranked walk and a direct link. At 390 × 844 the map returned 82 line features, 92 stops and 13 colours. Tapping JR Hakuba Station showed times, service dates and the operator in a [bottom sheet](screenshots/production-stop.png). |
| MCP | All seven tools returned data. `search_place` found Hotel Hakuba. `route` returned 1.7 km and 19.8 minutes to Happo-One. `rank_resorts` ranked Happo-One first by vertical drop. `snow_conditions` returned 10 resorts. For 2027-01-12 at 08:00 JST, `next_buses` returned published service with estimates marked, `stop_lines` returned Hotel Hakuba lines and `line_stops` returned E2 directions. These are sample responses. |
| Other checks | CI passed 687 API tests (19 deselected), 30 search tests, 19 timetable tests (one skipped), seven pipeline tests and the web and worker jobs. [#230](https://github.com/r03922123/jp_ski_map/pull/230) addressed the dependency alerts. The open Dependabot alert query returned an empty list at acceptance. Main was protected. |

The [stop sheet](https://www.hakubavalley.com/cms/wp-content/uploads/2026/12/shuttlebus-21.pdf) confirms both routes. The [operator PDF](https://www.hakubavalley.com/cms/wp-content/uploads/2026/12/26-27-New-Timetable_v2.pdf)
lists Hotel Hakuba on the outward paths to Hakuba47 (F3) and Goryu (G1).
The interactive map previously omitted the direct Hakuba47 option. The PDF supports the
stop order. It does not verify the intermediate minutes or actual operation.

**Unverified.** No physical iPhone walk, live timing comparison, load test, penetration
test or human calibration of judge scores. No release blocker surfaced in the checks above.

## Source monitoring

The [December 18 watch](https://github.com/r03922123/jp_ski_map/actions/runs/50222065285)
reported success despite an upstream exception. The page now lists individual stop PDFs
without a season link. The patched CLI exits 2 against the live page and leaves the manifest untouched.
The separate scheduled watch will fail until manual source mapping is complete. Local API tests passed 689 cases (19 deselected), including
the two new cases. Six simulated workflow status checks passed. No new issue was filed.
Until the layout is verified, compare sources manually. The existing
[issue #66](https://github.com/r03922123/jp_ski_map/issues/66) can suppress another alert.
Read the change report even when the watch successfully creates an issue.
The [daily probe](../.github/workflows/prod-probe.yml) checks availability separately.

## Maintenance procedure

1. Read [AGENTS.md](../AGENTS.md) and the last green run. Check the affected module's
   spec, reproduce the fault, and add a failing regression test before a fix.
2. After a timetable change, verify the source and review status, rebuild estimates,
   shapes and GTFS in [the documented order](specs/SPEC-bus-schedules.md). Run the
   data and feed checks above. Never publish source posters. For place changes,
   refresh both indexes using [the search spec](specs/SPEC-place-search.md).
3. Review the diff independently. Require passing CI and owner authorization for
   merge and production. The [deploy workflow](../.github/workflows/ci.yml) tests
   the staged build before promotion. If a regression escapes, use a reviewed revert
   and repeat the public smoke checks. Keep the last working tiles available.
4. Check provider usage when maintaining the deployment. Vercel, Workers AI, Cloud Run,
   image storage and transfer have quotas. No fixed monthly bill has been demonstrated.
   No hosted MLflow was provisioned. Keep production tracing disabled and use local
   SQLite for evaluation. Remote tracking needs separate cost and access approval.
   Never upload real user trajectories or publish secrets. Do not rescore spent test sets.
