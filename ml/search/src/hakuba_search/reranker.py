"""Two-stage retrieval: Bi-Encoder recall + Multilingual Cross-Encoder reranking + Platt scaling."""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

import numpy as np
from hakuba_api.places.index import Entry

from hakuba_search.embed import Hit, device, entry_text

DEFAULT_CROSS_MODEL = "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"


class BiEncoder(Protocol):
    def search(self, query: str, k: int, min_score: float = 0.0) -> list[Hit]: ...


class CrossScorer(Protocol):
    def predict(self, pairs: list[tuple[str, str]]) -> Sequence[float]: ...


@dataclass(frozen=True)
class PlattCalibrator:
    """Logistic calibration mapping raw Cross-Encoder logits to P(match) in (0, 1)."""

    a: float
    b: float

    def prob(self, logit: float) -> float:
        z = max(-40.0, min(40.0, self.a * logit + self.b))
        return 1.0 / (1.0 + math.exp(-z))


# fitted on eval_dev for DEFAULT_CROSS_MODEL (SPEC-place-search v1.9)
DEFAULT_PLATT = PlattCalibrator(0.224, -2.545)


def fit_platt(
    logits: Sequence[float],
    labels: Sequence[bool],
    *,
    l2: float = 1e-2,
    steps: int = 300,
    lr: float = 0.1,
) -> PlattCalibrator:
    """Fit Platt parameters (a, b) via regularized logistic regression on dev logits."""
    x = np.asarray(logits, dtype=np.float64)
    y = np.asarray([1.0 if lbl else 0.0 for lbl in labels], dtype=np.float64)
    a, b = 1.0, 0.0
    n = max(len(x), 1)
    for _ in range(steps):
        z = np.clip(a * x + b, -40.0, 40.0)
        p = 1.0 / (1.0 + np.exp(-z))
        err = p - y
        grad_a = float(np.dot(err, x) / n + l2 * a)
        grad_b = float(np.mean(err) + l2 * b)
        a = max(1e-3, a - lr * grad_a)
        b -= lr * grad_b
    return PlattCalibrator(float(a), float(b))


class CrossEncoderWrapper:
    """Thin wrapper around sentence_transformers.CrossEncoder."""

    def __init__(self, model_name: str = DEFAULT_CROSS_MODEL) -> None:
        from sentence_transformers import CrossEncoder

        self._model = CrossEncoder(model_name, device=device())

    def predict(self, pairs: list[tuple[str, str]]) -> list[float]:
        scores = self._model.predict(pairs, convert_to_numpy=True)
        return [float(s) for s in scores]


class HybridSearcher:
    """Bi-Encoder candidate recall followed by Cross-Encoder reranking and probability gating."""

    def __init__(
        self,
        entries: list[Entry],
        embedder: BiEncoder,
        cross: CrossScorer,
        calibrator: PlattCalibrator | None = None,
        recall_k: int = 15,
    ) -> None:
        self._texts = {e.id: entry_text(e) for e in entries}
        self._embedder = embedder
        self._cross = cross
        self._calibrator = calibrator or PlattCalibrator(1.0, 0.0)
        self._recall_k = recall_k

    def search(self, query: str, k: int, min_prob: float = 0.5) -> list[Hit]:
        candidates = self._embedder.search(query, max(self._recall_k, k), min_score=0.0)
        pairs = [(query, self._texts[h.id]) for h in candidates if h.id in self._texts]
        ids = [h.id for h in candidates if h.id in self._texts]
        if not pairs:
            return []
        logits = self._cross.predict(pairs)
        scored = [
            Hit(eid, self._calibrator.prob(float(logit)))
            for eid, logit in zip(ids, logits, strict=True)
        ]
        scored = [h for h in scored if h.score >= min_prob]
        scored.sort(key=lambda h: h.score, reverse=True)
        return scored[:k]
