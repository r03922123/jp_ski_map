"""The label comparison on small hand-made targets."""

from timetable_vlm.compare import fact_f1, judge

REF = {
    "directions": [
        {"stops": ["A *", "B", "C"], "trips": [{"times": ["08:00", "8:10", None]}]},
        {"stops": ["C", "B", "A *"], "trips": [{"times": ["16:00", "16:10", "16:20"]}]},
    ]
}


def test_a_label_equal_to_the_reference_scores_one() -> None:
    assert judge(REF, REF) == {"perfect_cell_acc": 1.0, "perfect_stop_acc": 1.0, "fact_f1": 1.0}


def test_a_reversed_column_keeps_its_facts_but_marks_a_perfect_reading_wrong() -> None:
    app = {
        "directions": [
            REF["directions"][0],
            {"stops": ["A *", "B", "C"], "trips": [{"times": ["16:20", "16:10", "16:00"]}]},
        ]
    }
    j = judge(app, REF)
    assert j["fact_f1"] == 1.0
    # only the middle cell of the reversed column agrees
    assert j["perfect_cell_acc"] == round(4 / 6, 4)


def test_a_left_out_stop_costs_its_times() -> None:
    app = {"directions": [{"stops": ["B", "C"], "trips": [{"times": ["08:10", None]}]}]}
    assert fact_f1(app, REF) == 2 * 1 / (1 + 5)


def test_quarantine_counts_as_missing_and_extra_times_reduce_precision() -> None:
    from timetable_vlm.compare import fact_metrics

    prediction = {"directions": [{"stops": ["B", "C"], "trips": [{"times": ["08:10", "9:00"]}]}]}
    assert fact_metrics(prediction, REF) == {"precision": 0.5, "recall": 0.2, "f1": 2 / 7}
    assert fact_metrics({"directions": []}, REF) == {"precision": 0, "recall": 0, "f1": 0}
