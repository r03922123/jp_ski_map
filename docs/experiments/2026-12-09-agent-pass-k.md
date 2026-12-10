# Experiment: one run per question and three runs per question (pass^k)

Date: 2026-12-09. Language: simplified English, in the style of ASD-STE100.

Note (2026-12-10): this experiment used the old graders (answer regex and L1). ADR-0012 removed them, partly because of the false alarms found here. `trials.py` now grades each run with L2, and with L3 when `--judge` is given.

## Conclusion

1. **Run each held-out question 3 times and report pass^3.** One run gave 31/35 to 33/35. The result changed by 2 questions from run to run, so a 1-question change in one run is not a real change.
2. **Most failures came from the graders, not from the agent.** Of the 9 failed runs, 8 had a correct answer when we read it. 1 is not clear.
3. **Fix the graders before you use pass^3 as a gate.** With the graders of today, pass^3 measures grader error more than agent error.

## Method

| Item | Value |
|---|---|
| Questions | `services/mcp/evals/trip_questions_heldout.json`, 35 questions (en, ja, zh) |
| Agent | `claude -p`, CLI default model, the hakuba MCP tools only (`run_eval.py --runner claude`) |
| API | the deployed API |
| Trials | 3 independent runs of all 35 questions, from a clean state (new temp folder, no session) |
| Grader A (current) | `score()`: the required tools are called and the answer regex matches |
| Grader B (L1) | `grade_l1()`: no time in the answer that is not in a tool output |
| Grader C (L2) | `grade_l2()`: tool-path check, here as a warning only |
| Metrics | pass@1 (mean of all runs), pass^3 (all 3 runs pass, tau-bench), pass@3 (one run passes), flaky questions |
| Grading code | `services/mcp/evals/trials.py`, tested in `tests/test_trials.py` |
| Cost | $0 billed (Claude Code subscription). Reported API-equivalent cost: $5.13 for 105 runs |

## Results

| Method | Metric | Value |
|---|---|---|
| Current: 1 run | pass rate, run 1 | 32/35 = 0.914 (95% Wilson 0.78–0.97) |
| Current: 1 run | pass rate, runs 1, 2, 3 | 0.914, 0.886, 0.943 |
| 3 runs | pass@1 | 0.914 ± 0.037 SE (SE over questions) |
| 3 runs | pass^3 | 0.829 (29/35) |
| 3 runs | pass@3 | 0.971 (34/35) |
| 3 runs | flaky questions | 5/35 |
| 3 runs | L1 pass^3 | 0.800 |
| 3 runs | L2 warnings | 0/105 runs |

## What we found when we read the failed runs

| Question | Runs | Cause | Agent wrong? |
|---|---|---|---|
| ho-no-shiga-bus | F F F | The agent says Shiga Kogen is not covered (correct). Then it gives the Hakuba shuttle times as a reference. `must_not` rejects all times. | No: the check is too strict |
| ho-bus-arrive-by | F F P | Run 1: `：08:21` (full-width colon) does not match `<08:21>`. Run 2: a table row "最晚的一班 \| 08:08 ❌" matches `must_not`. | No |
| ho-plan-echoland-goryu | F P P | `最早一班：08:21`: full-width colon | No |
| ho-bus-iwatake-goryu | P P F | `出発：13:42`: full-width colon | No |
| ho-no-izakaya | P F P | Correct refusal, but the text between "情報" and "ません" is longer than the 20 characters that the regex permits | No |
| ho-bus-untimed-tsugaike-47 | P F P | "reaching Hakuba Goryu at 17:47" matches `must_not`. The question asks about Hakuba47, not Goryu. | Not clear |

The full-width colon bug is in `facts_regex()` in `run_eval.py`: the lookbehind `(?<![\d.:：])` rejects a time that comes after `：`. That is 3 of the 9 failed runs.

All 16 L1 failures are also false alarms. The flagged times come from the question ("3pm", "12時半", "4:30pm"), from simple arithmetic (leave at 8:00 and walk 6 minutes, so 08:06), or from the time of the snow data.

## Limits

- n = 35 questions and k = 3. pass^3 for one question is 0 or 1, so it is a rough number.
- One person read the failed runs. Nobody did an independent review.
- The held-out set is locked. We did not change a grader after we saw these results. A grader fix needs its own change and a new run.
