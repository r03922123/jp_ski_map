"""Deterministic 5 hard-slice tests for 26-27 PDF cropping, tri-state IR, and 2-VLM consensus."""

from __future__ import annotations

from pathlib import Path

import pytest
from hakuba_api.bus.estimates import estimate_offsets
from hakuba_api.bus.store import load_stops
from hakuba_api.catalog.store import load_resorts

from timetable_vlm.consensus import RouteReportItem, compare_routes, render_html_report
from timetable_vlm.extractors import parse_paddle_otsl, parse_qwen_visual_json
from timetable_vlm.ir import check_monotonic, to_directions
from timetable_vlm.pdf_crop import find_route_crops, step_contiguous_grid_bottom

SCRATCH_PDF = Path(
    "/Users/linjiehong/.gemini/antigravity/brain/669c737b-5b39-44ce-a236-9a979cdd4435/scratch/data/26-27-New-Timetable_v2.pdf"
)


def test_slice_g1_blank_cells_are_served_not_skipped_and_estimate_monotonically() -> None:
    paddle_otsl = (
        "<fcel>Bus Stop/バス停<lcel><fcel>1<fcel>2<fcel>1<nl>"
        "<fcel>Hakuba Highland Hotel<fcel>▲<fcel>8:00<fcel>9:00<fcel>●<ecel><nl>"
        "<fcel>Hotel Hakuba<fcel>▲<ecel><ecel><fcel>●<ecel><nl>"
        "<fcel>ABLE Hakuba GORYU ESCAL PLAZA<fcel>●<ecel><ecel><fcel>▲<fcel>13:45<nl>"
    )
    qwen_raw = """{
      "stops": ["Hakuba Highland Hotel", "Hotel Hakuba", "ABLE Hakuba GORYU ESCAL PLAZA"],
      "outward": [["08:00", "", ""], ["09:00", "", ""]],
      "return": {"bottom_to_top": true, "trips": [["", "", "13:45"]]}
    }"""
    rb = parse_paddle_otsl("g1", paddle_otsl)
    ra = parse_qwen_visual_json("g1", qwen_raw)

    cons = compare_routes("g1", ra, rb, load_stops(), {r.id for r in load_resorts()})
    assert cons.accepted is True
    assert cons.timetable is not None
    assert cons.timetable.blank_times_are_served is True
    assert cons.timetable.directions[0].trips[0].skips == []
    assert cons.timetable.directions[1].stops[0] == "ABLE Hakuba GORYU ESCAL PLAZA"
    assert cons.timetable.directions[1].trips[0].times == ["13:45", None, None]

    # Estimation runs cleanly over non-skipped blanks
    offsets = estimate_offsets(cons.timetable.directions[0].trips[0], lambda _a, _b: 180)
    assert offsets == {1: 180, 2: 360}


def test_slice_g9_contiguous_grid_stops_before_taxi_gap() -> None:
    # Synthetic geometry mirroring G9 (y=1310..1428.7) above Taxi table (y=1529..1610)
    horizontals = [
        (1324.0, 1324.0),
        (1344.0, 1344.0),
        (1366.0, 1366.0),
        (1388.0, 1388.0),
        (1409.0, 1409.0),
        (1428.7, 1428.7),
        (1529.0, 1529.0),
        (1552.0, 1552.0),
    ]
    assert step_contiguous_grid_bottom(horizontals, 1324.0, 1680.0) == 1428.7


def test_slice_kn_markerless_night_bus_reverses_return_and_maps_dash_to_skips() -> None:
    # Markerless table (no ▲/●) where right-hand trips run bottom-to-top and contain 'ー' skip
    otsl = (
        "<fcel>Bus Stop/バス停<fcel>1<fcel>2<fcel>1<nl>"
        "<fcel>Hakuba Happo Bus Terminal<fcel>17:35<fcel>19:32<fcel>19:22<nl>"
        "<fcel>Ochikura Jct<fcel>17:45<fcel>19:42<fcel>19:12<nl>"
        "<fcel>JR Minami Otari Sta.<fcel>18:21<fcel>ー<fcel>18:36<nl>"
    )
    route = parse_paddle_otsl("kn", otsl)
    assert check_monotonic(route) == []
    dirs, blank_served = to_directions(route)
    assert blank_served is False
    assert dirs[0].trips[1].skips == [2]
    assert dirs[0].trips[1].times == ["19:32", "19:42", None]
    assert dirs[1].stops[0] == "JR Minami Otari Sta."
    assert dirs[1].trips[0].times == ["18:36", "19:12", "19:22"]


