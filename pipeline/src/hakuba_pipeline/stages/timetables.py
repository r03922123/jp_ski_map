"""Compile season timetable PDFs using cached local 2-VLM consensus and Valhalla estimates."""

from __future__ import annotations

import hashlib
import os
import sys
from collections.abc import Mapping
from pathlib import Path

from hakuba_api.bus.check_sources import SourcesManifest
from hakuba_api.bus.estimates import build_estimate_artifact
from hakuba_api.bus.store import load_stops
from hakuba_api.catalog.store import load_resorts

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
    from timetable_vlm.extractors import (
        PADDLE_MODEL_ID,
        PADDLE_REVISION,
        QWEN_4B_MODEL_ID,
        QWEN_4B_REVISION,
        Extractor,
        PaddleOCRVLExtractor,
        Qwen3VLExtractor,
    )
    from timetable_vlm.pdf_crop import find_route_crops

    manifest = SourcesManifest.model_validate_json((inputs["crawl"] / "sources.json").read_text())
    pdf_name, pdf_sha = _season_pdf_asset(manifest)
    store = snapshot_dir()
    pdf_bytes_path = store / pdf_sha
    if not pdf_bytes_path.is_file():
        raise FileNotFoundError(f"snapshot {pdf_sha} for {pdf_name} missing in {store}")
    if hashlib.sha256(pdf_bytes_path.read_bytes()).hexdigest() != pdf_sha:
        raise ValueError(f"snapshot {pdf_sha} for {pdf_name} failed hash check")

    # Render crops into a temporary working folder or out/crops so outputs stay clean
    crops_dir = out / "crops"
    crops = find_route_crops(pdf_bytes_path, crops_dir)
    only_env = os.environ.get("HAKUBA_PIPELINE_ROUTES")
    if only_env:
        keep = {r.strip().lower() for r in only_env.split(",") if r.strip()}
        crops = [c for c in crops if c.route_id in keep]

    batch = [
        (c.route_id, c.image_path)
        for c in crops
        if c.kind == "timetable" and c.image_path is not None
    ]
    vlm_cache = store / "vlm_cache"
    is_offline = offline_mode()
    ext_b: Extractor = PaddleOCRVLExtractor(PADDLE_MODEL_ID, PADDLE_REVISION)
    ext_a: Extractor = Qwen3VLExtractor(QWEN_4B_MODEL_ID, QWEN_4B_REVISION)
    res_b = ext_b.extract_batch(batch, cache_dir=vlm_cache, offline=is_offline)
    res_a = ext_a.extract_batch(batch, cache_dir=vlm_cache, offline=is_offline)

    stops = load_stops()
    resort_ids = {r.id for r in load_resorts()}
    season_dir = out / "timetables" / manifest.season
    season_dir.mkdir(parents=True, exist_ok=True)
    estimates_dir = out / "estimates" / manifest.season
    tiles_env = os.environ.get("VALHALLA_TILES")
    tiles_path = Path(tiles_env) if tiles_env else None
    stops_file = Path(__file__).resolve().parents[4] / "data" / "bus_stops.json"

    report_items: list[RouteReportItem] = []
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
            season=manifest.season,
            source_file=pdf_name,
        )
        report_items.append(RouteReportItem(c.route_id, c.image_path, ra, rb, cons))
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
