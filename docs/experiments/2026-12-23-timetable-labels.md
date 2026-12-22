# Experiment: do wrong labels change what we believe about a timetable model?

Date: 2026-12-23. Local only, $0: Apple M1 16 GB, open weights, no hosted model.

**Status: done. The protocol below was committed (`5ab4c6c`) before any model ran on the 2026–27 crops.**

## Conclusion

1. **The old labels understate a transcription of the poster by about half.** Qwen3-VL-4B scores 0.466 under
   them and 0.890 under the printed labels: +0.424 ± 0.089 on the same 10 outputs.
2. **Most of the gap is column order, not wrong facts.** The app stores trips in travel order; the poster prints
   some of them upward. A perfect reading scores 0.506 under the old labels, and 0.887 once its upward columns
   are turned over. Qwen3 goes from 0.466 to 0.798 the same way. The rest is stops the app leaves out or renames.
3. **It does not change which model to pick here.** Qwen3 wins under both. Qwen2.5 scores 0 under both, so this
   pair can't show whether the labels could change a closer choice.
4. **For this PDF, no model is needed.** Its text layer gives all 1,656 times, and a reader of the pixels (macOS
   Vision) finds every one, beside the right stop. A model is worth its errors only where a poster is an image.

## Question

The app's timetable records were the labels for a vision model that reads bus posters. They hold
the right times in the wrong places: upward columns are reversed and stops are renamed. If the
same model output is scored against those labels and against what the poster prints, how far apart
are the two scores, and does the choice between two models change?

## Protocol

| Item | Choice |
|---|---|
| Data | the 10 test routes of `printed_manifest.json` (lines E, N, R, T; not in the training split) |
| Models | Qwen2.5-VL-3B (the earlier baseline) and Qwen3-VL-4B (used by the offline draft tool), both 4-bit MLX, zero-shot |
| Prompt | `prompt_for` as committed; temperature 0, one run, at most 1,500 new tokens; nothing is tuned |
| Metric | `cell_acc`: time cells right by position, over all label cells; unparseable output scores 0 |
| Main result | new − old `cell_acc` on the same output, mean over routes ± paired standard error |
| Second result | Qwen3 − Qwen2.5 under each label: does the sign or the size change? |
| Ceiling | a perfect reading scored against the old labels |
| Old labels' benefit of the doubt | where a route has several app records, the best-scoring one counts |

All 10 routes are reported, whatever the result. The test lines count as used after this run.

## Results

`cell_acc`, mean over the 10 test routes; differences are paired, ± one standard error.

| Reader | Old labels | Printed labels | New − old | Old labels, upward columns turned | Times read, place ignored (F1) | Stop names |
|---|---|---|---|---|---|---|
| A perfect reading | 0.506 | 1.000 | +0.494 ± 0.065 | 0.887 | 1.000 | 1.000 |
| Qwen2.5-VL-3B | 0.000 | 0.000 | 0 | 0.000 | 0.651 | 0.442 |
| Qwen3-VL-4B | 0.466 | **0.890** | **+0.424 ± 0.089** (8 routes up, 2 equal) | 0.798 | 0.995 | 0.717 |

- `cell_acc` ignores stop names. With 0.717 of them right ("Momonoki" for "Mominoki"), Qwen3's draft still needs a
  person or a list of known stops.
- The "turned" and "times read" columns were added after the first run, to explain it. They decide nothing.
- The prompt asks for the printed order, "even where an arrow points up". The old labels never claimed that order,
  which is why the turned column is here.

### What the models got wrong (read from the raw outputs)

- **Qwen3-VL-4B, layout: N1 and T2 (0.50 each).** It reads every time, but merges two blocks of trips into one.
  In N1 it also puts the return trip's 15:30 at the end of outbound trip 2: a false arrival that looks right.
- **Qwen3-VL-4B, invention: E4 (0.896).** Where the poster prints dashes for trip 2 of the return block, it writes
  `15:20` three times. It also keeps one time of the cells that print two. Errors like these are why a person
  still reviews every draft.
- **Qwen2.5-VL-3B: 0 on all ten, partly a format failure.** It fills cells with pairs: 79 repeat one time
  (`8:15/8:15`) and 69 join two (`07:55/09:40`). The prompt allows a pair for cells that print two times, which may
  have invited it. The prompt was fixed before the run and not tuned after. The 0.771 in the README is from other
  posters, labels and prompt, and does not compare.

## Are the printed labels right?

`printed.py` reads the PDF's text layer. `ocr_check.py` compares that with macOS Vision, which sees only pixels.

| Check | Result |
|---|---|
| Label times that Vision also reads | 1,656 of 1,656 |
| Label rows read in the same order | 236 of 238 |
| Times standing in their own label column, in those rows | 1,648 of 1,648 |
| Rows with their own stop name beside them | 236 of 236 |
| Times Vision reads that no label has | 1 (`01:20` on V2; every V2 label time was also found) |

The 2 other rows are the "Arr. / Dep." lines of one E4 cell, too close together for the row grouping.

**Can the check fail?** Labels were broken on purpose, one change at a time:

| Damage | Caught |
|---|---|
| A table turned upside down (the old labels' main fault) | 41 of 41 |
| Times of two neighbouring rows swapped | 210 of 211 |
| Two neighbouring stop names swapped | 211 of 275; a row without times has nothing to compare |

The first version caught none of these three. A fresh review found that, and the stop-name check was added.

- **Error bound:** 0 of 1,656 times are missing from the poster, so that error rate is below about 0.2% (95%, rule of
  three; it treats times as independent, which they are not quite). It covers the digits only.
- **Not checked:** which block a trip belongs to, a dash against a blank, and stops without any time.
- Vision reads the crops that `printed.py` cut, so a table row outside the crop would be hidden from both.
- The tile margin that drops times cut by a tile's edge was added after the first look. It uses geometry only.

## Limits

- n = 10 routes on 4 lines of one operator and one poster style. Routes of one line look alike, so the real
  uncertainty is larger: averaged by line first (n = 4), the gain is 0.347 ± 0.128.
- The test lines were not fully fresh. E1, N1, R1 and T1 of 2025–26 were scored earlier, and R1's upward column
  was a known failure when the prompt got its line about arrows. Both models are zero-shot, so nothing was trained
  on them, but the prompt was written knowing that error.
- One prompt, one run at temperature 0. A second run after a package upgrade (transformers 5.22.2 → 5.25.0) gave the
  same text on all 20 outputs, so this is repeatable, not proof for other prompts.
- `cell_acc` counts by position: a merged block costs half a route even when every digit is right.
- The test lines are now used. A next prompt or fine-tune must be tuned on line I and the training routes.

## Reproduce

The PDF is the operator's (`data/bus/sources.json` has its address and SHA-256) and is not in the repo.

```sh
cd ml/timetable_vlm && uvx --from 'uv==0.9.30' uv sync --python 3.12 --extra mlx
uv run python -m timetable_vlm.printed <26-27-New-Timetable_v2.pdf>
swiftc -O tools/ocr.swift -o out/ocr && uv run python -m timetable_vlm.ocr_check
uv run python -m timetable_vlm.evaluate --tag qwen2.5-vl-3b
uv run python -m timetable_vlm.evaluate --tag qwen3-vl-4b --model mlx-community/Qwen3-VL-4B-Instruct-4bit
uv run python -m timetable_vlm.label_effect qwen2.5-vl-3b qwen3-vl-4b
```

About 8 minutes of model time on the M1. Weights: Qwen2.5 `46d4cf06`, Qwen3 `2fd8dacb`.