def test_slice_r1_disagreement_and_non_monotonic_are_quarantined_in_html(tmp_path: Path) -> None:
    rb = parse_qwen_visual_json(
        "r1",
        """{
          "stops": ["Hakuba Highland Hotel", "ABLE Hakuba GORYU ESCAL PLAZA"],
          "outward": [["08:00", "08:25"]],
          "return": {"bottom_to_top": true, "trips": [["14:00", "13:45"]]}
        }""",
    )
    # Extractor A mistakenly marks blank cell as '-' skip and leaves return unreversed (decreasing)
    ra = parse_qwen_visual_json(
        "r1",
        """{
          "stops": ["Hakuba Highland Hotel", "ABLE Hakuba GORYU ESCAL PLAZA"],
          "outward": [["08:00", "-"]],
          "return": {"bottom_to_top": false, "trips": [["14:00", "13:45"]]}
        }""",
    )
    # Keep ra's return unreversed via explicit directions to simulate a reversed-arrow bug
    ra.directions[1].trips[0].cells = ["14:00", "13:45"]
    assert check_monotonic(ra)  # non-monotonic detected!

    cons = compare_routes("r1", ra, rb, load_stops(), {r.id for r in load_resorts()})
    assert cons.accepted is False
    assert any(cf.a_value == "skip" and cf.b_value == "08:25" for cf in cons.conflicts)

    report_path = tmp_path / "report.html"
    render_html_report([RouteReportItem("r1", None, ra, rb, cons)], report_path)
    html_text = report_path.read_text()
    assert "QUARANTINED / CONFLICT" in html_text
    assert "CONFLICT" in html_text


@pytest.mark.skipif(not SCRATCH_PDF.is_file(), reason="26-27 PDF not cached on this host")
def test_real_26_27_pdf_crops_g1_g9_kn_and_ignores_has(tmp_path: Path) -> None:
    crops = find_route_crops(SCRATCH_PDF, tmp_path / "crops")
    by_id = {c.route_id: c for c in crops}
    assert "has" not in by_id
    assert {"g1", "g9", "kn", "go", "r1", "v1", "v2"} <= set(by_id)
    assert by_id["g9"].bbox[3] < 1450.0  # stops well above Taxi section (y=1491)
    assert by_id["kn"].bbox[3] > 1665.0  # reaches bottom of markerless Konayuki table


def test_paddle_otsl_strips_glued_cjk_prefix_and_splits_merged_marker_cells() -> None:
    otsl = (
        "<fcel>Bus Stop/バス停<lcel><fcel>1<fcel>2<fcel>1<fcel>2<fcel>3<fcel>4<nl>"
        "<fcel>JR Kamishiro Sta. JR神城駅<fcel>▲<fcel>8:11<ecel><fcel>●<ecel><ecel><ecel><ecel><nl>"
        "<fcel>ABLE Hakuba GORYU ESCAL PLAZA"
        "<fcel>●<ecel><ecel><fcel>▲ 13:45<fcel>15:00<fcel>16:00<fcel>17:10<nl>"
    )
    route = parse_paddle_otsl("g1", otsl)
    assert route.directions[0].stops == ["JR Kamishiro Sta.", "ABLE Hakuba GORYU ESCAL PLAZA"]
    ret_trips = [t.cells for t in route.directions[1].trips]
    assert ret_trips == [
        ["13:45", None],
        ["15:00", None],
        ["16:00", None],
        ["17:10", None],
    ]


def test_paddle_otsl_splits_merged_times_and_aligns_markerless_rows() -> None:
    g9_otsl = (
        "<fcel>Bus Stop/バス停<lcel><fcel>1<fcel>2<fcel>1<fcel>2<nl>"
        "<fcel>ANA Holiday Inn Resort Shinano Omachi Kuroyon"
        "<fcel>▲<fcel>8:25<fcel>10:00<fcel>●<ecel><nl>"
        "<fcel>ABLE Hakuba GORYU ESCAL PLAZA<fcel>●<ecel><ecel><fcel>▲<fcel>15:00 16:40<nl>"
    )
    g9 = parse_paddle_otsl("g9", g9_otsl)
    assert [t.cells for t in g9.directions[1].trips] == [["15:00", None], ["16:40", None]]

    r1_otsl = (
        "<fcel>Bus Stop / バス停<lcel><fcel>1<fcel>2<fcel>1<fcel>2<nl>"
        "<fcel>Seven Eleven セブンイレブン"
        "<fcel>▲<fcel>8:20<fcel>10:05<fcel>●<fcel>15:02<fcel>16:58<nl>"
        "<fcel>White Resort HAKUBA SANOSAKA White Resort 白馬さのさか"
        "<fcel>8:38<fcel>10:23<fcel>14:45<fcel>16:40<ecel><nl>"
        "<fcel>Kashimayari Ski Resort Family Park (Nakatsuna Slope)"
        "<fcel>●<fcel>8:55<fcel>10:40<fcel>▲<fcel>14:30<fcel>16:20<nl>"
    )
    r1 = parse_paddle_otsl("r1", r1_otsl)
    assert r1.directions[0].stops[1] == "White Resort HAKUBA SANOSAKA"
    assert [t.cells for t in r1.directions[0].trips] == [
        ["08:20", "08:38", "08:55"],
        ["10:05", "10:23", "10:40"],
    ]
    assert [t.cells for t in r1.directions[1].trips] == [
        ["14:30", "14:45", "15:02"],
        ["16:20", "16:40", "16:58"],
    ]
