import json

from timetable_vlm.label_effect import both, summarize, times_f1, turned

UP = {"directions": [{"stops": ["B", "A"], "trips": [{"times": ["09:10", "09:00"]}]}]}
APP = {"directions": [{"stops": ["A", "B"], "trips": [{"times": ["09:00", "09:10"]}]}]}


def test_a_right_reading_of_an_upward_column_scores_zero_under_the_old_label():
    assert both(json.dumps(UP), UP, [APP]) == {"old": 0.0, "new": 1.0}


def test_the_kindest_old_record_counts():
    assert both(json.dumps(UP), UP, [APP, UP])["old"] == 1.0


def test_unparseable_output_scores_zero_under_both():
    assert both("sorry", UP, [APP]) == {"old": 0.0, "new": 0.0}


def test_two_models_can_swap_places_when_the_label_changes():
    def route(old: float, new: float) -> dict:
        return {"old": old, "new": new, "times_f1": 1.0, "old_turned": 1.0}

    rows = {
        "perfect": {"r": route(0.5, 1.0), "s": route(0.5, 1.0)},
        "a": {"r": route(0.6, 0.4), "s": route(0.5, 0.5)},
        "b": {"r": route(0.4, 0.8), "s": route(0.5, 0.9)},
    }
    got = summarize(rows)
    assert list(got["model_gap"]) == ["b - a"]
    assert got["model_gap"]["b - a"]["old"]["mean"] < 0 < got["model_gap"]["b - a"]["new"]["mean"]
    assert got["systems"]["perfect"]["new_minus_old"] == {
        "mean": 0.5, "se": 0.0, "up": 2, "same": 0, "down": 0,
    }  # fmt: skip


def test_two_trips_merged_into_one_cell_lose_their_place_but_not_their_times():
    merged = {"directions": [{"stops": ["B", "A"], "trips": [{"times": ["9:10/9:00", None]}]}]}
    text = json.dumps(merged)
    assert both(text, UP, [APP])["new"] == 0.0
    assert times_f1(text, UP) == 1.0
    assert times_f1("sorry", UP) == 0.0


def test_turning_an_upward_column_gives_the_old_label_its_due():
    assert both(turned(json.dumps(UP)), UP, [APP])["old"] == 1.0
    assert turned(json.dumps(APP)) == json.dumps(APP)
    assert turned("sorry") == "sorry"
