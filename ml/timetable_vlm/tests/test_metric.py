import json

from hakuba_api.bus.models import Timetable

from timetable_vlm.metric import parse_output, score
from timetable_vlm.paths import GOLD_DIR
from timetable_vlm.target import to_target

GOLD = to_target(Timetable.model_validate_json((GOLD_DIR / "line-e-e1.json").read_text()))


def _text(target: dict) -> str:
    return json.dumps(target)


def test_perfect_prediction_scores_one():
    s = score(_text(json.loads(json.dumps(GOLD))), GOLD)
    assert s["parsed"]
    assert s["cell_acc"] == 1.0 and s["stop_acc"] == 1.0


def test_fenced_json_with_chatter_still_parses():
    text = "Here it is:\n```json\n" + _text(json.loads(json.dumps(GOLD))) + "\n```\nDone."
    assert parse_output(text) == json.loads(json.dumps(GOLD))


def test_malformed_output_scores_zero_without_crashing():
    for text in ["", "not json", '{"directions": [', '{"directions": "x"}', "[1, 2]"]:
        s = score(text, GOLD)
        assert s["cell_acc"] == 0.0 and s["stop_acc"] == 0.0


def test_one_wrong_time_costs_one_cell():
    t = json.loads(json.dumps(GOLD))
    t["directions"][0]["trips"][0]["times"][0] = "07:56"
    s = score(_text(t), GOLD)
    total = sum(len(tr["times"]) for d in GOLD["directions"] for tr in d["trips"])
    assert s["cell_acc"] == (total - 1) / total
    assert s["stop_acc"] == 1.0


def test_unpadded_hour_and_name_case_count_as_correct() -> None:
    t = json.loads(json.dumps(GOLD))
    trip = t["directions"][0]["trips"][2]
    trip["times"] = [x.lstrip("0") for x in trip["times"]]
    t["directions"][0]["stops"][0] = t["directions"][0]["stops"][0].upper()
    s = score(_text(t), GOLD)
    assert s["cell_acc"] == 1.0 and s["stop_acc"] == 1.0


def test_an_arrival_departure_cell_matches_both_times() -> None:
    gold = {
        "directions": [{"id": "1", "stops": ["A"], "trips": [{"n": "1", "times": ["14:15/14:10"]}]}]
    }
    ok = {"directions": [{"stops": ["A"], "trips": [{"times": ["14:15 / 14:10"]}]}]}
    one = {"directions": [{"stops": ["A"], "trips": [{"times": ["14:15"]}]}]}
    assert score(_text(ok), gold)["cell_acc"] == 1.0
    assert score(_text(one), gold)["cell_acc"] == 0.0


def test_unknown_stop_name_lowers_stop_acc() -> None:
    t = json.loads(json.dumps(GOLD))
    t["directions"][0]["stops"][0] = "Nowhere"
    assert score(_text(t), GOLD)["stop_acc"] < 1.0


def test_missing_direction_and_trip_count_as_wrong_cells():
    t = json.loads(json.dumps(GOLD))
    t["directions"] = t["directions"][:1]
    s = score(_text(t), GOLD)
    assert 0.0 < s["cell_acc"] < 1.0


def test_a_missing_cell_is_wrong_even_where_gold_is_empty():
    # a short `times` list must not score its missing tail against gold nulls
    gold = next(
        g
        for p in sorted(GOLD_DIR.glob("*.json"))
        if (g := to_target(Timetable.model_validate_json(p.read_text())))
        and any(tr["times"][-1] is None for d in g["directions"] for tr in d["trips"])
    )
    t = json.loads(json.dumps(gold))
    for d in t["directions"]:
        for tr in d["trips"]:
            if tr["times"] and tr["times"][-1] is None:
                tr["times"] = tr["times"][:-1]
    assert score(_text(t), gold)["cell_acc"] < 1.0
