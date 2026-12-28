# ADR-0013: Grade the agent on the outcome and five trajectory invariants

## Status

Asked for by the owner on 2026-12-27. Supersedes the L2 rules of [ADR-0012](0012-agent-eval-l2-l3-only.md); its L3 judge stays.

## Date

2026-12-27

## Context

L2 failed a run for how it worked: a call too many, a repeated call, tool precision under 0.8. None of
those makes an answer wrong. And it could not see the failure that hurts a skier, an answer with a bus
time or snow depth no tool gave: ADR-0012 left that to the judge, which CI doesn't run.

ADR-0012 dropped the rules on the answer's text because they failed correct answers. In the 2026-12-09
runs 9 failed and 8 of those were right ([report](../experiments/2026-12-09-agent-pass-k.md)).

## Decision

(Since 2026-12-27 a sixth, `route`, checks runs from a server that routes: SPEC-agent-tools, "Intent routing".)

A run passes when its outcome is right (L3, against `check`) and it breaks none of five invariants
(L2, `services/mcp/evals/invariants.py`):

1. **snow:** a cited depth is one `snow_conditions` or `rank_resorts` returned, for the resort it is
   given for; a model figure only if the answer calls it an estimate.
2. **near:** a "nearest" question gives a tool the place to measure from.
3. **bus_times:** a time is one a tool returned for that service date; another day's time comes with
   its date.
4. **gap:** when a tool gave nothing, the answer says so and names nothing no tool returned.
5. **tools:** the tools called are allowed for the question and include the necessary ones.

Each reports `ok`, `violated` or `n/a` with its evidence. An unfinished run, an empty answer and a
leaked secret still fail. Call counts, repeats, precision, tokens, cost and seconds are reported and
fail nothing.

Every report gives accurate / error / abstention and a score where an error costs a point and an
abstention nothing. pass^k is refused without them.

## Why this is not the old L1 again

The old rules failed any time not in the tool output, in one spelling. These read full-width colons,
"8時半", "3 pm" and "下午3點", and leave alone the question's own times, snow measurement times,
search windows ("after 18:00") and arithmetic on tool minutes. The 9 old failures are a fixture: the 8
correct runs pass, and each fails again once a time is invented.

## Alternatives considered

- **The judge alone.** CI has no judge, and an invented 09:13 is a fact to look up, not an opinion.
- **Keep the precision bar and lower it.** Any bar on calls fails some right answer.

## Consequences

- An answer can break an invariant and still be right: a time worked out with no walk or ride minutes
  in sight, or a place named from general knowledge after a failed search. Read the evidence before
  calling it an agent error.
- `gap` and the estimate rule read words, in English, Japanese and Chinese only.
- Without a judge the outcome is not graded, and the report says so.
- Pass rates before this change are not comparable. The saved runs must be graded again before any
  rate is quoted.
