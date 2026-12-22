# Historical ML examples

These examples illustrate earlier experiments and code at `361cb08` (November 2026).
For the shipped system and current measurements, read the [experiment summary](EXPERIMENT_SUMMARY.md).
The older examples below describe different models and datasets.

## 1 A heuristic with no ground truth was removed

Until 2026-11-26 the app showed a crowd level per resort and date: a rule with hand-set weights (day type, peak
periods, powder, a resort prior), launched after Rule #1 of Google's
[Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml) ("Don't be afraid to launch a
product without machine learning"). Rule #1 assumes the heuristic can later be measured. This one never could: no
open per-resort daily crowd data exists for Hakuba, so its tests pinned only cases its own author wrote, and one
error showed (Jigatake, prior 0, ranked quietest on every date). [ADR-0011](adr/0011-remove-crowd-estimate.md)
removed it and states the bar for a return: a grounded source plus about 20 to 50 labelled days, checked with a
rank correlation reported with its n and standard error.

## 2 A threshold belongs to one model

Semantic hits must clear a cosine threshold, chosen per model as the lowest score whose top-1 answers on the dev
split are at least 90% right ([`calibrate.py`](../ml/search/src/hakuba_search/calibrate.py)). The toy shows the
rule:

```python
# ml/search: uv run --frozen python toy.py
scores  = [0.95, 0.91, 0.88, 0.86, 0.80, 0.74, 0.70, 0.62]   # top-1 cosine per dev query
correct = [True, True, True, False, True, False, False, False]
threshold_for(scores, correct, 0.8)   # → 0.8 (4 of the 5 answers at or above it are right)
```

It matters because fine-tuning moved the scale. The base model's threshold is 0.9127 and the v1.4 fine-tune's
is 0.5387, and a guessed 0.84 on the base model gave 0.65 hit@5 that calibration took back to 0.15. bge-m3 shows the
reverse problem: its calibrated threshold keeps 1 of 55 held-out targets, while with no threshold no difference
from the fine-tune is shown (0.691 vs 0.673, +0.018 ± 0.080). Its threshold, set on a synthetic dev split that is
77% lodging names, sits above its scores on hand-written queries (v1.7).

## 3 Compare two models on the same queries

Since 2026-11-16 every comparison reports a paired difference with its standard error, as in Anthropic's
[statistical approach to model evaluations](https://www.anthropic.com/research/statistical-approach-to-model-evals).
Pairing removes the per-query difficulty that both models share:

```python
# ml/search, with mean_se and paired_diff from hakuba_search.evaluate
lex = [1, 1, 0, 0, 0, 0, 0, 1, 0, 0]   # hit@5 per query, lexical
hyb = [1, 1, 1, 0, 0, 0, 0, 1, 1, 0]   # the same 10 queries, hybrid
```

```text
lexical 0.30 ± 0.153   hybrid 0.50 ± 0.167
unpaired diff +0.20 ± 0.226
paired diff   +0.20 ± 0.133
```

The same +0.20 is 0.9 standard errors unpaired and 1.5 paired. The repo still calls 1.4 standard errors "not
established" (v1.6), because 55 queries cannot separate a 2-query gain from noise.

## 4 Test sets are written first and banned from training

The first fine-tune had 13 of the 40 hard queries word for word in its training pairs. Since then
`synth.held_out()` removes the queries of both hand-written `ml/search` sets (95) from training and calibration, and
[`heldout_v2.json`](../ml/search/evals/heldout_v2.json) was committed (b036e92) before any semantic result on it.
Both sets have now been seen while tuning, so the rule from here is that these sets cannot support another blind comparison.
