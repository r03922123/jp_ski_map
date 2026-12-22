"""Hybrid search by Reciprocal Rank Fusion (RRF) of the lexical and the embedding rankings.

Production fills only empty slots with semantic hits (SPEC v1.4), so a page of five partial
name matches ("Tsugaike Kogen" → five lodgings named 栂池高原…) can never show the resort.
RRF lets both rankings vote on every slot: score(d) = sum over rankings of 1 / (k + rank).
"""

from collections.abc import Sequence

from hakuba_search.embed import Hit


def rrf(rankings: Sequence[Sequence[str]], k: float) -> list[str]:
    """Ids ordered by fused score; a tie keeps the order of first appearance."""
    score: dict[str, float] = {}
    for ranking in rankings:
        for rank, pid in enumerate(ranking, start=1):
            score[pid] = score.get(pid, 0.0) + 1.0 / (k + rank)
    return sorted(score, key=lambda pid: -score[pid])  # sorted() is stable


def fuse(
    lexical: Sequence[str], dense: Sequence[Hit], k: float, floor: float, answer_floor: float
) -> list[str]:
    """Fuse the two rankings; embedding hits below `floor` take no part. Two floors, because
    one cosine can't do both jobs: when lexical found nothing, the page stays empty unless
    the best embedding hit reaches the higher `answer_floor` (a look-alike hotel for one
    that isn't in the index is the worst answer, SPEC v1.3)."""
    if not lexical and (not dense or dense[0].score < answer_floor):
        return []
    return rrf([lexical, [h.id for h in dense if h.score >= floor]], k)
