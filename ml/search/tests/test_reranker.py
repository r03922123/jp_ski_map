import math

import pytest
from fastapi.testclient import TestClient
from hakuba_api.common.geo import Coord
from hakuba_api.places.index import Entry

from hakuba_search import server
from hakuba_search.embed import Hit
from hakuba_search.reranker import HybridSearcher, PlattCalibrator, fit_platt


class _FakeEmbedder:
    ids = ["tokyu", "highland"]

    def __init__(self, hits: list[Hit]) -> None:
        self._hits = hits

    def search(self, query: str, k: int, min_score: float = 0.0) -> list[Hit]:
        return [h for h in self._hits if h.score >= min_score][:k]


class _FakeCross:
    def __init__(self, scores: dict[str, float]) -> None:
        self._scores = scores

    def predict(self, pairs: list[tuple[str, str]]) -> list[float]:
        return [self._scores.get(doc, -5.0) for _, doc in pairs]


def _entry(eid: str, name: str) -> Entry:
    return Entry(
        id=eid,
        kind="lodging",
        name=name,
        name_ja=None,
        aliases=[],
        coord=Coord(lat=36.70, lng=137.86),
        detail="Hotel",
    )


def test_platt_calibrator_maps_logits_monotonically_to_probabilities() -> None:
    cal = fit_platt([-4.0, -3.0, -2.0, 2.0, 3.0, 4.0], [False, False, False, True, True, True])
    low_p = cal.prob(-3.0)
    high_p = cal.prob(3.0)
    assert 0.0 < low_p < 0.25
    assert 0.75 < high_p < 1.0
    assert math.isclose(PlattCalibrator(1.0, 0.0).prob(0.0), 0.5)


def test_hybrid_searcher_reranks_and_abstains_below_min_prob() -> None:
    e_tokyu = _entry("tokyu", "Hakuba Tokyu Hotel")
    e_highland = _entry("highland", "Hakuba Highland Hotel")
    # Bi-encoder ranks Tokyu slightly higher (score crowding), but Cross-Encoder separates them.
    emb = _FakeEmbedder([Hit("tokyu", 0.88), Hit("highland", 0.86)])
    cross = _FakeCross(
        {
            "Hakuba Tokyu Hotel | Hotel": -3.5,
            "Hakuba Highland Hotel | Hotel": 3.5,
        }
    )
    searcher = HybridSearcher(
        entries=[e_tokyu, e_highland],
        embedder=emb,
        cross=cross,
        calibrator=PlattCalibrator(1.0, 0.0),
    )

    hits = searcher.search("白馬高地飯店", k=5, min_prob=0.5)
    assert [h.id for h in hits] == ["highland"]
    assert hits[0].score > 0.9

    # Absent query: Cross-Encoder gives low logits to everything → abstained
    absent_cross = _FakeCross(
        {
            "Hakuba Tokyu Hotel | Hotel": -4.0,
            "Hakuba Highland Hotel | Hotel": -3.0,
        }
    )
    absent_searcher = HybridSearcher(
        entries=[e_tokyu, e_highland],
        embedder=emb,
        cross=absent_cross,
        calibrator=PlattCalibrator(1.0, 0.0),
    )
    assert absent_searcher.search("Hakuba Secret Villa", k=5, min_prob=0.5) == []


def test_server_uses_hybrid_searcher_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    e_highland = _entry("highland", "Hakuba Highland Hotel")
    emb = _FakeEmbedder([Hit("highland", 0.86)])
    cross = _FakeCross({"Hakuba Highland Hotel | Hotel": 3.5})
    hs = HybridSearcher([e_highland], emb, cross, PlattCalibrator(1.0, 0.0))
    monkeypatch.setattr(server, "searcher", lambda: hs)
    monkeypatch.setattr(server, "MIN_SCORE", 0.5)

    client = TestClient(server.app)
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["mode"] == "cross-encoder"

    res = client.get("/search", params={"q": "白馬高地飯店", "k": 5})
    assert res.status_code == 200
    body = res.json()
    assert len(body) == 1
    assert body[0]["id"] == "highland"
    assert body[0]["score"] > 0.9
