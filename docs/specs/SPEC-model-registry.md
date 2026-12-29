# Spec: model-registry

> Status: in progress (blind sets, gate, data checks, registry and reranker artefact built; no model has gone through the gate yet).
> Module of [SPEC.md](SPEC.md). Depends on: place-search, agent-tools. Consumed by: whoever wants to change a model.

## Objective
A model reaches users only after it beats production on questions nobody has tuned on. In December 2026 a fine-tuned
model with a reranker looked strong offline and, on a clean blind test, found 38 of 48 places against 37 for the lexical
search. This module makes that check a step that can't be skipped.

## Blind sets
`ml/registry/blind_sets.json` lists every set with its SHA-256, its state and each time it was opened.

| State | Meaning | Decides a promotion |
|---|---|---|
| `sealed` | nobody has scored it | yes, once |
| `opened` | scored; dev material from then on | no |
| `contaminated` | its questions reached a dev set or training | no |
| `missing` | still to be collected | no |

| Set | State on 2026-12-27 |
|---|---|
| `place-v6`, 48 present + 12 absent | sealed. Written from the place index; no engine was run on it |
| `agent-35-v2`, 35 tasks | sealed. Taken from the 200 test questions of 2026-12-18 by the hash of their id |
| `agent-35`, the original 35 | contaminated: 33 are in the dev set. For pass^3 only |
| `place-v3`, `place-v4`, `place-v5` | opened |
| `vlm-stops-v1`, 92 stops | opened: a regression set |
| `vlm-unseen-layout` | missing: a timetable whose layout no model has seen |

- The files are in a public repo, so a seal is a rule with a record, not a lock. `evaluate.py`, `fusion_eval.py`,
  `meili_eval.py` and `run_eval.py` refuse a sealed file.
- A set is marked opened before the first question is asked. A run that breaks may go on for the same candidate only.
- CI fails when a frozen file changes, when a sealed place query equals or nearly copies an earlier one (trigram Jaccard
  ≥ 0.5), or when a place set is missing from the list that training excludes.

## The gate
`python -m hakuba_search.gate` (`ml/search/src/hakuba_search/gate.py`) scores the candidate and production on the same cases.

- **Place search** asks two running APIs over HTTP, so the whole path is scored and not a model alone.
- **Agent, judge, VLM:** graded answers, one bucket per case. `trials.py --rows` writes them; a case is right only if it
  was right in every trial, and one confident error makes it an error.
- **Score:** right 1, abstention 0, error −1. For a place that isn't there an empty page is right.
- **Rule:** promoted only if the mean lead is above 0 and more than 2 paired standard errors. Anything less is a tie, and a
  tie or a loss rejects. One query more in 60 is 1 standard error, so 38 against 37 is a tie. The limit of 2 is a
  choice (about 95%), not measured.
- **Report:** `ml/registry/reports/` keeps every case of both sides. CI recomputes the decision from them.

```bash
cd ml/search
uv run python -m hakuba_search.gate --set place-v6 --version e5-hakuba-v2 --candidate http://127.0.0.1:8030 --production "$HAKUBA_API_URL"
```

## Clean training data
`ml/registry/datasets.json` lists each training set with its hash, the checks it passed and its state. A model may be
promoted only on a `clean` one. `python -m hakuba_search.leakage pairs.jsonl --write <id>` checks a file and records it.

| Check | Passes when |
|---|---|
| Content | no training query equals or nearly copies (trigram Jaccard ≥ 0.5, after normalising) a query of any hand-written eval set |
| Time, for timetables and snow | all of training is strictly earlier than all of the test |
| Negatives, for place search | at least 90% of the pairs carry a hard one, and none is the right place |

- A hard negative is the most alike other place of the same kind within 3 km. The same hotel listed twice (OSM and
  Overture) is never a wrong answer.
- Until 2026-12-27 the generator dropped only equal queries: 518 of its 4,170 training queries were near-copies of eval
  queries. It now drops both and makes 3,652.
- `finetune.py` checks its data before it trains and stops on a leak.
- The data behind the December fine-tune and reranker is `invalid`: near-copies were left in and its negatives were
  random. No score earned with it counts.
- The timetable set is `invalid` too: its train and test lines come from one season's PDF.
- A place's own name stays in training, because every place in the index is there. A blind query is a new wording of a
  known place, not a new place.

**Before and after, on the owner's Mac.** Train on clean data, then let the gate score it, and report the result even if
it is lower than December's.

```bash
cd ml/search
uv run python -m hakuba_search.leakage <old pairs file> --write e5-hakuba-pairs-v1
uv run python -m hakuba_search.finetune --out models/e5-hakuba-v2
uv run python -m hakuba_search.calibrate --model models/e5-hakuba-v2
```

