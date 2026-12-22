from timetable_vlm.ocr_check import check, merge, rows, times_in, whole_ones

LABEL = {
    "tables": [
        {
            "stops": ["A", "B"],
            "cells": [["08:00", None, "09:00"], ["08:10/08:15", "skip", "09:10/09:15"]],
        }
    ]
}
RIGHT = [(10, 10, "08:00"), (90, 11, "09:00"), (10, 40, "08:10"), (90, 40, "09:10")]
RIGHT += [(10, 60, "08:15"), (90, 60, "09:15")]


def test_a_box_with_two_times_places_each_one():
    box = {"text": "8:00 9:00", "x": 0.5, "y": 0.5, "w": 0.4}
    (x1, y1, t1), (x2, _, t2) = times_in([box], 100, 50, 200, 100)
    assert (t1, t2, y1) == ("08:00", "09:00", 100)
    assert 160 < x1 < 200 < x2 < 240


def test_digits_next_to_a_time_do_not_make_one():
    assert times_in([{"text": "108:005", "x": 0, "y": 0, "w": 1}], 0, 0, 1, 1) == []


def test_overlapping_tiles_count_a_time_once_but_two_places_twice():
    assert len(merge([(10, 10, "08:00"), (12, 11, "08:00"), (90, 10, "08:00")])) == 2


def test_rows_read_left_to_right():
    got = rows([(90, 11, "09:00"), (10, 10, "08:00"), (10, 40, "08:10")])
    assert [[t for _, _, t in r] for r in got] == [["08:00", "09:00"], ["08:10"]]


def test_a_right_label_is_seen_in_full():
    got = check(LABEL, [RIGHT])
    assert (got["times"], got["times_seen"], got["rows"], got["rows_in_order"]) == (6, 6, 3, 3)
    assert got["label_only"] == got["ocr_only"] == []


def test_a_wrong_digit_and_a_swapped_column_show():
    wrong = {
        "tables": [
            {"stops": ["A", "B"], "cells": [["08:00", "09:01"], ["09:10/09:15", "08:10/08:15"]]}
        ]
    }
    got = check(wrong, [RIGHT])
    assert got["label_only"] == ["09:01"] and got["ocr_only"] == ["09:00"]
    assert got["rows_in_order"] == 0


def test_a_second_pass_fills_what_the_first_one_skipped():
    got = check(LABEL, [RIGHT[:4], RIGHT])
    assert got["times_seen"] == 6 and got["rows_in_order"] == 3


def test_a_time_on_a_cut_edge_is_left_to_the_next_tile():
    seen = [(510, 100, "04:30"), (600, 100, "08:00"), (995, 100, "09:00")]
    assert whole_ones(seen, (500, 0, 500, 200), (1000, 200)) == seen[1:]


def test_a_time_moved_across_a_blank_cell_shows():
    ocr = [(x, y, f"{h:02d}:{y}") for y in (10, 40) for x, h in ((10, 8), (50, 9), (90, 10))]
    ocr += [(10, 55 + 15, "08:55"), (90, 55 + 15, "10:55")]
    top = [["08:10", "09:10", "10:10"], ["08:40", "09:40", "10:40"]]
    good = check(
        {"tables": [{"stops": ["A", "B", "C"], "cells": [*top, ["08:55", None, "10:55"]]}]}, [ocr]
    )
    moved = check(
        {"tables": [{"stops": ["A", "B", "C"], "cells": [*top, ["08:55", "10:55", None]]}]}, [ocr]
    )
    assert good["placed"] == good["in_column"] == 8
    assert moved["rows_in_order"] == 3 and moved["in_column"] == 7


NAMED = [(-50.0, 10.0, "Happo"), (-50.0, 40.0, "Tokyu"), (-20.0, 40.0, "Hotei")]


def test_rows_beside_their_own_stop_names_pass_even_with_a_misread_letter():
    rows = [["08:00", "09:00"], ["08:10", "09:10"]]
    got = check({"tables": [{"stops": ["Happo", "Tokyu Hotel"], "cells": rows}]}, [RIGHT], NAMED)
    assert got["stops"] == got["at_stop"] == 2


def test_two_swapped_rows_show_only_at_their_stops():
    rows = [["08:10", "09:10"], ["08:00", "09:00"]]
    got = check({"tables": [{"stops": ["Happo", "Tokyu Hotel"], "cells": rows}]}, [RIGHT], NAMED)
    assert (got["times_seen"], got["rows_in_order"], got["in_column"]) == (4, 2, 4)
    assert got["at_stop"] == 0


def test_two_stops_with_the_same_times_are_each_found_in_their_own_place():
    seen = [(10, 10, "08:00"), (10, 40, "08:00")]
    same = {"tables": [{"stops": ["Happo", "Tokyu"], "cells": [["08:00"], ["08:00"]]}]}
    assert check(same, [seen], NAMED)["at_stop"] == 2
