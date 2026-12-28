"""Sealed agent questions are asked once, for a named candidate (SPEC-model-registry)."""

import json
from pathlib import Path

import pytest
from hakuba_search import blindsets
from run_eval import HERE, load_questions, open_if_sealed
from trials import of_trials

BLIND = HERE / "blind" / "agent_35_v2.json"


def test_a_sealed_set_is_refused_without_a_candidate() -> None:
    with pytest.raises(blindsets.NotSealed, match="agent-35-v2 is sealed"):
        open_if_sealed(BLIND, None)
    open_if_sealed(HERE / "trip_questions.json", None)  # dev: free to use
    open_if_sealed(HERE / "blind" / "agent_35.json", None)  # consistency only


def test_the_sealed_35_share_no_question_with_the_dev_set() -> None:
    sealed, dev = load_questions(BLIND), load_questions(HERE / "trip_questions.json")
    assert len(sealed) == 35
    assert not {q["question"] for q in sealed} & {q["question"] for q in dev}
    assert {q["id"] for q in sealed} <= {
        q["id"] for q in json.loads(Path(HERE / "trip_questions_heldout.json").read_text())
    }


def test_one_confident_error_in_three_trials_makes_the_case_an_error() -> None:
    assert of_trials(["accurate", "accurate", "accurate"]) == "accurate"
    assert of_trials(["accurate", "abstention", "accurate"]) == "abstention"
    assert of_trials(["accurate", "error", "abstention"]) == "error"
