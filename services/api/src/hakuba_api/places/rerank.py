"""Stage-2 reranker, out-of-scope NIL guard, and abstention gate for hybrid place suggestions."""

import math
from collections.abc import Sequence

from hakuba_api.common.geo import Coord, km
from hakuba_api.places.index import (
    GENERIC,
    Kind,
    distinctive,
    fits_lodging_words,
    names_a_place,
    normalize,
)

# Minimum Stage-2 score required for semantic-only candidates to survive abstention.
MIN_RERANK_SCORE = 0.20
# Cross-lingual semantic hits at or above this calibrated cosine bypass the word-overlap veto.
HIGH_CONFIDENCE_SEMANTIC = 0.92

_PROMINENCE: dict[Kind, float] = {
    "resort": 1.0,
    "stop": 0.7,
    "lodging": 0.6,
    "place": 0.4,
}

# Well-known non-Hakuba ski regions: queries naming them (without "hakuba") are NIL/OOS.
_NON_HAKUBA_REGIONS = (
    "niseko",
    "二世谷",
    "ニセコ",
    "nozawa",
    "野澤",
    "野沢",
    "shiga kogen",
    "志賀高原",
    "zao",
    "藏王",
    "蔵王",
    "myoko",
    "妙高",
    "rusutsu",
    "留壽都",
    "留寿都",
    "furano",
    "富良野",
    "tomamu",
    "トマム",
    "madarao",
    "斑尾",
    "appi",
    "安比",
    "naeba",
    "苗場",
)


def is_out_of_scope(query: str) -> bool:
    """True when the query explicitly targets a ski region outside Hakuba Valley."""
    norm = normalize(query)
    if "hakuba" in norm or "白馬" in norm or "白马" in norm:
        return False
    return any(region in norm for region in _NON_HAKUBA_REGIONS)


def distinctive_iou(query: str, names: Sequence[str]) -> float:
    """Jaccard overlap on normalized distinctive tokens (excluding GENERIC words)."""
    q_tokens = set(distinctive(normalize(query).split()))
    n_tokens = {
        tok for name in names for tok in distinctive(normalize(name).split()) if tok not in GENERIC
    }
    if not q_tokens or not n_tokens:
        return 0.0
    return len(q_tokens & n_tokens) / len(q_tokens | n_tokens)


def geo_decay(coord: Coord, near: Coord, scale_km: float = 5.0) -> float:
    """Exponential proximity decay in (0, 1]."""
    return math.exp(-km(coord, near) / scale_km)


def prominence_prior(kind: Kind) -> float:
    """Static prior by place kind."""
    return _PROMINENCE.get(kind, 0.4)


def rerank_score(
    *,
    lexical_norm: float,
    semantic_score: float,
    iou: float,
    geo: float,
    prominence: float,
) -> float:
    """Linear Stage-2 fusion score in [0, 1]."""
    return 0.45 * lexical_norm + 0.30 * semantic_score + 0.15 * iou + 0.05 * geo + 0.05 * prominence


def passes_abstention_gate(
    *,
    query: str,
    kind: Kind,
    names: Sequence[str],
    lexical_norm: float,
    semantic_score: float,
    score: float,
) -> bool:
    """Decide whether a candidate is reliable enough to show (prevents absent-hotel false hits)."""
    if lexical_norm > 0.0:
        return True
    if not fits_lodging_words(query, kind, list(names)):
        return False
    if kind in ("lodging", "stop"):
        has_overlap = names_a_place(query, " ".join(names))
        if not has_overlap and semantic_score < HIGH_CONFIDENCE_SEMANTIC:
            return False
    return score >= MIN_RERANK_SCORE
