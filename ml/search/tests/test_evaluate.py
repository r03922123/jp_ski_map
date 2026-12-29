import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from hakuba_search import evaluate
from hakuba_search.cases import matches


def _place(pid: str, name: str, kind: str = "lodging"):
    return SimpleNamespace(id=pid, kind=kind, name=name, name_ja=None, detail=None)


def test_run_scores_present_and_absent_separately(tmp_path: Path) -> None:
    cases = {
        "cases": [
            {"q": "Moment Chalet", "group": "lodging", "name_any": ["Moment Chalet"], "lang": "en"},
            {
                "q": "Echoland Main Street",
                "group": "stop",
                "id_prefix": ["stop-echoland-main-st"],
                "lang": "ja",
                "doubt": ["dual_match"],
            },
            {"q": "Rusutsu Resort Hotel", "group": "absent", "absent": True, "lang": "en"},
            {"q": "Hakuba Velvet Moon Villa", "group": "absent", "absent": True, "lang": "ja"},
        ]
    }
    cases_file = tmp_path / "cases.json"
    cases_file.write_text(json.dumps(cases))

    def fake_search(q: str):
        if q == "Moment Chalet":
            return [_place("l1", "Moment Chalet")]
        if q == "Hakuba Velvet Moon Villa":
            return [_place("l2", "Velvet Moon")]
        return []

    with (
        patch.object(evaluate, "searcher", return_value=fake_search),
        patch.object(evaluate.eval_search, "evaluate", return_value=[]),
        patch.object(evaluate.eval_search, "summary", return_value={}),
    ):
        res = evaluate.run("lexical", None, 0.3, cases_file)

    assert res["n"] == 2
    assert res["hits5"] == [True, False]
    assert res["hit5"] == 0.5
    assert res["absent_n"] == 2
    assert res["absent_ok"] == 1
    assert res["absent_misses"] == ["Hakuba Velvet Moon Villa"]
    assert res["present_queries"] == ["Moment Chalet", "Echoland Main Street"]
    assert (res["hit5_lang_en"], res["hit5_lang_ja"]) == (1.0, 0.0)
    assert (res["absent_ok_lang_en"], res["absent_ok_lang_ja"]) == (1.0, 0.0)
    assert (res["hit5_doubt_dual_match"], res["n_doubt_dual_match"]) == (0.0, 1)
    assert (res["hit5_clean"], res["n_clean"]) == (1.0, 1)


def test_changed_queries() -> None:
    queries = ["q1", "Echoland Main Street", "q3"]
    gained, lost = evaluate.changed_queries(queries, [True, False, True], [True, True, True])
    assert gained == ["Echoland Main Street"]
    assert lost == []


def test_matches_a_coordinate_case_within_tolerance() -> None:
    # booking_eval cases in eval_dev.json name a coordinate, not an id or a name
    case = {"q": "Hakuba Tokyu Hotel", "expect": [[36.70625, 137.83965]]}
    near = SimpleNamespace(
        **vars(_place("a", "Tokyu")), coord=SimpleNamespace(lat=36.7063, lng=137.8397)
    )
    far = SimpleNamespace(
        **vars(_place("b", "Tokyu")), coord=SimpleNamespace(lat=36.72, lng=137.85)
    )
    assert matches(case, near)
    assert not matches(case, far)


def test_offline_gate_requires_both_slices_and_full_coverage() -> None:
    good = dict(n=160, hit5_count=92, absent_n=40, absent_ok=40)
    assert evaluate.passes_v5(good)
    for key in good:
        assert not evaluate.passes_v5(good | {key: good[key] - 1})
