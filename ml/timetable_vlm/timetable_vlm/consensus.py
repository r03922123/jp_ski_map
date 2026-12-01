"""Consensus gate, deterministic validation, and self-contained HTML diff report."""

from __future__ import annotations

import base64
import html
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from hakuba_api.bus.estimates import estimate_offsets
from hakuba_api.bus.models import BusStop, Fare, LocalizedText, Timetable, TimetableSource
from hakuba_api.bus.validate import validate_bus

from timetable_vlm.ir import CanonicalRoute, check_monotonic, to_directions


@dataclass(frozen=True)
class CellConflict:
    direction_id: str
    trip_n: int
    stop_idx: int
    stop_name: str
    a_value: str | None
    b_value: str | None


@dataclass
class ConsensusResult:
    route_id: str
    accepted: bool
    route: CanonicalRoute | None
    timetable: Timetable | None
    conflicts: list[CellConflict] = field(default_factory=list[CellConflict])
    mono_errors: list[str] = field(default_factory=list[str])
    validator_errors: list[str] = field(default_factory=list[str])
    stop_mismatches: list[str] = field(default_factory=list[str])
    estimated_offsets: dict[str, dict[int, dict[int, int]]] = field(
        default_factory=dict[str, dict[int, dict[int, int]]]
    )


@dataclass
class RouteReportItem:
    route_id: str
    crop_path: Path | None
    route_a: CanonicalRoute | None
    route_b: CanonicalRoute | None
    consensus: ConsensusResult


def _default_timetable(
    route: CanonicalRoute,
    *,
    season: str,
    source_file: str,
    valid_from: date,
    valid_to: date,
    reviewed: bool,
) -> Timetable:
    directions, blank_served = to_directions(route)
    rid = route.route_id
    return Timetable(
        line_id=f"line-{rid[0]}" if rid else "line-unknown",
        route_id=rid,
        season=season,
        kind="night" if rid in ("kn", "vn") else "day",
        name=LocalizedText(en=f"Route {rid.upper()}", ja=f"{rid.upper()}系統"),
        valid_from=valid_from,
        valid_to=valid_to,
        service_days="daily",
        fare=Fare(adult_jpy=800, child_jpy=400, hv_pass_free=True),
        source=TimetableSource(file=source_file),
        reviewed=reviewed,
        directions=directions,
        blank_times_are_served=blank_served,
    )


def compare_routes(
    route_id: str,
    a: CanonicalRoute | None,
    b: CanonicalRoute | None,
    stops: list[BusStop],
    resort_ids: set[str],
    *,
    season: str = "2026-27",
    source_file: str = "26-27-New-Timetable_v2.pdf",
    valid_from: date = date(2026, 12, 19),
    valid_to: date = date(2027, 3, 31),
    leg_seconds: Callable[[str, str], int | None] | None = None,
) -> ConsensusResult:
    """Require A == B cell-by-cell, monotonic times, and 0 validate_bus errors."""
    if a is None or b is None:
        missing = "A" if a is None else "B"
        return ConsensusResult(
            route_id=route_id,
            accepted=False,
            route=b or a,
            timetable=None,
            validator_errors=[f"{route_id}: extractor {missing} failed to parse"],
        )

    conflicts: list[CellConflict] = []
    stop_mismatches: list[str] = []
    b_dirs = {d.id: d for d in b.directions}
    for da in a.directions:
        db = b_dirs.get(da.id)
        if db is None:
            stop_mismatches.append(f"{da.id}: missing in extractor B")
            continue
        if da.stops != db.stops:
            stop_mismatches.append(f"{da.id}: stop list differs between A and B")
        n_trips = max(len(da.trips), len(db.trips))
        n_stops = max(len(da.stops), len(db.stops))
        for ti in range(n_trips):
            ca = da.trips[ti].cells if ti < len(da.trips) else []
            cb = db.trips[ti].cells if ti < len(db.trips) else []
            for si in range(n_stops):
                va = ca[si] if si < len(ca) else "<MISSING>"
                vb = cb[si] if si < len(cb) else "<MISSING>"
                if va != vb:
                    sname = (
                        db.stops[si]
                        if si < len(db.stops)
                        else (da.stops[si] if si < len(da.stops) else str(si))
                    )
                    conflicts.append(CellConflict(da.id, ti + 1, si, sname, va, vb))

    for db in b.directions:
        if all(da.id != db.id for da in a.directions):
            stop_mismatches.append(f"{db.id}: missing in extractor A")

    mono_errors = check_monotonic(a) + check_monotonic(b)
    candidate_tt = _default_timetable(
        b,
        season=season,
        source_file=source_file,
        valid_from=valid_from,
        valid_to=valid_to,
        reviewed=False,
    )
    validator_errors = validate_bus(stops, [candidate_tt], {source_file}, resort_ids)
    accepted = not conflicts and not stop_mismatches and not mono_errors and not validator_errors

    est_offsets: dict[str, dict[int, dict[int, int]]] = {}
    if leg_seconds is not None and candidate_tt.blank_times_are_served:
        resolve_leg = leg_seconds
        for d in candidate_tt.directions:
            est_offsets[d.id] = {
                tr.n: estimate_offsets(tr, lambda i, j, st=d.stops: resolve_leg(st[i], st[j]))
                for tr in d.trips
            }

    return ConsensusResult(
        route_id=route_id,
        accepted=accepted,
        route=b,
        timetable=candidate_tt if accepted else None,
        conflicts=conflicts,
        mono_errors=mono_errors,
        validator_errors=validator_errors,
        stop_mismatches=stop_mismatches,
        estimated_offsets=est_offsets,
    )


