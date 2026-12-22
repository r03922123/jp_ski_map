import json

from timetable_vlm.label_effect import both, summarize

UP = {"directions": [{"stops": ["B", "A"], "trips": [{"times": ["09:10", "09:00"]}]}]}
APP = {"directions": [{"stops": ["A", "B"], "trips": [{"times": ["09:00", "09:10"]}]}]}


def test_a_right_reading_of_an_upward_column_scores_zero_under_the_old_label():
    assert both(json.dumps(UP), UP, [APP]) == {"old": 0.0, "new": 1.0}


def test_the_kindest_old_record_counts():
    assert both(json.dumps(UP), UP, [APP, UP])["old"] == 1.0


def test_unparseable_output_scores_zero_under_both():
    assert both("sorry", UP, [APP]) == {"old": 0.0, "new": 0.0}


def test_two_models_can_swap_places_when_the_label_changes():
    rows = {
        "perfect": {"r": {"old": 0.5, "new": 1.0}, "s": {"old": 0.5, "new": 1.0}},
        "a": {"r": {"old": 0.6, "new": 0.4}, "s": {"old": 0.5, "new": 0.5}},
        "b": {"r": {"old": 0.4, "new": 0.8}, "s": {"old": 0.5, "new": 0.9}},
    }
    got = summarize(rows)
    assert list(got["model_gap"]) == ["b - a"]
    assert got["model_gap"]["b - a"]["old"]["mean"] < 0 < got["model_gap"]["b - a"]["new"]["mean"]
    assert got["systems"]["perfect"]["new_minus_old"] == {
        "mean": 0.5, "se": 0.0, "up": 2, "same": 0, "down": 0,
    }  # fmt: skip
