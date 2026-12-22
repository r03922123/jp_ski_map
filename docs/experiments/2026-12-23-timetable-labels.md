# Experiment: do wrong labels change what we believe about a timetable model?

Date: 2026-12-23. Local only, $0: Apple M1 16 GB, open weights, no hosted model.

**Status: protocol. Written and committed before any model ran on the 2026–27 crops.**

## Question

The app's timetable records were the labels for a vision model that reads bus posters. They hold
the right times in the wrong places: upward columns are reversed and stops are renamed. If the
same model output is scored against those labels and against what the poster prints, how far apart
are the two scores, and does the choice between two models change?

## Protocol

| Item | Choice |
|---|---|
| Data | the 10 test routes of `printed_manifest.json` (lines E, N, R, T; never used for training or tuning) |
| Models | Qwen2.5-VL-3B (the earlier baseline) and Qwen3-VL-4B (used by the offline draft tool), both 4-bit MLX, zero-shot |
| Prompt | `prompt_for` as committed; temperature 0, one run, at most 1,500 new tokens; nothing is tuned |
| Metric | `cell_acc`: time cells right by position, over all label cells; unparseable output scores 0 |
| Main result | new − old `cell_acc` on the same output, mean over routes ± paired standard error |
| Second result | Qwen3 − Qwen2.5 under each label: does the sign or the size change? |
| Ceiling | a perfect reading scored against the old labels |
| Old labels' benefit of the doubt | where a route has several app records, the best-scoring one counts |

All 10 routes are reported, whatever the result. The test lines count as used after this run.
