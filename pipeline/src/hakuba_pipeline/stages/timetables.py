"""Compile season timetable PDFs using cached local 2-VLM consensus and Valhalla estimates."""

from __future__ import annotations

import hashlib
import os
import sys
from collections.abc import Mapping
from pathlib import Path

from hakuba_api.bus.estimates import build_estimate_artifact
from hakuba_api.bus.models import SourcesManifest, load_stops
from hakuba_api.catalog import load_resorts

from hakuba_pipeline.runner import offline_mode, snapshot_dir

VERSION = "1"
INPUTS = ("crawl", "seeds/hakuba.toml")
NETWORK = False

_VLM_ROOT = Path(__file__).resolve().parents[4] / "ml" / "timetable_vlm" / "src"
if str(_VLM_ROOT) not in sys.path:
    sys.path.insert(0, str(_VLM_ROOT))


def _season_pdf_asset(manifest: SourcesManifest) -> tuple[str, str]:
    """Return (filename, sha256) for the newest season timetable PDF in sources.json."""
    candidates = [
        a
        for a in manifest.assets
        if a.file.lower().endswith(".pdf") and "timetable" in a.file.lower()
    ]
    if not candidates:
        raise FileNotFoundError("no timetable PDF asset in crawl/sources.json")
    chosen = max(candidates, key=lambda a: (a.season or "", a.file))
    return chosen.file, chosen.sha256


def run(inputs: Mapping[str, Path], out: Path) -> None:
    from timetable_vlm.consensus import RouteReportItem, compare_routes, render_html_report
    from timetable_vlm.extractors import read_timetables

    manifest = SourcesManifest.model_validate_json((inputs["crawl"] / "sources.json").read_text())
    pdf_name, pdf_sha = _season_pdf_asset(manifest)
    store = snapshot_dir()
    pdf_bytes_path = store / pdf_sha
    if not pdf_bytes_path.is_file():
        raise FileNotFoundError(f"snapshot {pdf_sha} for {pdf_name} missing in {store}")
    if hashlib.sha256(pdf_bytes_path.read_bytes()).hexdigest() != pdf_sha:
        raise ValueError(f"snapshot {pdf_sha} for {pdf_name} failed hash check")

    readings = read_timetables(
        pdf_bytes_path,
        out / "crops",
        store / "vlm_cache",
        only=os.environ.get("HAKUBA_PIPELINE_ROUTES"),
        offline=offline_mode(),
    )

    stops = load_stops()
    resort_ids = {r.id for r in load_resorts()}
    season_dir = out / "timetables" / manifest.season
    season_dir.mkdir(parents=True, exist_ok=True)
    estimates_dir = out / "estimates" / manifest.season
    tiles_env = os.environ.get("VALHALLA_TILES")
    tiles_path = Path(tiles_env) if tiles_env else None
    stops_file = Path(__file__).resolve().parents[4] / "data" / "bus_stops.json"

    report_items: list[RouteReportItem] = []
    for r in readings:
        cons = compare_routes(
            r.route_id,
            r.a,
            r.b,
            stops,
            resort_ids,
            season=manifest.season,
            source_file=pdf_name,
        )
        report_items.append(RouteReportItem(r.route_id, r.crop_path, r.a, r.b, cons))
        if cons.accepted and cons.timetable is not None:
            tt_path = season_dir / f"{cons.timetable.line_id}-{cons.timetable.route_id}.json"
            tt_path.write_text(cons.timetable.model_dump_json(by_alias=True, indent=2) + "\n")
            if (
                tiles_path is not None
                and tiles_path.is_file()
                and cons.timetable.blank_times_are_served
                and cons.timetable.reviewed
            ):
                fixed = {d.id for d in cons.timetable.directions if not d.variable_stop_order}
                if fixed:
                    estimates_dir.mkdir(parents=True, exist_ok=True)
                    art = build_estimate_artifact(tt_path, stops_file, tiles_path, fixed)
                    (estimates_dir / tt_path.name).write_text(
                        art.model_dump_json(by_alias=True, indent=2) + "\n"
                    )

    render_html_report(report_items, out / "conflicts_report.html")
