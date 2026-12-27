"""Clean training data (SPEC-model-registry): content, time and hard negatives. Runs on the real
index and eval sets, so a leak blocks the merge."""

import json
from datetime import date
from pathlib import Path

import pytest
from hakuba_api.common import Coord
from hakuba_api.places.index import Entry
from hakuba_api.places.suggest import load_index

from hakuba_search import leakage
from hakuba_search.leakage import Triple, hard_negative, is_hard, problems, time_leak
from hakuba_search.synth import held_out, make_pairs
from hakuba_search.textsim import near_copies

DATASETS = json.loads(leakage.DATASETS.read_text())["datasets"]


def place(
    id: str, name: str, lat: float = 36.70, kind: str = "lodging", ja: str | None = None
) -> Entry:
    return Entry(id, kind, name, ja, [], Coord(lat=lat, lng=137.86), "")  # type: ignore[arg-type]


OAK = place("oak", "Hotel Oak Forest")
OAK_AGAIN = place("oak2", "Oak Forest Hotel", 36.7001)
OAKS = place("oaks", "Hotel Oak Village", 36.705)
FAR = place("far", "Hotel Oak Forrest Annex", 36.76)
STOP = place("stop", "Hotel Oak Forest", 36.705, kind="stop")
OTHER = place("other", "Pension Cook", 36.701)
VALLEY = [OAK, OAK_AGAIN, OAKS, FAR, STOP, OTHER]


def test_no_generated_training_query_is_a_near_copy_of_an_eval_query() -> None:
    entries = load_index()
    index = {e.id: e for e in entries}
    train = make_pairs(entries)["train"]
    assert len(train) > 3000
    assert near_copies([p.query for p in train], held_out()) == []
    # and the triples the fine-tune builds from a slice of them pass every check
    ids = sorted({p.entry_id for p in train})[:60]
    wrong = {i: hard_negative(index[i], entries) for i in ids}
    triples = [
        Triple(p.query, p.entry_id, n.id) for p in train if (n := wrong.get(p.entry_id)) is not None
    ]
    assert len(triples) > 100 and not any(problems(triples, entries, held_out()).values())


def test_a_hard_negative_is_the_lookalike_next_door() -> None:
    # not the same hotel listed twice, not one far off, not the bus stop of that name
    assert hard_negative(OAK, VALLEY) is OAKS
    assert hard_negative(OAK, [OAK, FAR, STOP]) is None
    assert is_hard(OAK, OAKS) and not is_hard(OAK, FAR) and not is_hard(OAK, OAK_AGAIN)


def test_random_negatives_and_right_answers_are_refused() -> None:
    random = [Triple(f"q{i}", "oak", "far") for i in range(10)]
    assert problems(random, VALLEY, [])["negatives"] == ["10 of 10 have no hard negative"]
    assert "right place" in problems([Triple("q", "oak", "oak2")], VALLEY, [])["negatives"][0]
    assert "unknown place" in problems([Triple("q", "gone", "oaks")], VALLEY, [])["negatives"][0]


def test_a_near_copy_of_a_blind_query_is_refused() -> None:
    found = problems([Triple("Oak Forest Hotell", "oak", "oaks")], VALLEY, ["oak forest hotel"])
    assert len(found["content"]) == 1


def test_training_must_end_before_the_test_begins() -> None:
    old, new = date(2025, 12, 13), date(2026, 12, 12)
    assert time_leak([old], [new]) is None
    assert time_leak([old, new], [new])  # the same season on both sides
    assert time_leak([new], [old])
    assert "no dates" in str(time_leak([], [new]))


def test_a_dataset_is_clean_only_when_its_checks_passed() -> None:
    assert leakage.registry_problems(DATASETS) == []
    clean = {"id": "x", "for": "place-search", "sha256": "h", "timeBased": False, "state": "clean"}
    clean |= {"checks": {"content": "pass", "negatives": "pass"}}
    assert leakage.registry_problems([clean]) == []
    random = clean | {"checks": {"content": "pass", "negatives": "random"}}
    assert leakage.registry_problems([random])
    # a timetable or snow set needs both checks, content and time
    vlm = clean | {"for": "timetable-vlm", "timeBased": True}
    assert leakage.registry_problems([vlm])
    split = {"train": ["2026-12-12"], "test": ["2026-12-12"]}
    lies = vlm | {"split": split, "checks": {"content": "pass", "time": "pass"}}
    assert leakage.registry_problems([lies])
    honest = lies | {"split": split | {"train": ["2025-12-13"]}}
    assert leakage.registry_problems([honest]) == []


@pytest.mark.parametrize(("negative", "state"), [("oaks", "clean"), ("far", "invalid")])
def test_the_result_is_kept_beside_the_hash(tmp_path: Path, negative: str, state: str) -> None:
    pairs, registry = tmp_path / "p.jsonl", tmp_path / "d.json"
    registry.write_text('{"datasets": [{"id": "d"}]}')
    leakage.write(pairs, [Triple("樫の森", "oak", negative)])
    triples = leakage.read(pairs)
    entry = leakage.record("d", triples, problems(triples, VALLEY, []), registry)
    assert (entry["state"], entry["sha256"]) == (state, leakage.digest(triples))
    assert json.loads(registry.read_text())["datasets"] == [entry]
