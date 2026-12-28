"""One reranker artefact for the eval and the server (SPEC-model-registry), and its calibration."""

import hashlib
import json
import random
from datetime import date
from pathlib import Path

import pytest
from hakuba_api.common import Coord
from hakuba_api.places.index import Entry

from hakuba_search import artefact, registry, server
from hakuba_search.artefact import BadArtefact, normalise, over_http, parity, write_manifest
from hakuba_search.calibrate_platt import (
    DRIFT_LIMIT,
    OFF,
    TARGET_PRECISION,
    abstention_report,
    adaptive_error,
    apply,
    check_fitting_set,
    fixed_error,
    outcome,
    review,
)
from hakuba_search.embed import Hit
from hakuba_search.reranker import PlattCalibrator

NAMES = [
    "Hotel Hakuba",
    "Lodge Oak",
    "ホテル白馬",
    "Pension Cook",
    "Goryu Escal Plaza",
    "Cafe Lion",
]
ENTRIES = [
    Entry(f"e{i}", "lodging", n, None, [], Coord(lat=36.7, lng=137.86), "Hotel")
    for i, n in enumerate(NAMES)
]
QUERIES = [*NAMES, "ＨＯＴＥＬ　ＨＡＫＵＢＡ", " lodge   oak", "nothing like it", "五竜"]


class Recall:
    def __init__(self, entries: list[Entry], model: str) -> None:
        self.ids = [e.id for e in entries]

    def search(self, query: str, k: int, min_score: float = 0.0) -> list[Hit]:
        return [Hit(i, 0.9) for i in self.ids][:k]


class Cross:
    """Scores depend on the exact text and on the weights file, like a real model's."""

    def __init__(self, folder: str) -> None:
        self.weights = (Path(folder) / "model.bin").read_bytes()

    def predict(self, pairs: list[tuple[str, str]]) -> list[float]:
        return [
            hashlib.sha256(self.weights + f"{q}\0{d}".encode()).digest()[0] / 12.8 for q, d in pairs
        ]


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    out = tmp_path / "reranker-v2"
    out.mkdir()
    (out / "model.bin").write_bytes(b"weights")
    (out / "tokenizer.json").write_text("{}")
    write_manifest(out, "v2", PlattCalibrator(0.4, -3.0), 0.3, {"file": "dev"}, "recall")
    return out


def load(folder: Path, raised: float = 0.0) -> artefact.Reranker:
    return artefact.load(folder, ENTRIES, Recall, Cross, raised)


def offline(r: artefact.Reranker) -> artefact.Ask:
    return lambda q, k: [(h.id, h.score) for h in r.search(q, k)]


def test_the_eval_and_the_server_give_the_same_scores(folder: Path) -> None:
    server.use(load(folder))
    online = over_http(server.app)
    assert parity(offline(load(folder)), online, QUERIES) == []
    assert any(online(q, 5) for q in QUERIES)  # not equal because both are empty
    # and it does notice: another calibration, or a query that skips normalisation
    other = load(folder)
    other.searcher._calibrator = PlattCalibrator(0.41, -3.0)
    assert parity(offline(other), online, QUERIES)
    raw = load(folder)
    unnormalised: artefact.Ask = lambda q, k: [  # noqa: E731
        (h.id, h.score) for h in raw.searcher.search(q, k, raw.threshold)
    ]
    assert parity(unnormalised, online, QUERIES)


@pytest.mark.parametrize("name", ["model.bin", "tokenizer.json", "extra.json"])
def test_a_changed_file_is_refused(folder: Path, name: str) -> None:
    (folder / name).write_text("changed")
    with pytest.raises(BadArtefact, match="a file is not"):
        load(folder)