def _fmt_est(start_hhmm: str, offset_s: int) -> str:
    h, m = map(int, start_hhmm.split(":"))
    tot = h * 60 + m + round(offset_s / 60)
    return f"~{tot // 60:02d}:{tot % 60:02d} (+{round(offset_s / 60)}m)"


def render_html_report(items: list[RouteReportItem], out_path: Path) -> None:
    """Write a self-contained HTML visual diff + estimation report."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sections: list[str] = []
    for item in items:
        c = item.consensus
        badge_bg = "#d1e7dd" if c.accepted else "#f8d7da"
        badge_fg = "#0f5132" if c.accepted else "#842029"
        status_label = (
            "ACCEPTED (2-VLM + validate_bus clean)" if c.accepted else "QUARANTINED / CONFLICT"
        )

        img_html = ""
        if item.crop_path is not None and item.crop_path.is_file():
            b64 = base64.b64encode(item.crop_path.read_bytes()).decode("ascii")
            img_html = (
                f'<img src="data:image/png;base64,{b64}" '
                'style="max-width:760px;border:1px solid #ccc;margin:8px 0"/>'
            )

        conflict_map = {(cf.direction_id, cf.trip_n, cf.stop_idx): cf for cf in c.conflicts}
        tables_html = ""
        ref = item.route_b or item.route_a
        if ref is not None:
            for d in ref.directions:
                n_trips = len(d.trips)
                head = "<th>Stop</th>" + "".join(f"<th>Trip {t.n}</th>" for t in d.trips)
                rows_html = ""
                for si, stop in enumerate(d.stops):
                    cells_html = f"<td><b>{si}. {html.escape(stop)}</b></td>"
                    for tr in d.trips:
                        cf = conflict_map.get((d.id, tr.n, si))
                        val = tr.cells[si] if si < len(tr.cells) else None
                        if cf is not None:
                            cells_html += (
                                "<td style='background:#f8d7da;color:#842029;text-align:center'>"
                                f"<b>CONFLICT</b><br/>A:{html.escape(str(cf.a_value))}"
                                f"<br/>B:{html.escape(str(cf.b_value))}</td>"
                            )
                        elif val == "skip":
                            cells_html += (
                                "<td style='background:#e9ecef;color:#6c757d;"
                                "text-align:center'>— (skip)</td>"
                            )
                        elif val is None:
                            est_s = c.estimated_offsets.get(d.id, {}).get(tr.n, {}).get(si)
                            if est_s is not None:
                                first_t = next((x for x in tr.cells if x and x != "skip"), None)
                                est_str = _fmt_est(first_t, est_s) if first_t else "unknown"
                                cells_html += (
                                    "<td style='background:#cfe2ff;color:#084298;"
                                    "text-align:center'>"
                                    f"<b>{est_str}</b><br/><small>blank→estimated</small></td>"
                                )
                            else:
                                cells_html += (
                                    "<td style='background:#fff3cd;color:#664d03;"
                                    "text-align:center'>blank</td>"
                                )
                        else:
                            cells_html += (
                                "<td style='background:#d1e7dd;color:#0f5132;text-align:center'>"
                                f"<b>{html.escape(val)}</b></td>"
                            )
                    rows_html += f"<tr>{cells_html}</tr>"
                tables_html += (
                    f"<h4>Direction: {html.escape(d.id)} ({n_trips} trips)</h4>"
                    "<table border='1' cellpadding='5' "
                    "style='border-collapse:collapse;font-size:12px'>"
                    f"<thead><tr>{head}</tr></thead><tbody>{rows_html}</tbody></table>"
                )

        errs = c.stop_mismatches + c.mono_errors + c.validator_errors
        err_html = (
            "<ul>" + "".join(f"<li><code>{html.escape(e)}</code></li>" for e in errs) + "</ul>"
            if errs
            else ""
        )
        sections.append(
            "<section style='border:1px solid #ddd;padding:16px;"
            "margin-bottom:20px;border-radius:8px'>"
            f"<h2>Route {html.escape(item.route_id.upper())} "
            f"<span style='background:{badge_bg};color:{badge_fg};"
            "padding:3px 8px;border-radius:4px;font-size:13px'>"
            f"{status_label}</span></h2>"
            f"{img_html}{err_html}{tables_html}</section>"
        )

    doc = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<title>Hakuba 2-VLM Timetable Consensus Report</title>"
        "<style>body{font-family:system-ui,sans-serif;max-width:1100px;"
        "margin:24px auto;padding:0 16px}</style>"
        "</head><body>"
        "<h1>Hakuba 2-VLM Timetable Consensus & Estimation Report</h1>"
        + "".join(sections)
        + "</body></html>"
    )
    out_path.write_text(doc, encoding="utf-8")
