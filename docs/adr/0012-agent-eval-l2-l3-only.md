# ADR-0012: Grade the agent eval with L2 and an L3 judge only

## Status

Asked for by the owner on 2026-12-10; carried out the same day. Replaces the "kept the scorer as is
(regex plus required tools)" decision in [SPEC-agent-tools.md](../specs/SPEC-agent-tools.md), Eval v4.

Its L2 rules were superseded on 2026-12-27 by [ADR-0013](0013-agent-eval-invariants.md); the L3 judge stays.

## Date

2026-12-10

## Context

The agent eval had three rule layers on the answer's text: a per-question answer regex, and L1, which
failed any HH:MM time in the answer that was not in the tool output. On the 2026-12-10 run both failed
correct answers:

- **Regex: 11 of 41 failed, all correct.** The 2026-27 timetable was published, so the pinned times
  were last season's. Every timetable change meant rewriting regexes, their positives and negatives.
- **L1: 11 of 41 failed, none invented.** It flagged times the agent wrote from the question
  ("8時半" written as 08:30), simple arithmetic (leave 08:30, walk 12 min, 08:42) and search windows
  ("18:00以降"). Each fix (a parser for clock words) left the next class of false alarm.

Both layers judged wording, and wording varies by language and phrasing. The L3 judge already ran,
but its rubric checked only tone (caveat, actionable, direct), never whether the answer was right.

## Decision

1. The eval keeps two layers. A question passes when L2 passes and, when the judge runs, L3 passes.
   - **L2 (deterministic, runs in CI):** the required tools were called, no tool error was left
     unrecovered, no call loops, at most 8 steps, and the answer leaks no secret. It never reads the
     answer's wording.
   - **L3 (LLM judge, before a release, `--judge`):** compares the answer with the question's
     expected answer (`check`) and with the tool output: R1_CORRECT, R2_GROUNDED (numbers come from
     the question or the tools, or simple arithmetic on them), R3_USEFUL.
2. L1, `answer_regex`, `regex_why`, `positive`, `negatives` and `more_positives` are deleted. `check`
   becomes the expected answer, written from the production tool output.
3. The secret-leak check moves from L1 to L2, so it still runs in CI.

## Alternatives considered

- **Keep fixing the regexes and L1.** Each timetable or wording change needs another rule, and each
  rule has its own false alarms.
- **L3 only.** CI has no judge (no paid API), so nothing would check the trajectory on a PR.

## Consequences

- CI checks the trajectory only. A wrong answer with the right tool calls passes CI; only an L3 run
  catches it.
- The pass rate now depends on the judge. Until the judge is calibrated against human labels
  (`--human-labels`, agreement ≥ 85%, κ ≥ 0.70), an L3 pass rate is a signal to read with its
  transcripts, not a release gate.
- Runs before 2026-12-10 were scored by regex and are not comparable with L2 + L3 runs.
