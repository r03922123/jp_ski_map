# Three decisions behind Hakuba Ski Map

A search result needs the right destination. An agent answer needs evidence from tools.
A timetable needs a person to approve the source. The three evaluations measure different things.

## 1. Search · when should a name lookup use embeddings?

A hotel might be entered in a different script, as a typo or as a description. Returning
a plausible local hotel for a place outside Hakuba is also a failure. The v5 development
set had 80 findable and 20 absent queries. Thresholds were [frozen](../ml/search/experiments/2026-12-18-search/frozen-v5.json)
before scoring 200 test queries once across English, Japanese and two Chinese scripts.

| Method | Target in top five / 160 | Correctly empty / 40 | Total correct / 200 | Median / p95, ms |
|---|---:|---:|---:|---:|
| Lexical index | 92 | 40 | 132 | 20 / 41 |
| Meilisearch | 125 | 40 | 165 | 1.4 / 2.2 |
| BGE-M3 | 120 | 37 | 157 | 41 / 46 |
| **Meilisearch → BGE-M3** | **142** | **38** | **180** | **41 / 46** |
| Reciprocal rank fusion | 142 | 38 | 180 | 41 / 46 |
| Vertex AI Search | 141 | 40 | 181 | 154 / 417 |

**Why the cascade shipped.** Relative to Meilisearch, it gained 17 queries and lost
two absent ones, including Matsumoto Castle. The paired improvement was 7.5 percentage
points (95% interval +3 to +12). Rank fusion tied while requiring both engines.
Vertex led by one query (95% interval for the difference −4.4 to +5.4 points).
That result did not establish a clear advantage for switching providers.

**Limits.** The first five timings are local. Vertex includes HTTPS from Taiwan.
The [v5 report](experiments/2026-12-18-search-preprocessing-dev-v5.md) estimates $0.95 at list
price for 634 Vertex queries. It flags 37 uncertain test labels. Neither the timings nor
the price measure production traffic. The [serving path](specs/SPEC-place-search.md)
can fall back to lexical search after a 300 ms Meilisearch timeout. Quantized Worker
vectors, candidate filtering and Photon results can change the page users see.

## 2. Tool use · did the agent take a defensible path?

A fluent answer can hide an unnecessary call, a failed tool or a made-up time.
The [original run](experiments/2026-12-18-agent-eval-200.md) saved one response per
question. Both grading approaches below used those responses. The test column
refers to [the retired 100-question set](../services/mcp/evals/trip_questions_heldout_v1.json).
The newer 200-question test file has no result in this comparison.

| Measure | Dev / 100 | Test / 100 |
|---|---:|---:|
| Original trajectory rules alone | 96 | 99 |
| Rules plus original CLI judge | 92 | 94 |
| MLflow trajectory scorer plus correctness and usefulness | 95 | 97 |
| Needed calls / total calls | 195/199 | 175/176 |

**Decision.** [PR #225](https://github.com/r03922123/jp_ski_map/pull/225) records the
Gemini 3.8 Flash judgments. The same answers received different marks, so the change
measures grading policy. The original judge penalized rounding 18.3 minutes to 18.
It also caught unsupported advice about walking in boots. A separate grounding judge
sometimes lacked the current date or saw truncated results. Its agreement with the old
judge rose from 34 to 75 of 100 dev cases after a rubric change, yet Cohen's κ was 0.06
after accounting for chance agreement. It remains optional. Correctness passed all
100 dev answers. There is no independent human calibration or repeated-run reliability estimate.

**Cost.** The original runner reported $9.87 API-equivalent under a subscription.
The first 600 judge calls cost $1.85. The final dev and test passes cost $0.67
and $0.18 respectively, reusing unchanged usefulness decisions. Dev included the
optional grounding diagnostic. These are separate measurements, not a monthly bill.

**What runs today.** [PR #234](https://github.com/r03922123/jp_ski_map/pull/234)
added a deterministic check for table times after the experiment. A time must appear
in the question or a successful tool response. A time typed only into a tool argument
fails. The rule cannot detect every wrong route, prose claim or plausible time.
No historical score above includes this later rule. [CI](../.github/workflows/ci.yml)
replays three saved examples with no paid judge. A drop of more than two percentage
points from [90%](../services/mcp/evals/baselines/main.json) blocks the build, so
all three must pass. MLflow logs local evaluation traces. The production instrumentation
is opt-in and has no hosted collector.

## 3. Timetables · which cells can be trusted?

A timetable can parse correctly and still send someone to the wrong bus.
The [single-model experiment](../ml/timetable_vlm/README.md) used zero-shot
Qwen2.5-VL-3B on E1, N1, R1 and T1, one route per unseen line. All four outputs
matched the schema. Only two passed validation. Mean positional agreement was
**0.771 for cells and 0.719 for stops**. R1 reversed return times. N1 filled blanks.
The metric does not penalize every extra prediction. The interrupted fine-tune has no score.

**Offline review path.** A PDF or image crop goes to PaddleOCR-VL and Qwen3-VL-4B.
[Consensus](../ml/timetable_vlm/src/timetable_vlm/consensus.py) compares the drafts,
checks stop order and time consistency, and leaves even an agreeing candidate
unreviewed. A person must check the source. There is no comparable aggregate accuracy
for this pair. The single-model result does not measure the production feed.

**Serving decision.** The API reads [reviewed JSON](../data/bus/timetables/2026-27)
and [road estimates](../data/bus/estimates/2026-27). Neither model runs during a query.
Where a line serves intermediate stops but publishes only departure times, Valhalla
adds road travel time and resets at the next printed anchor. The GTFS export grew
from 267 to **374 of 374 trips**, with 2,293 printed and 667 estimated stop times.
[Pandera tests](../services/api/tests/bus/test_gtfs.py) check IDs, times, dates and
reproduction. The [validator report summary](specs/SPEC-bus-schedules.md) records
zero errors and one warning type at two loop locations after shapes were added.
Those checks establish consistency. Traffic, dwell time and actual arrivals remain unmeasured.

## Reproduce safely

Follow the [local setup](../README.md#run-locally). With the locked environments ready,
run these checks from the repository root. They require no hosted model or test-set scoring.

```sh
(cd ml/search && uv run --frozen pytest -q)
(cd ml/timetable_vlm && uv run --frozen pytest -q)
(cd services/api && uv run --frozen pytest -q tests/bus/test_gtfs.py)
(cd services/mcp && uv run --frozen --group eval python evals/run_eval.py \
  --grade-only evals/fixtures/ci_trajectories.jsonl --baseline evals/baselines/main.json)
```

These commands reproduce checks, not the historical model outputs. Full agent transcripts,
provider responses and operator images are outside the public repository.
