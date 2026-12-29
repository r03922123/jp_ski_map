"""CLI runner: PDF crop -> sequential PaddleOCR-VL + Qwen3-VL -> consensus -> HTML report."""

from __future__ import annotations

import argparse
import json
from collections.abc import Callable
from functools import cache
from pathlib import Path

from hakuba_api.bus.models import Timetable, load_stops, load_timetables
from hakuba_api.catalog import load_resorts

from timetable_vlm.compare import fact_metrics
from timetable_vlm.consensus import (
    RouteReportItem,
    compare_routes,
    estimate_blanks,
    render_html_report,
)
from timetable_vlm.extractors import QWEN_4B, QWEN_8B, read_timetables
from timetable_vlm.paths import OUT
from timetable_vlm.printed import APP_ID
from timetable_vlm.target import to_target


def _valhalla_leg_fn(tiles: Path | None) -> Callable[[str, str], int | None] | None:
    if tiles is None or not tiles.is_file():
        return None
    from hakuba_api.routing.client import NoRouteError, ValhallaClient

    stops = {alias: s for s in load_stops() for alias in s.aliases}
    client = ValhallaClient("", tiles=str(tiles.resolve()))

    @cache
    def duration(origin: str, destination: str) -> int | None:
        sa, sb = stops.get(origin), stops.get(destination)
        if sa is None or sb is None or sa.coord is None or sb.coord is None:
            return None
        if sa.coord == sb.coord:
            return 0
        try:
            return client.route("bus", sa.coord, sb.coord).duration_s
        except NoRouteError:
            return None

    return duration


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path, help="Full-season timetable PDF")
    parser.add_argument("--only", help="Comma-separated route ids, e.g. g1,g9,kn,r1")
    parser.add_argument("--out-dir", type=Path, default=OUT / "2026-27")
    parser.add_argument("--cache-dir", type=Path, default=OUT / "vlm_cache")
    parser.add_argument("--report", type=Path, default=OUT / "report-2026-27.html")
    parser.add_argument(
        "--tiles", type=Path, help="Optional valhalla_tiles.tar for blank estimates"
    )
    parser.add_argument(
        "--tiebreaker-model", action="store_true", help="Use Qwen3-VL-8B instead of 4B"
    )
    parser.add_argument(
        "--offline", action="store_true", help="Replay from cached VLM outputs only"
    )
    args = parser.parse_args()

    readings = read_timetables(
        args.pdf,
        args.out_dir / "crops",
        args.cache_dir,
        only=args.only,
        offline=args.offline,
        qwen=QWEN_8B if args.tiebreaker_model else QWEN_4B,
    )
    if not readings:
        parser.error("no timetable crops found")
    stops = load_stops()
    resort_ids = {r.id for r in load_resorts()}
    leg_fn = _valhalla_leg_fn(args.tiles)
    verified_by_route: dict[str, list[Timetable]] = {}
    for table in load_timetables():
        if table.season == "2026-27" and table.reviewed:
            verified_by_route.setdefault(table.route_id, []).append(table)
    report_items: list[RouteReportItem] = []
    summary: list[dict[str, object]] = []

    for r in readings:
        cons = compare_routes(
            r.route_id,
            r.a,
            r.b,
            stops,
            resort_ids,
            source_file=args.pdf.name,
            leg_seconds=leg_fn,
        )
        references = verified_by_route.get(APP_ID.get(r.route_id, r.route_id), [])
        verified = references[-1] if references else None
        prediction: dict[str, object] = (
            to_target(cons.timetable) if cons.timetable else {"directions": []}
        )
        report_items.append(
            RouteReportItem(
                r.route_id,
                r.crop_path,
                r.a,
                r.b,
                cons,
                verified_timetable=verified,
                verified_offsets=estimate_blanks(verified, leg_fn) if verified else {},
            )
        )
        summary.append(
            {
                "route_id": r.route_id,
                "accepted": cons.accepted,
                "metrics_by_period": [
                    {"from": str(t.valid_from), **fact_metrics(prediction, to_target(t))}
                    for t in references
                ],
                "verified_in_repo": verified is not None,
                "conflicts": len(cons.conflicts),
                "validator_errors": len(cons.validator_errors),
                "estimated_directions": list(cons.estimated_offsets.keys()),
            }
        )

    render_html_report(report_items, args.report)
    print(json.dumps({"report": str(args.report), "routes": summary}, indent=2))


if __name__ == "__main__":
    main()
