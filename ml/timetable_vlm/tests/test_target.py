from timetable_vlm.target import from_printed, prompt_for

TABLES = [
    {
        "trips": ["1", "2", "1"],
        "blocks": [[0, 2], [2, 3]],
        "stops": ["A *", "B"],
        "cells": [["08:00", "skip", "16:10"], [None, "09:05", "16:00/15:58"]],
    }
]


def test_a_printed_label_keeps_the_printed_order_and_one_direction_per_block() -> None:
    t = from_printed(TABLES)
    assert [d["id"] for d in t["directions"]] == ["1", "2"]
    assert t["directions"][0] == {
        "id": "1",
        "stops": ["A *", "B"],
        "trips": [{"n": "1", "times": ["08:00", None]}, {"n": "2", "times": [None, "09:05"]}],
    }
    assert t["directions"][1]["trips"] == [{"n": "1", "times": ["16:10", "16:00/15:58"]}]


def test_prompt_names_the_route_and_asks_for_the_printed_order() -> None:
    p = prompt_for("e1")
    assert "E1" in p and "printed order" in p
