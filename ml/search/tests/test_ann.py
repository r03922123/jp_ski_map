import numpy as np
from hakuba_api.common.geo import Coord
from hakuba_api.places.models import Place

from hakuba_search import ann_ablation, ann_bench, ann_corpus


def _lodging(pid: str, name: str, lat: float, lng: float = 138.0) -> Place:
    return Place(
        id=pid, name=name, kind="hotel", coord=Coord(lat=lat, lng=lng), address=None,
        source="overture-snapshot",
    )  # fmt: skip


def test_dedupe_finds_neighbours_across_cell_borders_and_keeps_distant_namesakes() -> None:
    edge = 30000 * ann_corpus.CELL_DEG
    places = [
        _lodging("a", "Alpine Inn", edge - 0.0001),
        _lodging("b", "Alpine Inn", edge + 0.0001),  # 22 m away, in the next cell
        _lodging("c", "Alpine Inn", edge + 0.01),  # about 1.1 km away
        _lodging("d", "Other Lodge", edge - 0.0001),
    ]
    assert [p.id for p in ann_corpus.dedupe(places)] == ["a", "c", "d"]


def test_cells_are_wider_than_the_duplicate_distance_everywhere_in_japan() -> None:
    lng_m = ann_corpus.CELL_DEG * 111_000 * np.cos(np.radians(46))
    assert lng_m > ann_corpus.SAME_PLACE_M


def test_recall_is_the_share_of_the_exact_top_k_found_in_any_order() -> None:
    exact = np.array([[1, 2, 3, 4], [1, 2, 3, 4]])
    approx = np.array([[4, 3, 2, 1], [1, 2, 9, -1]])
    assert ann_bench.recall(exact, approx).tolist() == [1.0, 0.5]


def test_choose_ef_takes_the_smallest_that_reaches_the_target_else_the_largest() -> None:
    assert ann_bench.choose_ef({10: 0.9, 20: 0.991, 40: 1.0}) == 20
    assert ann_bench.choose_ef({10: 0.9, 20: 0.95}) == 20


def test_without_self_drops_the_own_id_and_keeps_k(monkeypatch) -> None:
    monkeypatch.setattr(ann_ablation, "K", 2)
    ids = np.array([[7, 1, 2], [1, 2, 3]])
    assert ann_ablation.without_self(ids, np.array([7, 9])).tolist() == [[1, 2], [1, 2]]
