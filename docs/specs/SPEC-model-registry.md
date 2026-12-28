# Spec: model-registry

> Status: in progress (blind sets, gate and training-data checks built; no model has gone through the gate yet).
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

## Limits
- 48 + 12 cases find only large differences: about 4 cases gained and none lost is the smallest win.
- `place-v6` leans to Japanese (30 of 60 queries; English 19, Chinese 11), so its slices are too small to report alone.
- Some labels of the 200 agent questions (12 on snow, a few on buses and prices) no longer match the tools. They are
  left as they are; the 35 were replayed against the tools on 2026-12-27.
