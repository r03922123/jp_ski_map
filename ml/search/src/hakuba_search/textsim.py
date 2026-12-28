"""When two queries are the same question in other clothes: equal after normalising, or near-copies.

One rule for every check that keeps a blind set apart from what a model learned
(SPEC-model-registry).
"""

from collections.abc import Iterable

from hakuba_api.places.index import normalize

NEAR_COPY = 0.5  # trigram Jaccard, the limit test v5 was built with


def grams(text: str) -> frozenset[str]:
    t = f"  {' '.join(normalize(text).split())} "
    return frozenset(t[i : i + 3] for i in range(len(t) - 2))


def similarity(a: str, b: str) -> float:
    x, y = grams(a), grams(b)
    return len(x & y) / len(x | y)


def near_copies(
    queries: Iterable[str], blind: Iterable[str], limit: float = NEAR_COPY
) -> list[tuple[str, str, float]]:
    """(query, blind query, similarity) for each query that is a blind one or a near-copy of it."""
    against = [(b, normalize(b), grams(b)) for b in blind]
    out: list[tuple[str, str, float]] = []
    for q in queries:
        same, mine = normalize(q), grams(q)
        for b, b_same, b_grams in against:
            if same == b_same:
                out.append((q, b, 1.0))
                break
            shared = len(mine & b_grams)
            if shared and (score := shared / (len(mine) + len(b_grams) - shared)) >= limit:
                out.append((q, b, round(score, 3)))
                break
    return out
