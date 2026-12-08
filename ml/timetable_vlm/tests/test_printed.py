"""The printed-table labels, on a small PDF drawn here (the operator's PDF is not in the repo)."""

import pymupdf

from timetable_vlm import printed, synth
from timetable_vlm.dataset import split_of

ROWS = [60.0, 75.0, 90.0, 105.0]  # three rows between four ruled lines
CENTRES = [150.0, 180.0, 230.0, 260.0]


def page(
    cells: list[list[str]],
    extra: tuple[float, float, str] | None = None,
    heads: str = "1212",
    head_dx: float = 0,
):
    doc = pymupdf.open()
    p = doc.new_page(width=300, height=200)

    def put(x: float, y: float, s: str) -> None:
        width = pymupdf.get_text_length(s, fontsize=6)
        p.insert_text((x - width / 2, y + 2), s, fontsize=6)

    p.insert_text((10, 54), "Bus Stop", fontsize=6)
    for x, n in zip(CENTRES, heads, strict=True):
        put(x + head_dx, 52, n)
    for y in ROWS:
        p.draw_line((8, y), (280, y))
    for i, (name, row) in enumerate(zip(("Alpha Inn *", "Beta", "Gamma"), cells, strict=True)):
        p.insert_text((10, ROWS[i] + 6), name, fontsize=6)
        for x, s in zip(CENTRES, row, strict=True):
            if s:
                put(x, ROWS[i] + 7.5, s)
    if extra:
        put(*extra)
    return doc


CELLS = [
    ["8:00", "9:00", "-", "16:20"],
    ["8:05", "", "15:10", "16:10"],
    ["8:10", "9:10", "15:00", "16:00"],
]


def test_reads_the_printed_grid_with_blanks_dashes_and_direction_blocks() -> None:
    (t,) = printed.tables(page(CELLS)[0], (0, 40, 300, 120))
    assert t["stops"] == ["Alpha Inn *", "Beta", "Gamma"]  # a starred stop is still a stop
    assert t["cells"] == [
        ["08:00", "09:00", "skip", "16:20"],
        ["08:05", None, "15:10", "16:10"],
        ["08:10", "09:10", "15:00", "16:00"],
    ]
    assert t["blocks"] == [[0, 2], [2, 4]]  # the trip numbers restart at 1
    assert printed.problems([t], page(CELLS)[0], (0, 40, 300, 120)) == []


def test_a_time_left_outside_the_grid_is_a_problem() -> None:
    doc = page(CELLS, extra=(260.0, 112.0, "17:00"))
    found = printed.tables(doc[0], (0, 40, 300, 120))
    assert any("17:00" in p for p in printed.problems(found, doc[0], (0, 40, 300, 120)))


def test_a_column_that_goes_up_and_down_is_kept_and_counted() -> None:
    doc = page([["8:00", "9:00", "15:00", "16:00"], ["8:30", "", "", ""], ["8:10", "", "", ""]])
    found = printed.tables(doc[0], (0, 40, 300, 120))
    assert printed.problems(found, doc[0], (0, 40, 300, 120)) == []
    assert printed.mixed_order(found) == 1


def test_a_drawn_dash_is_a_skip_and_a_pale_arrow_is_a_blank() -> None:
    doc = page(CELLS)
    doc[0].draw_line((178, 82.5), (182, 82.5), color=(0, 0, 0), width=0.6)
    (t,) = printed.tables(doc[0], (0, 40, 300, 120))
    assert t["cells"][1][1] == "skip"
    doc = page(CELLS)
    doc[0].draw_line((180, 78), (180, 88), color=(1, 0.7, 0.7), width=2)
    (t,) = printed.tables(doc[0], (0, 40, 300, 120))
    assert t["cells"][1][1] is None


def test_a_dash_is_found_under_an_off_centre_trip_number() -> None:
    doc = page(CELLS, head_dx=-9)
    doc[0].draw_line((178, 82.5), (182, 82.5), color=(0, 0, 0), width=0.6)
    (t,) = printed.tables(doc[0], (0, 40, 300, 120))
    assert t["cells"][1][1] == "skip"


def test_a_direction_starts_where_the_time_order_flips() -> None:
    (t,) = printed.tables(page(CELLS, heads="1234")[0], (0, 40, 300, 120))
    assert t["blocks"] == [[0, 2], [2, 4]]


def test_two_trips_in_one_cell_are_a_problem() -> None:
    doc = page(CELLS, extra=(184.0, 72.0, "9:30"))
    found = printed.tables(doc[0], (0, 40, 300, 120))
    assert printed.problems(found, doc[0], (0, 40, 300, 120))


def test_rows_stop_before_the_next_lines_heading() -> None:
    doc = page(CELLS)
    doc[0].draw_line((8, 145), (280, 145))
    (t,) = printed.tables(doc[0], (0, 40, 300, 160))
    assert len(t["stops"]) == 3


def test_app_label_gaps_lists_printed_stops_the_app_record_leaves_out() -> None:
    (t,) = printed.tables(page(CELLS)[0], (0, 40, 300, 120))
    app = {"directions": [{"stops": ["Beta", "Gamma"], "trips": []}]}
    assert printed.app_gaps([t], app) == ["Alpha Inn *"]


def test_the_split_is_by_whole_line() -> None:
    assert [split_of(f"line-{x}") for x in "eig"] == ["test", "valid", "train"]


def test_synth_validation_rows_come_from_lines_training_never_sees() -> None:
    train, valid = synth.split_rows([("line-i", 1), ("line-g", 2), ("line-i", 3), ("line-f", 4)])
    assert (sorted(train), sorted(valid)) == ([2, 4], [1, 3])
