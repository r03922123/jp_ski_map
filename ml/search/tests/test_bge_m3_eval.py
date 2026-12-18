from hakuba_search.bge_m3_eval import Cached, counts, hybrid_body, pick, sparse_score
from hakuba_search.embed import Hit

CASES = [{"q": "a"}, {"q": "b"}, {"q": "x", "absent": True}]


class _Sorted:
    """Sorts, then filters, like Embedder and HybridSearcher."""

    def __init__(self, hits: list[Hit]) -> None:
        self._hits = sorted(hits, key=lambda h: -h.score)

    def search(self, query: str, k: int, min_score: float = 0.0) -> list[Hit]:
        return [h for h in self._hits[:k] if h.score >= min_score]


def test_sparse_score_adds_the_products_of_shared_tokens_only() -> None:
    assert sparse_score({1: 0.5, 2: 0.2}, {1: 0.4, 3: 0.9}) == 0.2
    assert sparse_score({}, {1: 1.0}) == 0.0


def test_cached_threshold_gives_what_a_search_at_that_threshold_gives() -> None:
    hits = [Hit("a", 0.9), Hit("b", 0.6), Hit("c", 0.4), Hit("d", 0.2)]
    s = _Sorted(hits)
    cached = Cached(s)
    for t in (0.0, 0.3, 0.5, 0.95):
        for k in (1, 2, 5):
            assert cached.at(t)("q", k) == [h.id for h in s.search("q", k, t)]


def test_pick_takes_the_best_hit5_that_keeps_the_absent_floor() -> None:
    # 0.1: 2 hits, but answers the absent case; 0.5: 1 hit, keeps it; 0.9: 1 hit too
    grid = [(0.1, [True, True, False]), (0.5, [True, False, True]), (0.9, [False, True, True])]
    assert counts(grid[0][1], CASES) == (2, 0)
    assert pick(grid, CASES, floor=1, key=lambda t: t) == 0.9  # tie → the higher threshold
    assert pick(grid, CASES, floor=1, key=lambda t: -t) == 0.5
    assert pick([(0.1, [True, True, False])], CASES, floor=1, key=lambda t: t) is None


def test_hybrid_body_normalizes_the_text_and_names_the_embedder() -> None:
    body = hybrid_body("ホテル", [0.1], 0.4, 5)
    assert body["q"] == "ほてる"
    assert body["hybrid"] == {"embedder": "bge", "semanticRatio": 0.4}
    assert body["vector"] == [0.1] and body["showRankingScore"]