## The registry
`ml/registry/models.json` holds every model with its version, stage, weights, training data, code commit, config and
blind report. CI runs `python -m hakuba_search.registry`'s rules on it, and tests that it names what the code runs.

| Model | Job | Stage |
|---|---|---|
| `bge-m3` | place embedder (Workers AI) | production |
| `e5-hakuba` | place embedder, fine-tuned | candidate, on invalid data |
| `reranker` | Cross-Encoder + Platt | candidate |
| `paddleocr-vl`, `qwen3-vl` | the two timetable readers | production, run offline |
| `open-meteo-snow` | fallback snow estimate and hourly freezing level and rain forecast | production |

- **Stages:** `candidate`, `production`, `archived`. One production model per job. `hakuba_search.server` loads production
  only; `--candidate` also allows a candidate, on this machine, so the gate can score it.
- **To production:** a blind report that says promote, for this version, and clean training data. What served before
  2026-12-27 has no report: it is the baseline.
- **External LLMs:** the agent, its judge and the timetable tiebreaker, each with every version and the day it started.
  A new version needs a gate report and a fresh look at the tool examples, the context strategy and the judge's behaviour.
- **Judge and tiebreaker** first need a blind baseline from the strongest model there is. A cheaper one is measured
  against that baseline, and a tie rejects. Neither baseline exists yet.
- **The judge is not pinned:** `graders.py` runs the CLI's default model. Its scores can't be cited until a version is
  named and calibrated on human labels.

## The reranker artefact
`python -m hakuba_search.artefact` puts the tokenizer, the weights, the Platt numbers, the threshold and the name of the
model that finds the candidates in one folder. Its `manifest.json` has the hash of every file and of what the
normalisation and place text produce. A folder that differs in anything is refused.

The offline eval (`evaluate.py --reranker <folder>`) and the server load it with the same function and can't override a
setting. `parity` asks both the same questions and fails on any difference in places, order or score, with no tolerance.

**On the owner's Mac** (the weights are there). Put the printed hash and the path in `models.json`, stage `candidate`:

```bash
cd ml/search
uv run python -m hakuba_search.artefact build --version v2 --fitting eval_dev.json
uv run python -m hakuba_search.artefact parity models/reranker-v2 --cases eval_test_v3.json
```

## Calibration
- Platt numbers are fitted on a validation set, less any query that training or a blind set also has. The manifest records
  the set, its hash and what was dropped. `eval_dev.json` has 6 such near-copies among 98, so December's numbers were not
  fitted on a disjoint set.
- `python -m hakuba_search.calibrate_platt <model id> answers.jsonl` measures the error in service with ten bins of equal
  size (ACE). Fixed-width bins can average two opposite mistakes away; a test shows it.
- Above 0.10 the threshold goes up to the lowest one that is 90% precise, and the server reads it from the registry. If
  there is none, the reranker is off and lexical order stands. It never goes down by itself.
- Under 100 answers nothing is decided. The limits 0.10, 90% and 100 are choices, not measured.
- Every report gives hit / wrong-hit / abstain and the penalised score.

## The snow model's scorecard
`services/mcp/evals/snow_scorecard.py` compares Open-Meteo with the resorts' own reports: 20 targets (10 resorts, depth and
new snow), fixed before the first score. **Governance only: these figures are never a product claim.**

- Each report counts once and falls in one bucket. A depth is right within 20 cm or 25% of the report, new snow within
  5 cm or 50%. Reports often don't say how high they were measured, so any depth between the base's and the summit's
  estimate fits. That is lenient where the two are far apart.
- Over the last 100 reports, and with at least 30, a field with more than half of its answers wrong is `hidden`. A test then
  fails until `HIDDEN_ESTIMATES` in `provenance.py` names it, and the tools stop giving that estimate. The API and the
  page have their own fallback, which this does not reach.
- First snapshot, 2026-12-27: right / error / abstain is 8 / 2 / 0 for depth and 5 / 5 / 0 for new snow. Too few reports to
  decide anything.
- Nothing runs it on a schedule yet. After each snapshot:

```bash
cd services/mcp && HAKUBA_API_URL=<deployed API> uv run python evals/snow_scorecard.py --write
```

## Limits
- Drift can only be measured on answers somebody labelled: real queries are user data and are not logged. No reranker
  is in production, so nothing is measured yet.
- Cloudflare and Open-Meteo name no model revision, so a silent change on their side does not show in the registry.
- 48 + 12 cases find only large differences: about 4 cases gained and none lost is the smallest win.
- `place-v6` leans to Japanese (30 of 60 queries; English 19, Chinese 11), so its slices are too small to report alone.
- Some labels of the 200 agent questions (12 on snow, a few on buses and prices) no longer match the tools. They are
  left as they are; the 35 were replayed against the tools on 2026-12-27.
