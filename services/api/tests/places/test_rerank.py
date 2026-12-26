import pytest
import respx

from hakuba_api.common import Coord
from hakuba_api.places import cascade as semantic
from hakuba_api.places import photon, suggest
from hakuba_api.places.photon import PHOTON_URL
from hakuba_api.places.rerank import (
    distinctive_iou,
    geo_decay,
    is_out_of_scope,
    passes_abstention_gate,
    prominence_prior,
    rerank_score,
)
from hakuba_api.places.suggest import load_index

NEAR = Coord(lat=36.70, lng=137.86)


def test_distinctive_iou_ignores_generic_words() -> None:
    # Only "hakuba" and "hotel" overlap; distinctive tokens ("secret"/"villa" vs "sierra") do not
    assert distinctive_iou("Hakuba Secret Villa", ["Sierra Resort Hakuba"]) == 0.0
    assert distinctive_iou("Hakuba Tokyu Hotel", ["Hakuba Tokyu Hotel", "白馬東急ホテル"]) >= 0.5


def test_abstention_gate_blocks_absent_lookalike_and_rescues_high_conf_translation() -> None:
    # Moderate cosine + zero distinctive overlap → abstained
    low_score = rerank_score(
        lexical_norm=0.0,
        semantic_score=0.65,
        iou=0.0,
        geo=geo_decay(NEAR, NEAR),
        prominence=prominence_prior("lodging"),
    )
    assert not passes_abstention_gate(
        query="Hakuba Secret Villa",
        kind="lodging",
        names=["Hakuba Tokyu Hotel", "白馬東急ホテル"],
        lexical_norm=0.0,
        semantic_score=0.65,
        score=low_score,
    )

    # High calibrated cross-lingual cosine (0.93 >= 0.92) → rescued
    high_score = rerank_score(
        lexical_norm=0.0,
        semantic_score=0.93,
        iou=0.0,
        geo=geo_decay(NEAR, NEAR),
        prominence=prominence_prior("lodging"),
    )
    assert passes_abstention_gate(
        query="白馬高地飯店",
        kind="lodging",
        names=["Hakuba Highland Hotel", "白馬ハイランドホテル"],
        lexical_norm=0.0,
        semantic_score=0.93,
        score=high_score,
    )


def test_suggest_reranks_semantic_hits_and_uses_l1_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    suggest.clear_cache()
    highland = next(e for e in load_index() if e.kind == "lodging" and "Highland" in e.name)
    tokyu = next(e for e in load_index() if e.kind == "lodging" and e.name == "Hakuba Tokyu Hotel")
    calls: list[str] = []

    def fake_hits(q: str, k: int) -> list[tuple[str, float]]:
        calls.append(q)
        return [(tokyu.id, 0.62), (highland.id, 0.93)]

    monkeypatch.setattr(semantic, "semantic_hits", fake_hits)
    out1 = suggest.suggest("白馬高地飯店", NEAR, 5, use_photon=False)
    out2 = suggest.suggest("白馬高地飯店", NEAR, 5, use_photon=False)

    assert [s.id for s in out1] == [highland.id]
    assert out2 == out1
    assert len(calls) == 1  # second call served from L1 prefix cache


def test_suggest_uses_short_photon_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    suggest.clear_cache()
    photon.clear_cache()
    seen_timeouts: list[float] = []
    real_search_photon = suggest.search_photon

    def spy_photon(query: str, limit: int, timeout_s: float = 10.0) -> list[suggest.Place]:
        seen_timeouts.append(timeout_s)
        return real_search_photon(query, limit, timeout_s=timeout_s)

    monkeypatch.setattr(suggest, "search_photon", spy_photon)
    with respx.mock(assert_all_called=False) as m:
        m.get(PHOTON_URL).respond(json={"features": []})
        suggest.suggest("Zzyzx Nonexistent Lodge", NEAR, 5, use_photon=True)

    assert seen_timeouts == [suggest.SUGGEST_PHOTON_TIMEOUT_S]
    assert suggest.SUGGEST_PHOTON_TIMEOUT_S == 1.5


def test_out_of_scope_guard_blocks_other_ski_regions(monkeypatch: pytest.MonkeyPatch) -> None:
    suggest.clear_cache()
    calls: list[str] = []

    def spy_hits(q: str, k: int) -> list[tuple[str, float]]:
        calls.append(q)
        return []

    monkeypatch.setattr(semantic, "semantic_hits", spy_hits)

    assert is_out_of_scope("Niseko Grand Hirafu")
    assert is_out_of_scope("二世谷比羅夫滑雪場")
    assert not is_out_of_scope("Hakuba Tokyu Hotel")

    assert suggest.suggest("Niseko Grand Hirafu", NEAR, 5, use_photon=False) == []
    assert calls == []  # short-circuited before semantic search
