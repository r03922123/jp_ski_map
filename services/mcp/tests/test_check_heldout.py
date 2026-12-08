import re
from typing import Any

import check_heldout as ch
import pytest
import run_eval
from run_eval import load_questions

DEV = load_questions(run_eval.HERE / "trip_questions.json")
HELDOUT = load_questions(ch.HELDOUT)


def q(text: str, scenario: list[str] | None = None) -> dict[str, Any]:
    return {"id": text[:8], "question": text, "scenario": scenario}


def test_a_near_copy_of_a_dev_question_is_a_leak() -> None:
    dev = [q("From JR Hakuba Station, which resort has the cheapest lift ticket?")]
    copy = q("From JR Hakuba Station, which resort has the cheapest lift tickets today?")
    fresh = q("How long is the walk from Hakuba Springs Hotel to the bus terminal?")
    assert len(ch.leaks([copy], dev)) == 1
    assert ch.leaks([fresh], dev) == []


def test_a_scenario_used_twice_or_in_dev_is_a_leak() -> None:
    dev = [q("aaaaaaaa", ["jr-hakuba", "happo-one", "2027-01-15"])]
    same = q("bbbbbbbb", ["jr-hakuba", "happo-one", "2027-01-15"])
    other = q("cccccccc", ["jr-hakuba", "happo-one", "2027-01-16"])
    twin = q("dddddddd", ["jr-hakuba", "happo-one", "2027-01-16"])
    assert len(ch.leaks([same], dev)) == 1
    assert len(ch.leaks([other, twin], dev)) == 1


@pytest.mark.parametrize(
    ("expected", "actual", "ok"),
    [
        ({"a": 1}, {"a": 1, "b": 2}, True),  # extra keys are fine
        ({"a": 1}, {"b": 2}, False),
        ([{"id": "x"}], [{"id": "x"}, {"id": "y"}], True),  # the first entries, in order
        ([{"id": "y"}], [{"id": "x"}, {"id": "y"}], False),
        ({"walkMin": 30}, {"walkMin": 30.6}, True),  # the router may move a little
        ({"walkMin": 30}, {"walkMin": 33}, False),
        ({"sortValue": 5500}, {"sortValue": 5501.0}, False),  # only minutes get a tolerance
        ({"depth": "<number>"}, {"depth": 0}, True),
        ({"depth": "<number>"}, {"depth": None}, False),
        ({"arrives": None}, {"arrives": "08:00"}, False),
    ],
)
def test_matches_compares_only_what_the_label_pins(expected: Any, actual: Any, ok: bool) -> None:
    assert ch.matches(expected, actual) is ok


def test_bus_results_are_compared_for_the_destination_the_label_names() -> None:
    result = {"status": "ok", "resorts": [{"resortId": "a"}, {"resortId": "b", "options": [1]}]}
    assert ch.matches({"resorts": {"b": {"options": [1]}}}, result)
    assert not ch.matches({"resorts": {"c": {}}}, result)


def test_a_label_that_says_only_is_stale_once_another_row_appears() -> None:
    only: dict[str, Any] = {"expect": [{"resortId": "a"}], "count": 1}
    assert ch.holds(only, [{"resortId": "a"}])
    assert not ch.holds(only, [{"resortId": "a"}, {"resortId": "b"}])
    no_b: dict[str, Any] = {"expect": {"resorts": {"a": {}}}, "absent": ["b"]}
    assert ch.holds(no_b, {"resorts": [{"resortId": "a"}]})
    assert not ch.holds(no_b, {"resorts": [{"resortId": "a"}, {"resortId": "b"}]})


def test_the_checked_in_set_is_well_formed_and_does_not_leak() -> None:
    assert ch.problems(HELDOUT, DEV) == []


def test_the_set_covers_every_tool_language_and_declined_questions() -> None:
    tools = {t for h in HELDOUT for group in [h["required"], *h.get("any_of", [])] for t in group}
    assert tools == set(ch.TOOLS)
    assert {h["lang"] for h in HELDOUT} == {"en", "zh", "ja"}
    declined = sum(h["capability"] == "decline" for h in HELDOUT) / len(HELDOUT)
    assert 0.2 <= declined <= 0.35


def test_facts_must_all_appear_and_forbidden_ones_must_not() -> None:
    pattern = run_eval.facts_regex(["<13:05>", "iwatake|岩岳"], ["09:99"])
    for right in ("13:05 to Iwatake", "岩岳: 13時05分", "Iwatake at 1:05 pm"):
        assert re.search(pattern, right), right
    for wrong in ("13:05", "13:50 Iwatake", "113:05 Iwatake", "13:05 Iwatake\n09:99"):
        assert not re.search(pattern, wrong), wrong
