"""CLI runner: PDF crop -> sequential PaddleOCR-VL + Qwen3-VL -> consensus -> HTML report."""

from __future__ import annotations

import argparse
import json
from collections.abc import Callable
from functools import cache
from pathlib import Path

from hakuba_api.bus.estimates import estimate_offsets
from hakuba_api.bus.models import Timetable
from hakuba_api.bus.store import load_stops, load_timetables, stop_by_alias
from hakuba_api.catalog.store import load_resorts

from timetable_vlm.consensus import RouteReportItem, compare_routes, render_html_report
from timetable_vlm.extractors import (
    PADDLE_MODEL_ID,
    PADDLE_REVISION,
    QWEN_4B_MODEL_ID,
    QWEN_4B_REVISION,
    QWEN_8B_MODEL_ID,
    QWEN_8B_REVISION,
    PaddleOCRVLExtractor,
    Qwen3VLExtractor,
)
from timetable_vlm.paths import OUT
from timetable_vlm.pdf_crop import find_route_crops


def _valhalla_leg_fn(tiles: Path | None) -> Callable[[str, str], int | None] | None:
    if tiles is None or not tiles.is_file():
        return None
    from hakuba_api.routing.client import NoRouteError, ValhallaClient

    stops = stop_by_alias()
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

    crops_dir = args.out_dir / "crops"
    crops = find_route_crops(args.pdf, crops_dir)
    if args.only:
        keep = {r.strip().lower() for r in args.only.split(",") if r.strip()}
        crops = [c for c in crops if c.route_id in keep]

    batch_items = [
        (c.route_id, c.image_path)
        for c in crops
        if c.kind == "timetable" and c.image_path is not None
    ]

    ext_b = PaddleOCRVLExtractor(PADDLE_MODEL_ID, PADDLE_REVISION)
    res_b = ext_b.extract_batch(batch_items, cache_dir=args.cache_dir, offline=args.offline)

    q_id = QWEN_8B_MODEL_ID if args.tiebreaker_model else QWEN_4B_MODEL_ID
    q_rev = QWEN_8B_REVISION if args.tiebreaker_model else QWEN_4B_REVISION
    ext_a = Qwen3VLExtractor(q_id, q_rev)
    res_a = ext_a.extract_batch(batch_items, cache_dir=args.cache_dir, offline=args.offline)

    stops = load_stops()
    resort_ids = {r.id for r in load_resorts()}
    leg_fn = _valhalla_leg_fn(args.tiles)
    verified_by_route: dict[str, Timetable] = {
        t.route_id: t for t in load_timetables() if t.season == "2026-27" and t.reviewed
    }
    report_items: list[RouteReportItem] = []
    summary: list[dict[str, object]] = []

    for c in crops:
        if c.kind != "timetable":
            continue
        ra, rb = res_a.get(c.route_id), res_b.get(c.route_id)
        cons = compare_routes(
            c.route_id,
            ra,
            rb,
            stops,
            resort_ids,
            source_file=args.pdf.name,
            leg_seconds=leg_fn,
        )
        v_tt = verified_by_route.get(c.route_id)
        v_offsets: dict[str, dict[int, dict[int, int]]] = {}
        if v_tt is not None and leg_fn is not None and v_tt.blank_times_are_served:
            for d in v_tt.directions:
                v_offsets[d.id] = {
                    tr.n: estimate_offsets(tr, lambda i, j, st=d.stops, fn=leg_fn: fn(st[i], st[j]))
                    for tr in d.trips
                }
        report_items.append(
            RouteReportItem(
                c.route_id,
                c.image_path,
                ra,
                rb,
                cons,
                verified_timetable=v_tt,
                verified_offsets=v_offsets,
            )
        )
        summary.append(
            {
                "route_id": c.route_id,
                "accepted": cons.accepted,
                "verified_in_repo": v_tt is not None,
                "conflicts": len(cons.conflicts),
                "validator_errors": len(cons.validator_errors),
                "estimated_directions": list(cons.estimated_offsets.keys()),
            }
        )

    render_html_report(report_items, args.report)
    print(json.dumps({"report": str(args.report), "routes": summary}, indent=2))


if __name__ == "__main__":
    main()
