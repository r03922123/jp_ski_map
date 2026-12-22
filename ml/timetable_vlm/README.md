# timetable_vlm: draft timetable JSON with a local VLM (experiment)

Reads one cropped shuttle-bus poster table and drafts the `directions` (stops, trips, times) of a
`Timetable` (see [SPEC-bus-schedules.md](../../docs/specs/SPEC-bus-schedules.md)). Output is a draft
for a human reviewer or consensus validator. It is never served and never marked `reviewed: true` without validation. Everything runs
locally on an M1 16 GB with Apple MLX ($0).

Now packaged under `src/timetable_vlm/` with `mlx-vlm` isolated in the `mlx` optional extra so pure-logic tests and `pyright` run on Linux CI without Apple Silicon wheels.

Model: `mlx-community/Qwen2.5-VL-3B-Instruct-4bit` (2.9 GB in `~/.cache/huggingface`).

## Pieces

| File | What it does |
|---|---|
| `timetable_vlm/printed.py` | reads the 37 route tables of the 2026–27 PDF from its text layer; writes crops, printed labels and `printed_manifest.json` (counts and split) |
| `timetable_vlm/target.py` | the prompt, and the target JSON: stops and times in the printed order |
| `timetable_vlm/metric.py` | parse, cell and stop accuracy against a target |
| `timetable_vlm/compare.py` | scores the old labels (app records) and the new ones against a blind transcription; writes `label_comparison.json` |
| `timetable_vlm/ocr_check.py`, `tools/ocr.swift` | checks the printed labels against macOS Vision, which reads only pixels; writes `ocr_check.json` |
| `timetable_vlm/label_effect.py` | scores the same model outputs against the old and the new labels; writes `label_effect.json` |
| `timetable_vlm/synth.py` | renders synthetic posters from train and validation labels (+ perturbed copies), writes the training JSONL |
| `timetable_vlm/evaluate.py` | runs the model (optionally with a LoRA adapter) on test crops and scores them |

Gitignored (third-party posters, public repo): `out/` (crops, labels, reference, renders,
predictions), `data/` (JSONL), `adapters/`, any image or `.safetensors`. The committed JSON files
hold counts, scores and a few stop names only.

## Reproduce

```sh
cd ml/timetable_vlm
uvx --from 'uv==0.9.30' uv sync --python 3.12             # pure-logic + CI dependencies
uvx --from 'uv==0.9.30' uv sync --python 3.12 --extra mlx # add Apple Silicon MLX inference/training
uvx --from 'uv==0.9.30' uv run pytest -q             # metric, target, synth, workflow slice tests
uvx --from 'uv==0.9.30' uv run ruff check && uvx --from 'uv==0.9.30' uv run pyright
uvx --from 'uv==0.9.30' uv run python -m timetable_vlm.printed <26-27-New-Timetable_v2.pdf>  # the file in data/bus/sources.json
uvx --from 'uv==0.9.30' uv run python -m timetable_vlm.compare   # needs out/reference, see Data
uvx --from 'uv==0.9.30' uv run python -m timetable_vlm.synth --per-route 6
uvx --from 'uv==0.9.30' uv run python -m timetable_vlm.evaluate --tag baseline --only e1,n1,r1,t1
uvx --from 'uv==0.9.30' uv run python -m mlx_vlm.train --model mlx-community/Qwen2.5-VL-3B-Instruct-4bit \
  --data data --train-type lora --lora-rank 8 --learning-rate 1e-4 --batch-size 1 --iters 40 \
  --max-seq-length 2048 --grad-checkpoint --steps-per-report 5 --steps-per-eval 20 --val-batches 2 \
  --adapter-file adapters/run1
uvx --from 'uv==0.9.30' uv run python -m timetable_vlm.evaluate --tag lora --adapter adapters/run1 --only e1,n1,r1,t1
```

## Data

