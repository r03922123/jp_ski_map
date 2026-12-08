# Experiment: exact search and HNSW search

Date: 2026-12-09. Language: simplified English, in the style of ASD-STE100.

## Conclusion

1. **Keep exact search.** For our 1,015 places, HNSW is approximately 2 times slower and loses 1 of 24 correct results.
2. **If we use HNSW in the future, increase `efConstruction` first.** In the ablation study, this setting gave the largest increase in recall.
3. **Test HNSW with real query texts.** A test with place texts as queries gives a result that is too good.

## The two methods

```mermaid
flowchart LR
  q["User query"] --> v["Query vector"]
  v --> e["EXACT<br/>Compare with all places"]
  v --> h["HNSW<br/>Follow links between similar places"]
  e --> r1["The true top 10"]
  h --> r2["An approximate top 10"]
  r1 --> m{"How many are<br/>the same?"}
  r2 --> m
  m --> rec["recall@10"]
  classDef good fill:#d7f0dd,stroke:#2e7d32,color:#000
  classDef approx fill:#fde7c8,stroke:#b26a00,color:#000
  class e,r1 good
  class h,r2 approx
```

Exact search examines each place, so it finds all the nearest places. HNSW examines only some places, so it can miss some of them.

| Term | Meaning |
|---|---|
| Vector | A list of numbers that shows the meaning of a text |
| recall@10 | The part of the exact top 10 that HNSW also finds. Larger is better. |
| hit@5 | A correct place is in the first 5 results |
| p95 time | 95% of the searches are faster than this time |
| `M` | The number of links that HNSW makes for each place |
| `efConstruction` | The number of candidates that HNSW examines when it makes the links |
| `efSearch` | The number of candidates that HNSW examines when a user searches |

## Part 1: Which method is better?

| Places | recall@10 of HNSW | hit@5: exact → HNSW | p95 time: exact → HNSW |
|---|---|---|---|
| **1,015 (Hakuba)** | 99.5% ± 0.1 | 24 → 23 of 52 | **0.040 → 0.085 ms** |
| 10,000 | 98.1% ± 0.2 | 22 → 21 of 52 | 0.42 → 0.35 ms (a tie: the order changes between runs) |
| 62,513 (all of Japan) | 91.1% ± 0.5 | 20 → 15 of 52 | 2.74 → 0.82 ms |

HNSW is faster only when there are many places. The ± value is one standard error.

## Part 2: Ablation study

**Question:** Why does HNSW have low recall with 62,513 places?

**Method:** Start with one base configuration. Change one item. Measure the recall again.

```mermaid
flowchart TD
  b["BASE: 89.4%<br/>M 16<br/>efConstruction 100<br/>efSearch 320"]
  b --> a1["Use L2 distance<br/>89.5%"]
  b --> a2["Change the order of the places<br/>86.1%"]
  b --> a3["Remove duplicate vectors<br/>88.1%"]
  b --> a4["M 48<br/>90.6%"]
  b --> a5["efConstruction<br/>500<br/>96.4%"]
  a4 --> a6["M 48 and efConstruction 500<br/>98.0%"]
  a5 --> a6
  classDef base fill:#e3e3e3,stroke:#666,color:#000
  classDef same fill:#fff,stroke:#999,color:#000
  classDef bad fill:#f9d6d5,stroke:#b71c1c,color:#000
  classDef good fill:#d7f0dd,stroke:#2e7d32,color:#000
  class b base
  class a1,a3,a4 same
  class a2 bad
  class a5,a6 good
```

Grey is the base. White is no clear change. Red is a decrease. Green is a large increase. Each value is recall@10.

| Change | recall@10 | Difference from base (points) | Time to build | Result |
|---|---|---|---|---|
| Base | 89.4% | – | 11 s | – |
| L2 distance | 89.5% | 0.0 ± 0.1 | 11 s | No change |
| `M` 32 | 89.4% | 0.0 ± 0.8 | 12 s | No change |
| Remove duplicate vectors | 88.1% | −1.3 ± 0.8 | 11 s | Not clear |
| `M` 48 | 90.6% | +1.2 ± 0.8 | 14 s | Not clear |
| Change the order of the places | 86.1% | **−3.3 ± 0.9** | 11 s | Decrease |
| `efConstruction` 500 | 96.4% | **+6.9 ± 0.7** | 54 s | Large increase |
| `M` 48 and `efConstruction` 500 | 98.0% | **+8.5 ± 0.7** | 65 s | Largest increase |

**What the results show**

- `efConstruction` is the most important setting. But the build is 5 times slower.
- The order of the places changes the result by 3 points. Thus, do not trust a difference of 1 to 3 points from one build.
- No configuration got to our target of 99%.

## Part 3: The type of query is important

| Query | recall@10, efSearch 40 | recall@10, efSearch 320 |
|---|---|---|
| Text that a user can type | 64.5% ± 1.4 | 89.4% ± 0.7 |
| Text of a place in the index | **96.2% ± 0.4** | **98.4% ± 0.3** |

**Probable cause:** HNSW connects places to similar places. But user queries are farther from the places. The mean similarity between two places is 0.90. The mean similarity between a query and a place is 0.80. We did not prove this cause.

## Limits

- We used one model (`multilingual-e5-small`), one library (FAISS), and one Mac.
- The 500 queries in Parts 2 and 3 are synthetic. They are the queries that we used to adjust `efSearch` in Part 1.
- We built each HNSW configuration one time. The ± values do not include the differences between builds.
- We did Parts 2 and 3 after we saw the results of Part 1. Use them to find ideas, not as final proof.

## How to do the experiment again

In `ml/search`:

```bash
uv run --with duckdb python -m hakuba_search.ann_corpus      # collect the data, 2 minutes
uv run --with faiss-cpu python -m hakuba_search.ann_bench    # Part 1
uv run --with faiss-cpu python -m hakuba_search.ann_ablation # Parts 2 and 3, 4 minutes
```

The plan and the decision rule are in [SPEC-place-search.md](../specs/SPEC-place-search.md), v1.10.