def test_changed_code_and_a_bare_folder_are_refused(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(artefact, "normalise", str.lower)
    with pytest.raises(BadArtefact, match="normalisation"):
        load(folder)
    (folder / artefact.MANIFEST).unlink()
    with pytest.raises(BadArtefact, match="no manifest"):
        load(folder)


def test_calibration_can_only_make_it_more_careful(folder: Path) -> None:
    assert load(folder, raised=0.1).threshold == 0.3
    assert load(folder, raised=0.6).threshold == 0.6
    assert load(folder, raised=OFF).search("Hotel Hakuba", 5) == []


def test_normalise_keeps_what_the_model_can_use() -> None:
    assert normalise(" ＨＡＫＵＢＡ　 Goryu ") == "HAKUBA Goryu"
    assert normalise("ﾎﾃﾙ") == "ホテル"


def test_the_server_refuses_what_the_registry_does_not_allow() -> None:
    with pytest.raises(registry.NotServable, match="candidate, not production"):
        server.start(reranker="reranker")
    with pytest.raises(registry.NotServable, match="never built"):
        server.start(reranker="reranker", candidate=True)


def test_a_fitting_set_shares_nothing_with_training_or_blind() -> None:
    assert check_fitting_set(["lodge oak"], ["hotel hakuba"], ["pension cook"]) == []
    found = check_fitting_set(["lodge oak", "Hotel Hakubaa"], ["lodge oak"], ["hotel hakuba"])
    assert len(found) == 2


def _answers(n: int, bias: float, seed: int = 1) -> tuple[list[float], list[bool]]:
    """Answers right `bias` less often than they say."""
    rng = random.Random(seed)
    probs = [rng.uniform(0.3, 1.0) for _ in range(n)]
    return probs, [rng.random() < p - bias for p in probs]


def test_fixed_bins_hide_what_bins_of_equal_size_show() -> None:
    # all in the one bin 0.8-0.9: the lower half is right 60% of the time, the upper half always.
    # Fixed bins average the two mistakes away.
    probs = [0.8 + i / 10_000 for i in range(1000)]
    right = [i % 5 < 3 for i in range(500)] + [True] * 500
    assert fixed_error(probs, right) < 0.06 < DRIFT_LIMIT < adaptive_error(probs, right)


def test_drift_raises_the_threshold_and_never_lowers_it() -> None:
    probs, right = _answers(2000, bias=0.0)
    good = review(probs, right, 0.3)
    assert good.action == "keep" and good.threshold == 0.3
    assert good.error is not None and good.error <= DRIFT_LIMIT
    rng = random.Random(2)
    drifted = [rng.random() < (0.97 if p > 0.8 else 0.3) for p in probs]
    worse = review(probs, drifted, 0.3)
    assert worse.action == "raise" and 0.5 < worse.threshold < 0.9
    kept = [ok for p, ok in zip(probs, drifted, strict=True) if p >= worse.threshold]
    assert sum(kept) / len(kept) >= TARGET_PRECISION
    # no threshold is precise enough: off, so lexical order stands
    assert review(probs, [False] * 2000, 0.3).threshold == OFF
    # too few answers to say anything
    assert review(probs[:50], [False] * 50, 0.3).action == "keep"


def test_a_review_is_kept_where_the_server_reads_it(tmp_path: Path) -> None:
    path = tmp_path / "models.json"
    path.write_text(json.dumps({"models": [{"id": "reranker", "calibration": {}}]}))
    probs, _ = _answers(200, 0.0)
    apply("reranker", review(probs, [False] * 200, 0.3), 200, date(2027, 1, 11), path)
    calibration = json.loads(path.read_text())["models"][0]["calibration"]
    assert calibration["raisedThreshold"] == OFF
    assert calibration["reviews"][0]["action"] == "off"


def test_three_buckets() -> None:
    found = [outcome(["a"], True), outcome(["b"], False), outcome([], True), outcome([], False)]
    assert found == ["hit", "wrong-hit", "abstain", "abstain"]
    assert "1 / 1 / 2 of 4" in abstention_report(found)
