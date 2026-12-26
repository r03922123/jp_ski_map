"""Consensus gate, deterministic validation, and self-contained HTML diff report."""

from __future__ import annotations

import base64
import html
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from difflib import SequenceMatcher
from pathlib import Path

from hakuba_api.bus.estimates import estimate_offsets
from hakuba_api.bus.models import BusStop, Fare, LocalizedText, Timetable, TimetableSource, Trip
from hakuba_api.validate import validate_bus

from timetable_vlm.ir import CanonicalRoute, CanonicalTrip, check_monotonic, to_directions

Offsets = dict[str, dict[int, dict[int, int]]]  # direction -> trip -> stop -> seconds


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
    estimated_offsets: Offsets = field(default_factory=Offsets)


@dataclass
class RouteReportItem:
    route_id: str
    crop_path: Path | None
    route_a: CanonicalRoute | None
    route_b: CanonicalRoute | None
    consensus: ConsensusResult
    verified_timetable: Timetable | None = None
    verified_offsets: Offsets = field(default_factory=Offsets)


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


def _stops_equivalent(sa_list: list[str], sb_list: list[str], alias_to_id: dict[str, str]) -> bool:
    """True when stop lists match directly, by stop alias id, or minor OCR typo (>=0.88)."""
    if len(sa_list) != len(sb_list):
        return False
    for sa, sb in zip(sa_list, sb_list, strict=True):
        if sa == sb:
            continue
        ia, ib = alias_to_id.get(sa), alias_to_id.get(sb)
        if ia is not None and ia == ib:
            continue
        if (ia is not None) ^ (ib is not None):
            ratio = SequenceMatcher(None, sa.lower(), sb.lower()).ratio()
            if ratio >= 0.88:
                continue
        return False
    return True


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

    alias_to_id = {alias: s.id for s in stops for alias in s.aliases}
    conflicts: list[CellConflict] = []
    stop_mismatches: list[str] = []
    b_dirs = {d.id: d for d in b.directions}
    for da in a.directions:
        db = b_dirs.get(da.id)
        if db is None:
            stop_mismatches.append(f"{da.id}: missing in extractor B")
            continue
        if not _stops_equivalent(da.stops, db.stops, alias_to_id):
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

    return ConsensusResult(
        route_id=route_id,
        accepted=accepted,
        route=b,
        timetable=candidate_tt if accepted else None,
        conflicts=conflicts,
        mono_errors=mono_errors,
        validator_errors=validator_errors,
        stop_mismatches=stop_mismatches,
        estimated_offsets=estimate_blanks(candidate_tt, leg_seconds),
    )


def estimate_blanks(
    table: Timetable, leg_seconds: Callable[[str, str], int | None] | None
) -> Offsets:
    """Road-time offsets for the times a table leaves blank; {} without a router or blanks."""
    if leg_seconds is None or not table.blank_times_are_served:
        return {}
    leg = leg_seconds
    return {
        d.id: {
            tr.n: estimate_offsets(tr, lambda i, j, st=d.stops: leg(st[i], st[j])) for tr in d.trips
        }
        for d in table.directions
    }


def _fmt_est(start_hhmm: str, offset_s: int) -> str:
    h, m = map(int, start_hhmm.split(":"))
    tot = h * 60 + m + round(offset_s / 60)
    return f"~{tot // 60:02d}:{tot % 60:02d} (+{round(offset_s / 60)}m)"


def _td(background: str, color: str, body: str) -> str:
    return f"<td style='background:{background};color:{color};text-align:center'>{body}</td>"


SKIP = _td("#e9ecef", "#6c757d", "— (skip)")
BLANK = _td("#fff3cd", "#664d03", "blank")


def _printed(time: str) -> str:
    return _td("#d1e7dd", "#0f5132", f"<b>{html.escape(time)}</b>")


def _estimated(time: str, note: str) -> str:
    return _td("#cfe2ff", "#084298", f"<b>{time}</b><br/><small>{note}</small>")


def _table(heading: str, trips: list[int], stops: list[str], cells: list[list[str]]) -> str:
    """`cells[stop][trip]` are ready-made <td>s."""
    head = "<th>Stop</th>" + "".join(f"<th>Trip {n}</th>" for n in trips)
    rows = "".join(
        f"<tr><td><b>{i}. {html.escape(stop)}</b></td>{''.join(row)}</tr>"
        for i, (stop, row) in enumerate(zip(stops, cells, strict=True))
    )
    return (
        f"<h4>{heading} ({len(trips)} trips)</h4>"
        "<table border='1' cellpadding='5' "
        "style='border-collapse:collapse;font-size:12px'>"
        f"<thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>"
    )


def _verified_cell(trip: Trip, stop: int, offsets: dict[int, int]) -> str:
    if stop in trip.skips:
        return SKIP
    time = trip.times[stop] if stop < len(trip.times) else None
    if time is not None:
        return _printed(time)
    first = next((t for i, t in enumerate(trip.times) if t and i not in trip.skips), None)
    if first is None or stop not in offsets:
        return BLANK
    return _estimated(_fmt_est(first, offsets[stop]), "Valhalla estimated")


