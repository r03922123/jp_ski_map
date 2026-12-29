# Offline ML evaluation

Run `make pipelines` for the four offline checks in prepared environments.
The datasets are small and the scores measure regressions, with limited evidence about new users.
Full E5 training, live subscription agent experiments and Apple Silicon VLM inference are automated but NOT executed.

## What runs

Use the existing locked environments in services/api, pipeline, ml/search, services/mcp and ml/timetable_vlm.
For setup, run `uv sync --locked` in each project, adding `--group eval` for MCP.
The Make targets use each project's virtual environment directly. The default needs no model downloads,
operator PDF, credentials or running server. The agent grader records traces in local SQLite.

| Trigger | Work | Pass condition |
|---|---|---|
| Every PR | Existing schema checks, unit and regression tests, mocked tools and API, deterministic data and timetable fixture replay | Data valid, tests pass, identical replay bytes |
| Search paths on a PR | `make search-gate` | At least 92/160 present hits in the first five and 40/40 correct absences |
| Agent/MCP paths on a PR | `make agent-gate` | All 48 routing cases right, at least 27/100 dev routes right, zero wrong routes, three saved traces graded against the existing 90% baseline with a two-point allowance |
| Nightly or manual | E5 experiment and configured Apple Silicon runner | Report experimental results only. Duration **UNMEASURED** |
| Explicit manual live flag | Live API tests. Subscription trials also require the trials flag | Report separately. Duration **UNMEASURED** |

The nightly workflow runs E5 on Linux. Set the repository variable `NIGHTLY_MLX=true` only when
a trusted `hakuba-ml` Apple Silicon runner has the PDF outside its checkout. The manual live job
requires a trusted `hakuba-ml` runner with Valhalla on port 8002, an absolute `VALHALLA_TILE_ARCHIVE`
outside the checkout and the upstream services. The trials option also needs the local API on port 8010
and a subscription login. These runner prerequisites have not been verified.

The gates use the current main baseline. A missing case cannot compensate for a wrong answer.
Nothing promotes models, writes production thresholds or enables routing. `HAKUBA_ASK_ROUTING` stays off.
The [registry](../ml/registry/blind_sets.json) identifies sealed files. Tests and training block reads before
Python opens them. Overlap with those files is unknown. Earlier tests and exclusion logic did read sealed
material, so the registry state alone cannot establish that a result is independent.

## Search

The existing generator produced 3,689 train and 860 dev pairs before rebalancing and negative selection.
Splitting by place ID keeps variants of a place together. Drop exact matches and near-copies of accessible
evaluation queries using a character-trigram Jaccard similarity of at least 0.5. Hard negatives are similar
nearby places of the same kind, excluding aliases of the right answer.

The opened v5 set contains 200 queries. The offline lexical matcher found 92/160 present places
(57.5%, standard error 3.9 percentage points) and abstained on 40/40 absent places. A perfect absence
score on 40 examples still has a 95% Wilson lower bound of about 91%. This check cannot measure the
deployed network cascade.

`make train-search` trains a scratch E5 model, calibrates its cosine cutoff on synthetic dev for 90%
top-one precision, then compares lexical, semantic and hybrid results on v5. The cutoff stays in the
experiment directory. For a paired change, subtract the two hit indicators for each query and report
the mean difference and its sample standard deviation divided by the square root of the query count.
Use the [existing dev ablations](experiments/2026-12-18-search-preprocessing-dev-v5.md) to explain why
the margin between the top two results matters. Those settings were selected on dev.

## Agentic AI

Tests exercise MCP tools and API integration with mocked responses. The path gate classifies 48 routing
cases and 100 dev questions. Main routed 27 dev questions correctly and deferred 73 to the agent.
MLflow replay passed 3/3 saved trajectories (95% Wilson interval 44–100%). Its deterministic checks
catch broken tool rules and unsupported claims. Passing them does not establish answer correctness.

The original 35 tasks are for consistency only. **33 overlap development data.** With a prepared local
API and signed-in Claude CLI, `LIVE=1 make agent-trials` runs each three times serially through MCP and
grades the saved trajectories. Compare the average single-run pass rate, the fraction passing all three
(pass^3), and the fraction passing at least once (pass@3). The unit of comparison is a question, so
105 attempts are still only 35 tasks. For tool ablations the existing runner supports removing location
context or snow tools. Keep these separate from ordinary trials.

## Timetables and data

The [manifest](../ml/timetable_vlm/printed_manifest.json) covers 37 tables from one season, split by
line into 24 train, 3 validation and 10 test routes. Stops repeat across lines. With the MLX extra and
an absolute local `TIMETABLE_PDF` path, `make infer-timetable` crops the PDF and runs two readers
sequentially. `make replay-timetable` requires their cache and fails on a miss. A disagreement,
non-monotonic trip or validation failure quarantines the draft. No draft is marked reviewed.

Compare accepted output against each matching reviewed period. Count matching normalized stop/time
pairs with multiplicity. Precision divides matches by predicted pairs, recall by reference pairs and
F1 is their harmonic mean. Quarantine means no predictions. Missing references produce no score.
These are content checks. Reversing a column can preserve every pair while breaking a journey, so
keep order checks too. The [label comparison](../ml/timetable_vlm/README.md) explains the difference
between printed and app labels. There is no fresh model score here.

Data validation checks the committed schemas. Pipeline tests rebuild twice from locked fixture bytes
and compare output bytes. A stale input or changed snapshot must fail. This measures reproducibility
within the fixtures, not the freshness of the operator's timetable.

## Talking points

- A system can improve its hit rate by guessing. The separate absence gate makes that trade-off visible.
- One failed trajectory out of three changes the score by 33 points. Treat this as a smoke test.
- Agreement between two readers can hide a shared mistake. Review the source before publishing a timetable.
