# Spec: agent-tools

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: the HTTP API (place-search, resort-ranking, bus-schedules, routing, snow-conditions). Consumed by: any MCP client (Claude Code, Claude Desktop). Code: [services/mcp/](../../services/mcp/README.md). Browser-native companion for Chrome agents (WebMCP): [SPEC-webmcp.md](SPEC-webmcp.md).

## Objective
Let an LLM agent plan a Hakuba ski day by calling the existing API as tools. An MCP server (`hakuba-mcp`, the official `mcp` Python SDK, `MCPServer`, formerly FastMCP) wraps read-only GETs, trims each response to what a planner needs, and ships an eval that measures whether the agent picks the right tools.

## Tools
All places pass between tools as `"lat,lng"` strings. Times are minutes, snow is cm. No tool has crowd data since 2026-11-26 ([ADR-0011](../adr/0011-remove-crowd-estimate.md)). Every tool is `readOnlyHint`.

| Tool | Wraps | Inputs | Output (trimmed) |
|---|---|---|---|
| `search_place` | `GET /api/places/suggest` (local index + optional semantic retrieval) | `query`, `limit=5`, `near?` (`lat,lng` to search from; default the village) | `name, nameJa, kind, coord, detail` |
| `rank_resorts` | `GET /api/rank` | `origin`, `sort` (walk_time, new_snow, snow_depth, lifts_open, runs, area, run_length, vertical, price), `night_skiing?`, `hakuba_valley_pass?`, `max_walk_min?`, `top=5` (1 to 10) | `rank` (null: not reported), `resortId, name, sortValue, walkMin, depthCm, newSnowCm, modelEstimate?` ("Snow values" below) |
| `next_buses` | `GET /api/bus/options` | `origin`, `at?` (ISO, JST), `origin_name?`, `per_resort=2` (1 to 3); direct buses only, journeys with a change are on the web | `status, nextServiceDate, basis, newerTimetablePending`, per resort `boardStop, walkMin, departs, departsFrom, arrives, rideMin, route, timed` (untimed: `departsFrom` may be an earlier stop; `arrives`, `rideMin` null) |
| `route` | `GET /api/route` (+ `/api/resorts` to resolve an id) | `origin`, `destination` (`lat,lng`, or a resort id for its nearest entrance, as in `rank_resorts`); walking only (2026-11-25) | `mode, durationMin, distanceKm, summary`, and for a resort id `originEntrance` / `destinationEntrance` |
| `snow_conditions` (was `crowd_and_snow` until 2026-11-26) | `GET /api/snow`, `/api/snow/resorts` | — | per resort `resortId, depthCm` (with `measuredAt`), `newSnowCm, modelEstimate?, forecast` (\"Snow values\" below), `temperatureC, elevationM, temperatureSource` |
| `stop_lines` (2026-12-18, MCP clients only) | `GET /api/bus/stops/{id}/lines` | `stop_id` (e.g. `stop-hotel-hakuba`), `at?` | `stop, basis`, `code` (`SERVICE_ENDED` once the day's last bus there has gone, else null), per line `routeId, route, toward, rule, nextTimes, lastTime, service, freeWithPass, adultJpy` |
| `line_stops` (2026-12-18, MCP clients only) | `GET /api/bus/lines/{route}` | `route_id` (e.g. `e2`), `at?` | `routeId, route, basis, service, freeWithPass, adultJpy`, per direction its stops with `rule, first, last` |

- Prompt `plan_ski_day(start, date)`: origin → snow → rank → bus or walk → answer with times, and say bus times are timetable estimates.
- Errors: see "Errors" below.
- Base URL: env `HAKUBA_API_URL`, default `http://127.0.0.1:8010` (the dev API; set the production URL to use the deployed API).

## Snow values
Each snow figure is `{value, source, asOf, fetchedAt, stale, provenance}` (`services/mcp/src/hakuba_mcp/provenance.py`).

| Field | `provenance` | Holds |
|---|---|---|
| `depthCm`, `newSnowCm` | `reported` | the resort's own figure, or Weathernews' observed depth |
| `modelEstimate.{summitDepthCm, baseDepthCm, newSnowPast24hCm}` | `model` | an estimate, only for a figure the resort did not report |
| `forecast.{newSnowNext24hCm, newSnowNext72hCm}` | `model` | what may fall |

- `value: null` is "not reported": never 0, and never filled from the model. A `reported` value whose source is not one
  of the reporters is dropped.
- `asOf` is when the source reported it, in Japan time; null when it prints no time (Weathernews). `fetchedAt` is when we
  read it. The API sends that only from snow format 2 ([SPEC-api-contract](SPEC-api-contract.md)), so until then it is null
  for the resorts' figures. The tools read format 2 as soon as it comes.
- `rank_resorts` sorted by snow refuses an answer (`UPSTREAM_UNAVAILABLE`) in which a place was earned by anything but
  the reported figure. A resort without a report has `rank: null` and comes last.
- The tools' text tells the model to give source and `asOf` with every figure, whatever its age. `stale` is true
  over 90 minutes after `asOf` (or `fetchedAt` where it is null), as on the web, and null without a time.
- Tests: `services/mcp/tests/test_snow_provenance.py`; `near` on the path production runs:
  `services/api/tests/places/test_near_live_cascade.py`. `services/mcp/evals/check_snow_provenance.py` compares the
  deployed figures with the official pages and wants 9 of 10 resorts reporting.

## Intent routing
`hakuba_mcp/routing.py` reads a question with fixed rules, no model, and names its tool path.

| Intent | Path |
|---|---|
| `next_bus`: the next or first bus to one resort | `search_place` → `next_buses` (without the search when the question gives a coordinate) |
| `snow`: one resort's snow now | `snow_conditions` |
| `stop_lines`: the lines that stop somewhere | `search_place` → `stop_lines` |
| `open`: everything else | the agent decides |

- **On doubt it says `open`.** A second wish, a comparison, a price, the last bus, a deadline, a trip back to a station, a
  date the tool can't answer or a place outside the valley all go to the agent. A wrong path costs a wrong answer; `open`
  costs a few tokens.
- **In Ask** the path is enforced only with `HAKUBA_ASK_ROUTING=1`: the model must call the path's tools in order and then
  answer. When a step fails the agent takes over. **It is off** until a live eval has run with it, because it changes what
  users get. `stop_lines` is not one of Ask's tools, so that intent stays with the agent there.
- **Trace:** every Ask session starts with a `route` trace: intent, path and whether it was enforced, never the question.
  Each trace has the session's random id and its position. `python evals/session.py --mlflow <session> --at 2:4` fetches
  only those calls, and it reads saved eval runs the same way.
- **Invariant `route`:** the recorded intent is the one the rule gives, and an enforced path was walked in order with nothing
  after it. A run without a router is `n/a`. Other MCP clients choose their own tools, so nothing routes them.
- **Its own eval:** `python evals/route_eval.py`, never merged into pass^3. On 2026-12-27, right / error / abstain was
  47 / 0 / 1 of 48 on the first run and 48 / 0 / 0 after one fix. On the 100 dev questions it fixed 27 paths, none wrong,
  and left 73 to the agent. The 48 cases and the rules have one author, so this is dev evidence, not a blind test.

## Errors
A tool that can't answer returns a successful JSON-RPC result with `isError: true` and the text
`<CODE>: <what happened> Next step: <what to do>`. A failure is never an empty result. The six codes are the API's
([SPEC-api-contract](SPEC-api-contract.md)); `services/mcp/src/hakuba_mcp/errors.py` holds their policy.

| Code | When | Retries by the server |
|---|---|---|
| `UPSTREAM_TIMEOUT` | no answer in time, or a 504 | 1 |
| `UPSTREAM_UNAVAILABLE` | unreachable, 5xx, 429, an answer of the wrong shape, or a snow sort whose snow source is down | 1, none when told how long to wait |
| `NOT_FOUND` | no such place, stop, line or way on foot; no resort passes the filters | 0 |
| `NO_DATA` | no bus from there on that date, a timetable not checked yet, or no snow report at all | 0 |
| `SERVICE_ENDED` | buses ran from there that day and the last has gone | 0 |
| `OUT_OF_SCOPE` | a place or coordinate outside the valley and Omachi | 0 |

- The API's own `code` wins, then its status. `retryAfterSeconds` (or `Retry-After`) goes into the text and the next step.
- Refused arguments (422, or the SDK's own check) have no code: none of the six means that. The text says to correct them.
- **Time.** A tool's calls and retries share 50 s (`TOOL_LIMIT_S`), inside the endpoint's 60 s.
- **Circuit breaker.** After 3 failed calls in a row in a session (`BREAKER_FAILURES`), the API is not called for 30 s and
  tools return `UPSTREAM_UNAVAILABLE` saying so. A session is one stdio process or one Ask question. The public endpoint
  is stateless, so there it is one client address on one instance.
- **`SERVICE_ENDED` or `NO_DATA`.** `next_buses` takes the API's `code`. Without one it asks again from 00:00 that day.
  `line_stops` asks about the middle of the season, because the API answers 404 for an unknown line and for one that
  doesn't run that day. `stop_lines` gives `SERVICE_ENDED` as a field: its lines are still an answer.
- **Scope.** Coordinates are checked before any call (`services/mcp/src/hakuba_mcp/scope.py`). A search that names a
  place outside is refused unless a result carries that name.
- An `at` without an offset is Japan time.
- Every tool only reads, and its `_meta` says `hakuba/risk: low`. A tool that writes needs a change to this contract first.
- `services/mcp/tests/test_error_contract.py` injects each fault into each tool, and fails when an `except` in the MCP or
  API code ends in an empty result that is not on its list.

## Eval
`services/mcp/evals/trip_questions.json`: 41 trip questions in English, Chinese and Japanese (12 until v4, below; 53 until the crowd estimate went on 2026-11-26, when the 12 questions whose answer was a crowd level were dropped and one became `nodata-happo-crowd`, [ADR-0011](../adr/0011-remove-crowd-estimate.md)). Each lists `required` tools, `optional` tools that are fine to call, and `check`, the expected answer written from the production tool output; an `any_of` group counts as one required tool met by any member, for facts two tools both give (snow comes from `snow_conditions` or from `rank_resorts`). `run_eval.py` runs each through headless Claude Code (`claude -p … --mcp-config … --strict-mcp-config --tools "" --allowedTools "mcp__hakuba__*" --output-format stream-json`), reads the `tool_use` events, and prints:
- pass = L2 passes (the run finished, leaked no secret and broke none of the six invariants `snow`, `near`, `bus_times`, `gap`, `tools`, `route`) and, with `--judge`, the L3 judge passes (the outcome: the answer agrees with `check` and is usable). [ADR-0013](../adr/0013-agent-eval-invariants.md) defines the invariants. CI runs L2 on `evals/fixtures/ci_trajectories.jsonl`, on the 9 runs of `historical_failed_runs.jsonl` (rebuilt from the 2026-12-09 report, not the saved originals), and on one synthetic violation per rule (`tests/test_invariants.py`);
- three buckets in every report: accurate / error / abstention, with a penalised score (right 1, abstention 0, error −1). `trials.py` refuses to print pass^k without them;
- controls: `--ablate near` or `--ablate snow` takes that ability away and passes only answers that say what they can't tell; `evals/tool_selection.json` (16 questions: explicit, implicit, contextual, negative) checks which tools are called and is reported on its own, never as pass^k;
- case files are locked (`evals/caselock.py`): a run flips `passes` and changes nothing else;
- recall = required tools called / required tools (by tool name); precision = needed calls / every call (2026-12-16; until then distinct tool names, so a repeated call cost nothing). A call is needed when its tool is required, optional or in an `any_of` group and it does not repeat an earlier successful call with the same arguments; a retry after a failed call is not a repeat, and other arguments are another question. Both are reported and fail nothing (ADR-0013).
- the pass rate with its standard error (sample sd / √n, as in the search eval) and a 95% Wilson interval, which is the one to read with 12 questions: at 12 of 12 the standard error is 0, but the interval is 0.76–1.00; the cost per question in USD as the CLI reports it (`total_cost_usd`: what the API would have charged; the subscription is not billed per run), averaged over the runs that reported one, because a timed-out or crashed run reports none; and the median seconds per question.
- The CLI automatically logs the run to a local MLflow store (`services/mcp/mlflow.db`, gitignored; `MLFLOW_TRACKING_URI` overrides it, with explicit `--mlflow` required outside SQLite), experiment `mcp-agent-eval`: params (model, API, question ids, git sha), the summary numbers as metrics, the report, a per-question table, and one trace per question. A trace is the question as the root span with one child `TOOL` span per call (input, result, error status, timed by the CLI's event timestamps), plus a `passed` assessment with the missing tools as its rationale. So a change to a tool is measured as two runs side by side, and a failure is read in its trace, not guessed from the score. MLflow is in the `eval` dependency group (`uv sync --group eval`), which CI installs and Vercel omits; its logging lives in `evals/mlflow_scorers.py` under `# pyright: basic`, because without MLflow installed every MLflow type is unknown.
- The CLI grades the logged traces with MLflow GenAI evaluation (`mlflow.genai.evaluate`, `evals/mlflow_scorers.py`): L2 is a `@scorer` code scorer that reads the trajectory off the trace's `TOOL` spans and runs `graders.grade_l2`, with its reasons as the rationale, and each invariant is a scorer of its own (`invariant_<name>`); with `--judge`, L3 is MLflow's built-in `ExpectationsGuidelines` judge named `correctness`, given each question's whole `check` as its guideline (old R1), and a `Guidelines` judge named `useful` (old R3), on `--mlflow-judge-model` (`provider:/model`). Old R2 (every figure grounded in tool output) has no built-in equivalent without retriever spans; an opt-in `grounded` Guidelines judge over the tool output runs with `--mlflow-judges grounded`. `--mlflow-judges` picks judges by name (checked before the run starts) and `--mlflow-reuse-run RUN_ID` takes the skipped judges' verdicts from an earlier run by the `question_id` trace tag; a verdict missing there is no verdict. The run gets `mlflow_l2_pass_rate`, `mlflow_l3_pass_rate`, `mlflow_pass_rate` and the ablation metrics, and `grader_comparison.md` lines the old grader and the MLflow scorers up per question. The report and CI gate use MLflow decisions. Missing judge feedback stops the final report.
- `timetable_times_grounded` checks clock times in pipe-prefixed table rows against the question and successful tool outputs. It skips approximations prefixed with ~ or ≈. It checks presence only. A real time assigned to the wrong route can still pass.
- The report names a deployed API as "deployed API (HAKUBA_API_URL)", never its URL: `last_run.md` is committed and the repo is public.

### Eval log (production API unless a row says local, Claude Code default model, n = questions per run)
Results are as scored at the time; labels changed between runs, so read the rows as a sequence of decisions, not a trend. Under today's labels the baseline would score 8/8.

| Run | Code | Result | What the traces showed | Decision |
|---|---|---|---|---|
| baseline | e458f26 plus uncommitted eval logging (tools as on main) | 7/8 (0.53–0.98) | `plan-day-by-bus` skipped `rank_resorts` correctly: `crowd_and_snow` gives snow and crowd per resort. `drive-to-goryu` guessed the id `hakuba47-goryu` and retried. | The label was wrong. Now `search_place` and `next_buses` are required, plus one of `crowd_and_snow`/`rank_resorts` (`any_of`, after review: requiring `crowd_and_snow` alone would fail the `rank_resorts(sort="crowd")` path). Added `tool_errors` and 3 questions naming resorts. |
| before ×2 | 6fd47e5 | 11/11 and 11/11, 0 tool errors | Over all 30 runs so far, 7 calls passed a resort id; 1 failed. The new questions rarely reach `_resolve` (agents look Cortina up by name), so they test id guessing weakly. | Too rare to measure a fix at this n; make the failure cheap instead. |
| after ×2 | 605051c (error lists ids; descriptions say ids come from `rank_resorts`/`crowd_and_snow`) | 10/11 and 11/11, 0 tool errors | The failure called `rank_resorts` to find the id and answered from its drive time (6.6 min; `route` says 7.7). | 21/22 against 22/22 is noise (Fisher's exact p = 1.0); the revert rests on that one trace showing the mechanism. Reverted the wording, kept the error. |
| final | 5e921a0 | 11/11 (0.74–1.00), 0 tool errors, $0.045/question | No call hit an unknown id, so the new error text was never shown to the agent. | Same tool descriptions as the before runs (22 of 22). The error text is covered by its unit test only. |
| next_buses fix | fix/next-buses-null-arrival | old code: the new question fails (its 2 `next_buses` calls crash). Crash fix only: 12/12, but review found its answer wrong. With `departsFrom`: the question 3/3, full eval 12/12 (0.76–1.00), 0 tool errors | Found in production by Langfuse (4 `UnexpectedToolError`, 2026-11-16 09:36 UTC); the Vercel log traceback showed `arrivesAt[:16]` on null. The option was untimed because JR Hakuba has no published time on that trip: `departs` (15:18) is at Iwatake. Without that stop the agent said "15:18 from JR白馬駅". In the crash-fix run, `drive-to-cortina` guessed `hakuba-cortina`, saw the id-listing error for the first time and recovered. | `_to_minute` for both times, `departsFrom` (`firstStopName`, the stop `departs` is at), no estimated arrival (SPEC-bus-schedules). `untimed-bus-afternoon` must name 15:18 and Iwatake: its first regex passed the broken code by matching the echoed 15:00, its second passed the wrong stop. Its `basis` is "expected" (last season); if the new timetable makes that trip timed, the question stops testing the untimed path. |
| A1 ids re-run (local) | main 29433cb (tools and API unchanged through bff58e9; A1's `id`/`boardStopId` in), local API with in-process Valhalla | first run 11/12 with 3 tool errors; re-run 12/12 (0.76–1.00), 0 tool errors, $0.047/question | The first run's errors were `/api/snow` 502s: `api.open-meteo.com` timed out from this Mac and from production alike, so `crowd_and_snow` failed and `crowd-and-depth` could give no depth. No transcript showed a tool's text misleading the agent. | No tool text changed ([SPEC-refactor](https://github.com/r03922123/jp_ski_map/blob/f2d6a83/docs/specs/SPEC-refactor.md) R2.2). Re-ran the same code once Open-Meteo answered again. |
| v4: 100 questions | eval/trip-questions-100 (tools as on main 74c7972) | Broken tools: 2 of 91 tool questions passed with no data. Real run: 97/100 (0.92–0.99), recall 1.00, precision 0.98, 4 tool errors, $0.047/question; rescored after the label fixes 100/100 | Both broken-tools passes were echoes: the agent restated the question's 8 o'clock as `8:00`. The 3 real failures were correct answers: a non-breaking hyphen in `2026‑12‑13`, 鹿島槍 named as a landmark before 爺ヶ岳 (row 1 of its table was right), and a caveated outbound 17:30 in a last-bus refusal. The 4 tool errors were guessed resort ids (`hakuba-goryu`, `hakuba-cortina`), each recovered from the id list in the error. | Old `08:xx` regexes reject `:00` (the 2026-11-18 answers still pass). Fixed the 3 labels, widened hyphens in 41 regexes, accepted `’`. The default model is near the ceiling even at 100 questions: the gain is the interval (0.92–0.99 against 0.76–1.00), so a regression of a few questions now shows, an improvement mostly does not. |
| crowd removed: 41 questions | refactor/remove-crowd-v2 (`snow_conditions`, no `date` or `crowdLevel`; production API) | first run 38/41 (0.93, 0.81–0.97); after the label fix 40/41 (0.98 ± 0.02, 0.87–1.00), recall 1.00, precision 0.94, 1 tool error, $0.049/question | Every failure in both runs was a correct answer the regex rejected: `nodata-happo-crowd` said "None of my Hakuba tools have crowd … data", which its first regex missed; `nodata-lift-refund` said 言えません; `bus-late-evening-none` echoed the question's 21:00 (it passed on 2026-11-19). Paired on the 40 ids both runs share: 38 then, 39 now. | Widened `nodata-happo-crowd` and made it reject a hedged guess (ADR-0011). The two older labels are left for a label pass. |


## Acceptance Criteria
- [ ] `pytest`, `ruff check`, `ruff format --check`, `pyright` (strict) pass in `services/mcp`; tests use respx, no network.
- [ ] Each tool test checks the exact query params sent and the trimmed output; HTTP errors, non-JSON errors and connection errors map to `ToolError`.
- [x] The eval has run once against the real API, with its table saved in `services/mcp/evals/last_run.md` (2026-11-16, production API: 7/8, interval 0.53–0.98).
- [x] `--mlflow` logs the run and one trace per question; tested against a temporary SQLite store (the test is skipped where the `eval` group is not installed).

## Eval v4: 100 questions (2026-11-19)

> Superseded in part on 2026-12-10 by [ADR-0012](../adr/0012-agent-eval-l2-l3-only.md): the regex fields (`answer_regex`, `regex_why`, `positive`, `negatives`, `more_positives`) and the regex checks below are gone; `check` is the expected answer an L3 judge compares with. The rest records how the set was built.
**Goal:** an eval that can tell two versions apart. At 12 questions every recent run scores 12/12 (interval 0.76–1.00), so a tool change can only show up as a regression, never as an improvement. Done when `trip_questions.json` holds 100 questions whose regexes are shown to reject wrong answers, and one full run is logged to MLflow with its failures read in their traces.

**The set.**
- 100 questions in all: the 12 existing ones unchanged (their ids stay, so the old runs remain comparable question by question) plus 88 new ones. About a third each in en, zh, ja.
- Coverage, counting the main tool a question needs: `rank_resorts` ~20 (all 7 sorts, and each filter: ~~`date`~~, `night_skiing`, `hakuba_valley_pass`, ~~`max_drive_min`~~ `max_walk_min`), `next_buses` ~18 (timed, untimed, no service that day, a stop that is not a station), `route` ~14 (~~drive and~~ walk, resort ids and places; the drive mode and its 34 questions went on 2026-11-25), ~~`nearby_pois` ~12 (food and convenience, from a resort and from a place)~~ (the tool and its 13 questions went on 2026-11-25, ADR-0010: 53 questions remain), ~~`crowd_and_snow` ~12 (fixed dates across the season)~~ (crowd went on 2026-11-26, ADR-0011: 41 remain), whole-day plans with 3+ tools ~14, and ~10 the tools cannot answer (a resort outside Hakuba, lift ticket refunds, a past date's snow): `required: []`, and the regex checks the answer says it has no data instead of inventing it.
- Some questions are meant to be hard: the set is useful only if today's tools fail some of them.
- Every question uses fixed dates in the 2026-27 season, never "today", so its answer does not move with the run date.

**Ground truth before regex.** Each regex is written from what the tools actually return for that question (called by hand through the hakuba tools, production API), not from what the answer should look like. A value is pinned only when it is stable:
- stable, so pinned: resort names, catalog stats (vertical, night skiing, pass), timetable times and stops, ~~POI names~~, ~~crowd levels (computed from the calendar)~~, ~~drive and~~ walk minutes (with ±2 min, since the router can change).
- live, so only its form is checked: snow depths and new snow (a number with "cm" next to the right resort), and `snowAsOf`.
- Answers in zh may come in simplified or traditional characters, and a resort may be named in English, kanji or katakana: each regex accepts all the forms the tools return (白馬/白马, 駅/站, 八方/Happo).

**New fields per question** (the runner ignores them; `check` stays the report's short label):
- `regex_why`: one sentence on why a wrong answer does not match, naming the wrong answer it rules out.
- `positive`: a short correct answer, written from the ground truth, which must match.
- `negatives`: at least 2 realistic wrong answers, which must not match: the wrong resort or stop, a time off by one bus, the time echoed from the question, the right number with the wrong unit.
- `more_positives` (optional): further correct answers that must match, each one a correct answer a reviewer or a run showed the regex had failed, so a later tightening cannot fail it again.

**Checks, in order.**
1. Offline test (`tests/test_run_eval.py`, in CI): every question has the fields above and ids are unique; every regex compiles, matches its `positive`, and matches none of its `negatives`, nor the question text itself (an echo), nor a fixed "I couldn't reach the Hakuba API" answer.
2. Review: a fresh agent that has not seen this conversation checks the set against this spec and the tool docstrings in `server.py` (agent-skills:code-review-and-quality), looking for wrong labels and regexes a wrong answer could pass. Findings are fixed before any run.
3. Broken-tools run: the eval with `HAKUBA_API_URL` pointing at a closed port, so every tool call fails. Every question with `required` tools must fail its answer check; each one that passes is a regex an agent can satisfy from memory or guesswork, and is fixed. The questions with `required: []` are expected to pass here.
4. Real run: production API, Claude Code default model, `--workers 3 --mlflow`, report saved to `last_run.md`, and one row in the eval log. Every failure is read in its MLflow trace and recorded as either a label error (fix the question, say so in the log) or an agent or tool failure (keep it: that is what the eval is for). A regex is never loosened just to make a run pass.

**Decisions.**
- Kept the scorer as is (regex plus required tools); an LLM judge is out of scope: it would cost API credit and need its own eval. (Replaced on 2026-12-10 by L2 + an L3 judge, [ADR-0012](../adr/0012-agent-eval-l2-l3-only.md).)
- The 12 existing questions keep their labels, so the new run is compared with the 2026-11-18 run as paired results on those 12.
- Cost: the runs use the Claude Code subscription, not API credit. At the last measured $0.047 per question (as the CLI reports it), each full run is about $4.70 of API-equivalent usage, within the subscription's limits; two full runs (steps 3 and 4) plus re-runs of fixed questions.
- Risk: when the 2026-27 timetable is published, bus questions with `basis: expected` may change their times. Their `regex_why` names that, and the bus questions are the first to re-check after a timetable update.

**Acceptance.**
- [x] 100 questions; the offline test passes, with `pytest`, `ruff check`, `ruff format --check`, `pyright` in `services/mcp`.
- [x] Review findings fixed or answered in the PR.
- [x] Broken-tools run: no question with `required` tools passes its answer check.
- [x] Real run logged (MLflow, `last_run.md`, eval log row), each failure classified from its trace.

## Eval v5: held-out set (2026-12-09)
**Goal:** a score nobody tuned on. The 41 questions have been used both to fix tools and labels and to report the result, so 40/41 can be too high. Plan written before any held-out result.

**Split.** `evals/trip_questions.json` (41; 100 since 2026-12-18) is the **dev** set: use it freely. `evals/trip_questions_heldout.json` (about 30; 100 since 2026-12-18) is the **test** set: run it only to report a version already chosen on dev. It is locked after its label check. Once a held-out result changes a prompt, tool or model, that set has become dev data: move its questions there and write a new one. CI checks the labels but never runs the set. The repo is public and any session can read the file, so the lock is a rule, not a barrier.

**Sources.** (1) Failures in the eval log above: untimed buses, guessed resort ids, missing data. (2) What travellers ask, from travel sites and forums: going between resorts, beginners, night skiing, rentals; intents only, no copied text. (3) A coverage matrix: each tool, en/zh/ja, one tool and several, answerable and not (about a quarter must be declined). Production questions are not a source, because Langfuse stores no argument values.

**Labels.** Dates are fixed in the 2026-27 season. The answer comes from real tool calls stored with the task as `reference`: each names a tool, its arguments and the stable values expected back, so `evals/check_heldout.py --live` can replay them and show when a timetable update has made a label stale. Live snow is checked for form only. `source` and `capability` say where a task came from and what it tests. The answer check is a few short facts that must appear plus a few that must not. Since ADR-0012 (2026-12-10) those patterns are gone: each `check` is the expected answer and what makes one wrong, for the L3 judge, and the set is graded with L2 + L3 like dev.

**Leakage.** The checker fails a question whose text is a near-copy of a dev question (character-trigram Jaccard similarity of 0.5 or more), or whose `scenario` (origin, destination, date) is in the dev set or used twice. It cannot see a translation of a dev question; those are checked by hand.

**Validation, in order.** Offline tests; a second labeller, a fresh agent that sees the questions and the tools but not the answers (a disagreement is fixed or dropped); a broken-tools run, where no question that needs a tool may pass; one baseline run. Every baseline failure is read, and on every run so are the nine answers that must admit missing data (the eight declines and `ho-bus-untimed-tsugaike-47`), passes included: a pattern cannot catch every way to invent a fact. Only a true label error is fixed, and it is logged; the score is reported both before and after.

**Result (2026-12-09).** Scored by the answer-regex grader, before ADR-0012: not comparable with L2 + L3 runs.

| Step | Result |
|---|---|
| Set | 35 questions: 15 en, 10 zh, 10 ja; 8 must be declined |
| Second labeller | Agreed on 34 of 35. The other label was wrong: `nextServiceDate` is the first day of any line in the valley, not of the route asked about. Fixed with four loose wordings, then locked |
| Broken tools | 0 of 27 tool questions passed. One answer check matched a caveated guess ("about 10 minutes", true value 10.7); it failed for calling no routing tool |
| Baseline (production API, Claude Code default model, one trial) | 35/35 as first scored; **34/35 (0.97 ± 0.03 SE, 95% interval 0.85–0.99)** after reading every answer, tool errors 0, $0.044/question |

The one failure was a false pass: `ho-no-drive-time` said it had no drive times, then gave "roughly 15–20 minutes" from general knowledge, which its label already forbade but its pattern missed. The pattern was tightened. A code review then found wrong answers that other patterns would have passed; they were tightened too, with those answers as negatives, and the same saved run scored again.

**What it means.** 34/35 gives no sign that 40/41 was inflated, but the intervals are wide and the questions differ, so it is not a paired comparison. Both sets are near the ceiling: they can show a regression and not an improvement. Claude wrote the questions and the default model is Claude, so phrasing it finds easy may be over-represented; real users' questions are the missing source.

**Rotation (2026-12-18).** The 35 held-out questions had been used to tighten patterns and labels, so by the rule above they are dev data now. `trip_questions.json` is **100 dev** questions: the 41 above, the 35 retired held-out questions, and 24 new ones. `trip_questions_heldout.json` is **100 new test** questions, never run: bus 35 (first bus, own stop, untimed, arrive by, no service that day), `rank_resorts` 18 (ranking, arithmetic on its figures, filters, comparison), `route` 6, `snow_conditions` 6, whole-day plans 9, and 26 that must be declined (26%). Labels come from the timetable data in process; every label that depends on a walk time was replayed against the production tools on 2026-12-18 (walk ±1 minute). `check_heldout.py` passes with no problems, and no new dev question is a near-copy of an old one. The baseline above was on the retired set and is not a score for the new one.

**Fixed sizes and language mix (2026-12-18, later the same day).** Both sets now have a fixed size, dev 100 and test 200, in the same language mix as the place-search test v5: English 40%, Japanese 25%, Traditional Chinese 17.5%, Simplified Chinese 17.5%. `lang` is `en`, `ja`, `zh-TW` or `zh-CN` (it was `zh`, all Traditional). The 100-question test of the morning may already have been scored, so it counts as used: it is kept as `trip_questions_heldout_v1.json` for comparison with runs made on it, and none of its questions is in the new test. Dev is the 100 above rebalanced: one English and five Japanese questions dropped, six Chinese questions from the retired test added, 17 Chinese questions rewritten in Simplified Chinese; every dev question now has a `capability`. Dev: en 40, ja 25, zh-TW 18, zh-CN 17. Test: **200 new questions, never run**, en 80, ja 50, zh-TW 35, zh-CN 35: bus 70 (first bus 44, arrive by 12, untimed 6, no service 8), `rank_resorts` 36 (ranking 12, filters 16, arithmetic 5, comparison 3), `route` 12, `snow_conditions` 12, whole-day plans 18, and 52 that must be declined (26%). Labels come from the timetable data in process, checked to hold across walk speeds; walk times and walk rankings were replayed against the production tools on 2026-12-18, and a sample of bus labels too. No new test question is a near-copy of a dev question or of a v1 test question, or repeats one's scenario or bus origin and date. `run_eval.py` reports passes by language and by capability under the table: report each language as well as the total.

**Sealed sets (2026-12-27).** `evals/blind/agent_35_v2.json` holds 35 of those 200, in the mix of the original 35, and both
files are sealed: `run_eval.py` refuses them without `--open-blind <candidate version>`, which is recorded and can't be
undone ([SPEC-model-registry](SPEC-model-registry.md)). The original 35 are kept as `evals/blind/agent_35.json`. 33 of them are dev
questions, so they measure consistency (pass^3) and nothing else.

## Remote access on Vercel (v2, 2026-11-13)
**Goal:** the owner and friends use the same six tools from Claude chat in the desktop and phone apps, with the Mac off. Done when the owner adds the URL as a custom connector on claude.ai and a trip question is answered with the tools from the phone app.

**Auth decision.** claude.ai custom connectors connect from Anthropic's cloud and accept no auth or OAuth; a static header is a beta for some organizations only (claude.com/docs/connectors/building/authentication). The server is reached at `/mcp/<HAKUBA_MCP_TOKEN>`, so only people who were sent that link can use it. Accepted limits: one shared secret (rotating it cuts everyone off until they get the new link), the path shows in Vercel's request logs, and it guards the same public read-only data the site serves, so a leak costs Hobby quota, not data. Dropped for now: OAuth (an authorization server plus storage on serverless, for a handful of friends). Upgrade to OAuth with an allowlist if one friend must be revoked alone.

**Design.**
- `services/mcp/src/hakuba_mcp/remote.py`: an ASGI app serving the existing `mcp` object over Streamable HTTP, stateless, JSON responses. Each request gets its own session manager, so it needs no ASGI lifespan and no memory shared between instances.
- The token is compared in constant time. Unset or shorter than 32 characters → every request 404s (fail closed). A wrong path → 404, the same as an unknown page.
- `vercel.json`: a third service `mcp` (root `services/mcp/`), and a `/mcp/(.*)` rewrite before the web catch-all. The tools still call the API over HTTP: `HAKUBA_API_URL` is the production URL, set in Vercel's env.
- Env (Preview and Production): `HAKUBA_MCP_TOKEN` (32+ random characters), `HAKUBA_API_URL`.

**Acceptance.**
- [ ] Tests: no token set → 404; wrong token → 404; right token → `initialize` answers with server name `hakuba`, and `tools/list` returns the six tools. Same gates as above (pytest, ruff, pyright strict).
- [ ] On a deploy: `initialize` and `tools/list` over HTTPS, then `tools/call search_place` returns places from the live API; a wrong token returns 404.
- [ ] The site's production smoke suite still passes after the deploy.
- [ ] Owner check: the connector works in the phone app.

## Production tool traces in Langfuse (v3, 2026-11-16; replaced by v4)
**Goal:** see how the deployed tools are used: calls per tool, latency (p50/p95), error rate, and which optional arguments the agents pass. That is the step after the eval: the eval says whether an agent *can* pick the right tools on a fixed question set, production traces say what friends' agents actually do. Done when a tool call from claude.ai shows in the Langfuse project as a `tool` observation with its duration.

**Decisions.**
- Langfuse Cloud, Japan region (`https://jp.cloud.langfuse.com`, AWS Tokyo, next to Vercel `hnd1`), Hobby plan: $0, 50k units a month, 30 days of data, no card (langfuse.com/pricing, checked 2026-11-16). Dropped: self-hosting (Postgres, ClickHouse, Redis and blob storage for a handful of friends), and OpenTelemetry to a generic backend (no LLM-aware views).
- The official `langfuse` SDK (5.2.0, OpenTelemetry-based) instead of hand-written OTLP: a dozen lines against a maintained client.
- One place: `TracedServer.call_tool` wraps every tool call in `tracing.tool_span`, so a new tool is traced without touching it.
- Privacy: a span holds the tool name, duration, the sorted names of the *declared* arguments the agent passed and, on failure, level `ERROR` with a summary: the error type, the invalid argument names, and the API status (`ToolError; Hakuba API 422`). Argument values, results and error messages stay out, because they are friends' hotels and coordinates, and the SDK's argument-error message quotes every argument. The exception is caught inside the span, so OpenTelemetry never records it with its message.
- Langfuse gets a `TracerProvider` of its own, not the global one: on the global one the MCP SDK's own `tools/call` span would be exported too (two spans per call, double the quota) and would carry the request's `_meta` trace id and baggage. Each tool span also starts from an empty context, so a client cannot choose its trace id.
- `langfuse` is imported on first use, so a cold start without keys doesn't pay its ~0.2 s.
- Off unless both `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are set, so local runs, tests (an autouse fixture removes the keys) and CI send nothing. `remote.py` flushes after each answered request (in a worker thread), because Vercel may freeze the function right after it answers. A Langfuse outage never fails a tool call, but a flush blocks up to `LANGFUSE_TIMEOUT` seconds, so it is set to 2.
- Env (Production, and Preview to test): `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL=https://jp.cloud.langfuse.com`, `LANGFUSE_TRACING_ENVIRONMENT` (`production` / `preview`), `LANGFUSE_TIMEOUT=2`. The owner keeps the keys in `~/.config/jp_ski_map/langfuse.env`; never commit or print them.

**Acceptance.**
- [x] Tests (spans in memory, no network): a tool call is one `tool` observation named after the tool with its argument names and none of their values; a failed call is level `ERROR` with the summary, not the message; a `tools/call` over HTTP with a missing argument, an undeclared key and a client `traceparent`/`baggage` exports exactly one span, with no argument value in its attributes, status or events and a trace id of its own; the real client is not on the global provider; with no keys there is no client and tools still work; each answered remote request flushes once, a refused one never. The two privacy tests fail on the first version of this change.
- [ ] On a deploy with the keys: a `tools/call` shows in Langfuse within a minute, and the site's production smoke suite still passes.

## Tool traces in MLflow (v4, 2026-12-19)
**Why:** one tool for evals and traces. The eval already logs to MLflow; v3's Langfuse was a second
service, account and SDK for the same question.

- `hakuba_mcp/tracing.py` uses the MLflow tracing SDK (`mlflow-tracing`, the tracing-only package
  of MLflow 3.18; the eval group keeps full MLflow). Each tool call is one trace with one `TOOL`
  span: the tool name (or `unknown_tool`), duration, the declared argument names (`args`), and on
  failure `error` (type, invalid argument names, API status) with status ERROR. The v3 privacy rule
  is unchanged: no argument values, results or error messages; the request's `_meta` trace id and
  baggage never reach the span (MLflow keeps its own context).
- On only when `MLFLOW_TRACKING_URI` is set; `MLFLOW_EXPERIMENT_ID` names the experiment (default
  0), because the tracing-only SDK can't look one up. Tests and CI remove the URI (autouse fixture).
- Production sets no URI, so it records nothing: there is no MLflow server to send to, and hosting
  one is in "Could do next". The `LANGFUSE_*` Vercel variables are removed.
- Checks: `tests/test_tracing.py` catches each trace where MLflow would upload it and asserts the
  span's fields and that no coordinate, hotel name or client trace id is in the trace's JSON.

## Boundaries
- Always: read-only GETs; trim responses; docstrings say when to use the tool and its units.
- Never: call the Anthropic API from the MCP tools themselves (Ask Maps' loop is the one capped exception, ADR-0007; the eval uses the Claude Code subscription and strips `ANTHROPIC_*` env vars); add a root `.mcp.json` (it would prompt every session in this repo); add an agent framework on top of the SDK.
- Cost: $0.

## Public connector · supersedes the v2 access decision

Anyone with a Streamable HTTP client can use the seven read-only tools at
`/mcp` or `/mcp/` without credentials. Existing token links keep their checks.
The map provides a copyable public endpoint. No new paid service, public Ask
route, directory submission or changes to private clients.

Check anonymous initialization, tool discovery and an actual hotel lookup.
Reject foreign browser origins, requests above 64 KiB and excessive traffic
before tool dispatch. Limit by client and instance, bound memory and retain
the request timeout. These are local limits, not a global spending cap.
Test legacy paths, the copy action and production smoke journeys.

## Directory publication

Keep the seven public tool names and inputs stable. Advertise a distinct title,
read-only and non-destructive behavior, and access to public data for each tool.
Publish documentation, support and connector privacy details. Package only
the public HTTPS endpoint and approved listing assets. Verify the package
and live tools before submitting through each publisher account. Track
submission, review and public availability separately.

### Claude directory tour · 2026-12-19

Explore Hakuba and the connector setup page offer a direct link to the public
[Hakuba Ski Map listing](https://claude.ai/directory/hakuba-ski-map). No trip data
is attached to the link. A phone user can see a sample prompt and open an optional
silent tour with a text equivalent. Keep the map usable without loading the video,
preserve manual setup for other apps and avoid distracting from shared meetings.
Check at 360 px with the connector browser suite, including playback and closing.