def _vlm_cell(
    trip: CanonicalTrip, stop: int, offsets: dict[int, int], conflict: CellConflict | None
) -> str:
    value = trip.cells[stop] if stop < len(trip.cells) else None
    first = next((x for x in trip.cells if x and x != "skip"), None)
    estimate = _fmt_est(first, offsets[stop]) if first and stop in offsets else None
    if conflict is not None:
        a = html.escape(str(conflict.a_value))
        if value is None and estimate is not None:
            return _td(
                "#e7f1ff",
                "#084298",
                f"<b>{estimate}</b><br/><small>blank→estimated (B)</small>"
                "<div style='margin-top:3px;padding:1px 4px;"
                "background:#f8d7da;color:#842029;border-radius:3px;"
                f"font-size:11px'>CONFLICT A:{a} vs B:blank</div>",
            )
        b = html.escape(str(conflict.b_value))
        return _td("#f8d7da", "#842029", f"<b>CONFLICT</b><br/>A:{a}<br/>B:{b}")
    if value == "skip":
        return SKIP
    if value is not None:
        return _printed(value)
    return BLANK if estimate is None else _estimated(estimate, "blank→estimated")


def _verified_tables(table: Timetable, offsets: Offsets) -> str:
    return "".join(
        _table(
            f"Verified Direction: {html.escape(d.id)}",
            [t.n for t in d.trips],
            d.stops,
            [
                [_verified_cell(t, i, offsets.get(d.id, {}).get(t.n, {})) for t in d.trips]
                for i in range(len(d.stops))
            ],
        )
        for d in table.directions
    )


def _vlm_tables(route: CanonicalRoute, result: ConsensusResult) -> str:
    conflicts = {(c.direction_id, c.trip_n, c.stop_idx): c for c in result.conflicts}
    return "".join(
        _table(
            f"Direction: {html.escape(d.id)}",
            [t.n for t in d.trips],
            d.stops,
            [
                [
                    _vlm_cell(
                        t,
                        i,
                        result.estimated_offsets.get(d.id, {}).get(t.n, {}),
                        conflicts.get((d.id, t.n, i)),
                    )
                    for t in d.trips
                ]
                for i in range(len(d.stops))
            ],
        )
        for d in route.directions
    )


def _section(item: RouteReportItem) -> str:
    c = item.consensus
    verified = item.verified_timetable
    if verified is not None and not verified.reviewed:
        verified = None
    if verified is not None:
        background, color = "#d1e7dd", "#0f5132"
        status = "VERIFIED & COMMITTED IN REPO (2026-27)"
    elif c.accepted:
        background, color = "#d1e7dd", "#0f5132"
        status = "ACCEPTED (2-VLM + validate_bus clean)"
    else:
        background, color = "#f8d7da", "#842029"
        status = "QUARANTINED / CONFLICT"

    image = ""
    if item.crop_path is not None and item.crop_path.is_file():
        b64 = base64.b64encode(item.crop_path.read_bytes()).decode("ascii")
        image = (
            f'<img src="data:image/png;base64,{b64}" '
            'style="max-width:760px;border:1px solid #ccc;margin:8px 0"/>'
        )

    errors = c.stop_mismatches + c.mono_errors + c.validator_errors
    body = "".join(f"<li><code>{html.escape(e)}</code></li>" for e in errors)
    if errors:
        body = f"<ul>{body}</ul>"
    if route := item.route_b or item.route_a:
        body += _vlm_tables(route, c)
    if verified is not None:
        body = (
            f"{_verified_tables(verified, item.verified_offsets)}"
            "<details style='margin-top:12px'>"
            "<summary style='cursor:pointer;font-weight:600;color:#495057'>"
            f"Raw 2-VLM Consensus Comparison ({len(c.conflicts)} cell diffs resolved)"
            f"</summary>{body}</details>"
        )
    return (
        "<section style='border:1px solid #ddd;padding:16px;"
        "margin-bottom:20px;border-radius:8px'>"
        f"<h2>Route {html.escape(item.route_id.upper())} "
        f"<span style='background:{background};color:{color};"
        "padding:3px 8px;border-radius:4px;font-size:13px'>"
        f"{status}</span></h2>"
        f"{image}{body}</section>"
    )


def render_html_report(items: list[RouteReportItem], out_path: Path) -> None:
    """Write a self-contained HTML visual diff + estimation report."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    doc = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<title>Hakuba 2-VLM Timetable Consensus Report</title>"
        "<style>body{font-family:system-ui,sans-serif;max-width:1100px;"
        "margin:24px auto;padding:0 16px}</style>"
        "</head><body>"
        "<h1>Hakuba 2-VLM Timetable Consensus & Estimation Report</h1>"
        + "".join(_section(item) for item in items)
        + "</body></html>"
    )
    out_path.write_text(doc, encoding="utf-8")
