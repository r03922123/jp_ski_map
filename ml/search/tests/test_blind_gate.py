"""The sealed blind sets and the promotion gate (SPEC-model-registry). No model, no network."""

import json
import shutil
import sys
from pathlib import Path

import httpx
import pytest

from hakuba_search import blindsets, gate
from hakuba_search.synth import HELD_OUT
from hakuba_search.textsim import near_copies, similarity

SETS = blindsets.load()


def rows(accurate: int, error: int, abstention: int, flip: dict[int, str] | None = None):
    flat = ["accurate"] * accurate + ["error"] * error + ["abstention"] * abstention
    for i, b in (flip or {}).items():
        flat[i] = b
    return {str(i): b for i, b in enumerate(flat)}


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    """A repo with one sealed set of three cases."""
    cases = tmp_path / "blind.json"
    cases.write_text(json.dumps({"cases": [{"q": q, "name_any": [q]} for q in "abc"]}))
    entry = {"id": "s", "kind": "place-search", "path": "blind.json", "cases": 3}
    entry |= {"sha256": blindsets.digest(cases), "state": "sealed", "openings": [], "note": "-"}
    (tmp_path / "sets.json").write_text(json.dumps({"sets": [entry]}))
    return tmp_path


def test_every_blind_set_is_the_file_that_was_frozen() -> None:
    assert blindsets.changed() == []
    for s in SETS.values():
        if s["state"] == "sealed":
            assert not s["openings"]
            # Emit the event directly so guard failure still cannot read a file.
            with pytest.raises(blindsets.NotSealed, match="blocked before open"):
                sys.audit("open", str(blindsets.ROOT / s["path"]), "r", 0)
            with pytest.raises(blindsets.NotSealed):
                blindsets.refuse_sealed(blindsets.ROOT / s["path"])
            continue
        if s["state"] == "missing":
            continue
        data = json.loads((blindsets.ROOT / s["path"]).read_text())
        assert len(data["cases"] if isinstance(data, dict) else data) == s["cases"], s["id"]


def test_only_opened_place_sets_are_used_for_leakage_checks() -> None:
    for s in SETS.values():
        if s["kind"] == "place-search" and s["path"]:
            assert ((blindsets.ROOT / s["path"]) in HELD_OUT) == (s["state"] == "opened")


def test_hash_checks_ignore_a_sealed_file_even_if_unavailable(repo: Path) -> None:
    assert blindsets.changed(repo / "sets.json", repo / "unavailable") == []


def test_a_near_copy_is_seen_through_case_width_and_typos() -> None:
    assert near_copies(["ＨＡＫＵＢＡ Goryu"], ["hakuba goryu"])[0][2] == 1.0
    assert near_copies(["Misorano Rotory"], ["Misorano Rotary"])
    assert not near_copies(["Hotel Oak Forest"], ["Hotel Ogiya"])
    assert similarity("a", "a") == 1.0


def test_a_set_is_opened_once_and_the_opening_is_kept(repo: Path) -> None:
    at = {"path": repo / "sets.json", "root": repo}
    with pytest.raises(blindsets.NotSealed, match="only hakuba_search.gate"):
        blindsets.refuse_sealed(repo / "blind.json", **at)
    assert blindsets.open_set("s", "v1", "2026-12-27", **at) == repo / "blind.json"
    blindsets.refuse_sealed(repo / "blind.json", **at)  # dev material now
    blindsets.open_set("s", "v1", "2026-12-28", **at)  # a run that broke may go on
    with pytest.raises(blindsets.NotSealed, match="opened"):
        blindsets.open_set("s", "v2", "2026-12-28", **at)
    blindsets.record_report("s", "r.json", repo / "sets.json")
    with pytest.raises(blindsets.NotSealed):
        blindsets.open_set("s", "v1", "2026-12-29", **at)
    assert blindsets.load(repo / "sets.json")["s"]["openings"] == [
        {"date": "2026-12-27", "candidate": "v1", "report": "r.json"}
    ]


def test_an_edited_set_cannot_be_opened(repo: Path) -> None:
    (repo / "blind.json").write_text("{}")
    with pytest.raises(blindsets.NotSealed, match="not the file"):
        blindsets.open_set("s", "v1", "2026-12-27", repo / "sets.json", repo)


@pytest.mark.parametrize("name", ["agent-35", "place-v5", "vlm-unseen-layout", "nope"])
def test_a_used_or_missing_set_decides_nothing(tmp_path: Path, name: str) -> None:
    copy = shutil.copy(blindsets.SETS, tmp_path)
    with pytest.raises(blindsets.NotSealed):
        blindsets.open_set(name, "v1", "2026-12-27", Path(copy))


def test_one_query_more_is_a_tie_and_a_tie_rejects() -> None:
    """The Dec 2026 result: 38 of 48 against 37 of 48, one gained and none lost."""
    production = rows(48, 1, 11)
    d = gate.decide(production | {"59": "accurate"}, production)
    assert (d["result"], d["decision"]) == ("tie", "reject")
    assert gate.decide(production, production)["decision"] == "reject"


def test_a_clear_lead_wins_and_errors_cost_more_than_silence() -> None:
    production = rows(40, 5, 15)
    better = production | {str(i): "accurate" for i in range(50, 58)}
    assert gate.decide(better, production)["decision"] == "promote"
    # it finds four more places and misleads on six it used to leave empty
    bold = production | {str(i): "accurate" for i in range(45, 49)}
    bold |= {str(i): "error" for i in range(49, 55)}
    d = gate.decide(bold, production)
    assert (d["result"], d["decision"]) == ("loss", "reject")


def test_both_sides_answer_the_same_cases() -> None:
    with pytest.raises(ValueError, match="same cases"):
        gate.decide({"a": "accurate", "b": "error"}, {"a": "accurate", "c": "error"})


def test_a_report_is_recomputed_not_believed() -> None:
    production = {"a": "error", "b": "accurate", "c": "accurate"}
    frozen = {"s": {"sha256": "x", "cases": 3, "openings": [{"candidate": "v1"}]}}
    rep = gate.report("s", "x", ("v1", "p"), (production, production), "2026-12-27")
    assert gate.problems(rep, frozen) == []
    assert "decision does not follow from the cases" in gate.problems(
        rep | {"decision": "promote"}, frozen
    )
    assert gate.problems(rep | {"setSha256": "y"}, frozen) == [
        "it was not scored on the frozen set"
    ]
    assert gate.problems(rep | {"candidateVersion": "v9"}, frozen)
    table = gate.markdown(rep)
    assert "accurate | error | abstention | penalised score" in table


PLACE = {"id": "x", "kind": "lodging", "name": "a", "coord": {"lat": 36.7, "lng": 137.86}}


def test_a_page_is_right_wrong_or_empty() -> None:
    def api(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/places/suggest"
        return httpx.Response(200, json=[PLACE] if request.url.params["q"] in "ab" else [])

    cases = [{"q": q, "name_any": [q]} for q in "abc"] + [{"q": "d", "absent": True}]
    assert gate.score_places("http://c", cases, httpx.MockTransport(api)) == {
        "a": "accurate",
        "b": "error",
        "c": "abstention",
        "d": "accurate",
    }


def test_a_failed_request_stops_the_gate() -> None:
    down = httpx.MockTransport(lambda _: httpx.Response(503))
    with pytest.raises(httpx.HTTPStatusError):
        gate.score_places("http://c", [{"q": "a", "name_any": ["a"]}], down)