One season, 2026–27: the 37 route tables of the operator's PDF. The 2025–26 posters are out of
date and no longer used. The split is by whole line, so no test route, or row of one,
is in training: test E, N, R, T (10 routes); validation I (3); train the rest (24). Lines do share
stops: 25 of the 38 test stop names also occur in training. The old validation set was a random 5% of rows, so one route could be on both sides;
page-random splits inflated scores by about 10 points in [DocLayNet](https://arxiv.org/html/2206.01062).

- **Labels: no model, no typing.** The PDF has a text layer, so `printed.py` aligns the text with
  the ruled lines, the method of [PubTables-1M](https://arxiv.org/html/2110.00061). It finds dashes
  drawn as strokes by their ink. A route goes to `quarantine` when a printed time is not in the
  grid, two trips share a cell, a trip has no time or a row has no name. None is quarantined.
- **The label is what the poster prints**, not the app record, which resolves stop names, stores
  upward columns in travel order and leaves some stops out (`notInApp` in the manifest).

### Old labels against new labels

Both label sets were scored against a reference made from the crops alone: two blind
transcriptions, each by a separate Claude Code agent that saw only the images. They agreed on all
3,142 cells and stop names, so no cell needed a third look. A perfect reading of an image should
score 1.0 against its label; anything lower marks a correct reading wrong.

| Label (n = 37 routes) | perfect cell acc | perfect stop acc | (stop, time) F1, order ignored |
|---|---|---|---|
| old: app record | 0.667 | 0.538 | 0.991 |
| new: printed | **1.000** | **1.000** | **1.000** |
| new − old, mean ± SE (paired) | +0.333 ± 0.046 | +0.462 ± 0.035 | +0.009 ± 0.004 |

- The new labels are better on 33 routes and equal on 4 (H1, H2, V1, L1); never worse. Without
  V2, the largest route, the cell gain is +0.316 ± 0.044.
- The old labels have nearly the right content (F1 0.991). They lose on order: reversed upward
  columns, resolved stop names, and directions or periods that differ from the printed blocks.
  The 34 times they lack are at the four starred stops on E2, I3 and O1 and in two E4 cells.
- The new labels match the reference on every cell, so against this reference their error rate
  is 0 of 3,142. That number carries the reference's limit: both passes came from one model
  family, so an error the two share would stay hidden. A reviewer also compared 240 cells of six
  routes by eye earlier: 0 mismatches.
- That reference was not kept, so `compare` cannot be rerun without making a new one. `ocr_check`
  replaces it for times and the stops they stand at, with a reader from outside that model family:
  1,656 of 1,656 times and 236 of 236 rows.
- Per-route numbers: `label_comparison.json`. The reference stays in the gitignored
  `out/reference/`.

## Why synthetic renders, and how they can mislead

They help because 24 real crops is far too few to teach an output format, and each render comes
with a perfect label for free. Perturbing (shifting all times of a direction, reordering trips and
renumbering them) means the label can't be recalled from the stop names: the model has to read the
digits. Varying fonts, column widths, accent colours, blur, noise and a slight rotation stops it
from keying on one look.

They can mislead because the renders are cleaner and simpler than the real posters: no Japanese
second line under each stop, no arrows for first-stop-only trips, no "Arr./Dep." split cells, no
footnote stars. A model can get good at the renders and no better (or worse) at the posters. That
is why the test set is real crops only, and why synthetic accuracy is never reported as the result.

## Results (2026–27)

Same outputs, two label sets, 10 test routes ([the experiment](../../docs/experiments/2026-12-23-timetable-labels.md)):

| Reader | Old labels | Printed labels |
|---|---|---|
| A perfect reading | 0.506 | 1.000 |
| Qwen2.5-VL-3B, zero-shot | 0.000 | 0.000 |
| Qwen3-VL-4B, zero-shot | 0.466 | **0.890** (+0.424 ± 0.089, paired) |

Most of the gap is order: the app stores trips in travel order, the poster prints some upward. Turned over, Qwen3
gets 0.798 under the old labels. It reads the times well (F1 0.995) and stop names less well (0.717). For this PDF
the text layer is still better: no wrong time found in 1,656.

## Results (2025–26 data, old labels: history only)

These numbers come from the 2025–26 posters, the old app-record labels and the old metric (with
schema and validator checks), so they are not comparable with a run on the 2026–27 data. Test set: one route per unseen test line (the first route of E, N, R, T), n = 4,
because one inference takes 40-100 s on the M1 and the time box didn't allow all 10.

| Model | n | parsed | schema-valid | validator-clean | cell acc (mean) | stop acc (mean) |
|---|---|---|---|---|---|---|
| Qwen2.5-VL-3B 4-bit, zero-shot | 4 | 4 | 4 | 2 | 0.771 | 0.719 |
| + LoRA (synthetic + train crops) | - | not run: training stopped, see below | | | | |

Per route (zero-shot): E1 1.00 / 1.00, T1 1.00 / 1.00, N1 0.58 / 0.38 (4 validator errors),
R1 0.50 / 0.50 (14 validator errors). Raw outputs: `out/pred-baseline/`, scores:
`out/results-baseline.json`.

What went wrong zero-shot (read from the raw outputs):
- R1 prints the return trip as an upward arrow column (read bottom to top). The model copied the
  outward stop order and reversed the times, so every return time is descending: the validator
  flags it, and the whole return half scores 0. This is exactly the poster quirk a fine-tune on
  real crops should target.
- N1 invents times where the poster prints none (`null` in gold), e.g. `08:30` at Norikura, and
  misspells stops (`Missorano Rotary`, `Hakuba Hoppo Bus Terminal`), which the validator catches
  as unknown stops.
- An earlier run that asked for "compact on one line" JSON made the model degenerate on E1 (80
  repeated trips, unparseable). That prompt was dropped; its log is `out/baseline-compact-prompt.log`.

Fine-tune: `mlx_vlm.train` loaded (14.97 M trainable LoRA params, 0.4%) and ran 1 of 40 steps in
106.6 s while the Mac swapped hard (`vm_stat` swapouts rose by about 2.5 M pages in 3 minutes,
with other agents also running). At that rate 40 steps take about 70 minutes, so it was stopped
before the first loss report. No training loss and no fine-tuned numbers exist.

## Caveats

- The LoRA step did not finish (see Results). Next try: `--max-seq-length 1024`, smaller images
  (`MAX_SIDE` 768), the Mac otherwise idle, then re-run the same `evaluate --only e1,n1,r1,t1`.
- Tiny test set; differences of one route are noise, not signal.
- Positional matching: a dropped stop shifts every later cell, so cell accuracy is harsh.
- `cell_acc` normalises "8:05" to "08:05".
- `cell_acc` is recall over target cells: extra trips or stops the model invents are not penalised. A cell the model never wrote is wrong, even where
  the target is empty.
