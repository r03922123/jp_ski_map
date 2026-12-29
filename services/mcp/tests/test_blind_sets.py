"""Sealed agent questions are asked once, for a named candidate (SPEC-model-registry)."""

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


@pytest.mark.parametrize("path", [BLIND, HERE / "trip_questions_heldout.json"])
def test_direct_loaders_refuse_sealed_questions(path: Path) -> None:
    with pytest.raises(blindsets.NotSealed, match="is sealed"):
        load_questions(path)


def test_one_confident_error_in_three_trials_makes_the_case_an_error() -> None:
    assert of_trials(["accurate", "accurate", "accurate"]) == "accurate"
    assert of_trials(["accurate", "abstention", "accurate"]) == "abstention"
    assert of_trials(["accurate", "error", "abstention"]) == "error"
