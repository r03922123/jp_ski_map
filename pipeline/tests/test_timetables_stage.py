"""Deterministic offline replay test for the timetables pipeline stage (no MLX, no network)."""

from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path
from typing import Any

import pymupdf
import pytest

from hakuba_pipeline.runner import Stage, run
from hakuba_pipeline.stages import timetables

VLM_ROOT = Path(__file__).resolve().parents[2] / "ml" / "timetable_vlm" / "src"
if str(VLM_ROOT) not in sys.path:
    sys.path.insert(0, str(VLM_ROOT))

from timetable_vlm.extractors import (  # noqa: E402
    PADDLE_MODEL_ID,
    PADDLE_REVISION,
    QWEN_4B_MODEL_ID,
    QWEN_4B_REVISION,
    cache_key,
    qwen_prompt,
)
from timetable_vlm.pdf_crop import find_route_crops  # noqa: E402


def _make_synthetic_g1_pdf(path: Path) -> bytes:
    """Create a tiny vector PDF with a G1 Bus Stop/バス停 header and contiguous grid."""
    doc: Any = pymupdf.open()
    page: Any = doc.new_page(width=400, height=300)
    page.insert_text((18, 28), "G1")
    page.insert_text((18, 42), "Bus Stop/バス停", fontname="japan")
    page.insert_text((170, 42), "1")
    page.insert_text((210, 42), "2")
    stops = ["Hakuba Highland Hotel", "Hotel Hakuba"]
    for i, name in enumerate(stops):
        y = 60 + i * 20
        page.draw_line((16, y - 8), (300, y - 8))
        page.insert_text((18, y + 4), name)
        page.insert_text((150, y + 4), "▲" if i == 0 else "●", fontname="japan")
        if i == 0:
            page.insert_text((170, y + 4), "08:00")
            page.insert_text((210, y + 4), "09:00")
        page.insert_text((250, y + 4), "●" if i == 0 else "▲", fontname="japan")
    page.insert_text((275, 80 + 4), "13:45")
    page.draw_line((16, 92), (300, 92))
    data = doc.tobytes()
    path.write_bytes(data)
    return data


def test_timetables_stage_offline_replay_is_byte_identical(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = tmp_path / "pipe"
    store = tmp_path / "store"
    (root / "seeds").mkdir(parents=True)
    (root / "seeds" / "hakuba.toml").write_text('[shuttle]\nurl = "https://x.test"\n')
    (root / "out" / "crawl").mkdir(parents=True)
    store.mkdir(parents=True)

    pdf_bytes = _make_synthetic_g1_pdf(tmp_path / "g1.pdf")
    pdf_sha = hashlib.sha256(pdf_bytes).hexdigest()
    (store / pdf_sha).write_bytes(pdf_bytes)

    manifest: dict[str, Any] = {
        "season": "2026-27",
        "pageUrl": "https://x.test",
        "lineResorts": {},
        "assets": [
            {
                "url": "https://x.test/26-27-New-Timetable_v2.pdf",
                "file": "26-27-New-Timetable_v2.pdf",
                "sha256": pdf_sha,
                "season": "2026-27",
            }
        ],
        "myMaps": [],
    }
    (root / "out" / "crawl" / "sources.json").write_text(json.dumps(manifest))

    # Pre-seed VLM cache keys matching the rendered crop
    crops = find_route_crops(store / pdf_sha, tmp_path / "probe_crops")
    assert [c.route_id for c in crops] == ["g1"]
    img_sha = crops[0].image_sha256
    vlm_cache = store / "vlm_cache"
    vlm_cache.mkdir()

    paddle_otsl = (
        "<fcel>Bus Stop/バス停<lcel><fcel>1<fcel>2<fcel>1<nl>"
        "<fcel>Hakuba Highland Hotel<fcel>▲<fcel>8:00<fcel>9:00<fcel>●<ecel><nl>"
        "<fcel>Hotel Hakuba<fcel>●<ecel><ecel><fcel>▲<fcel>13:45<nl>"
    )
    qwen_json = json.dumps(
        {
            "stops": ["Hakuba Highland Hotel", "Hotel Hakuba"],
            "outward": [["08:00", ""], ["09:00", ""]],
            "return": {"bottom_to_top": True, "trips": [["", "13:45"]]},
        }
    )
    pkey = cache_key(PADDLE_MODEL_ID, PADDLE_REVISION, "Table Recognition:", img_sha)
    qkey = cache_key(QWEN_4B_MODEL_ID, QWEN_4B_REVISION, qwen_prompt("g1"), img_sha)
    (vlm_cache / f"{pkey}.json").write_text(json.dumps({"raw_text": paddle_otsl}))
    (vlm_cache / f"{qkey}.json").write_text(json.dumps({"raw_text": qwen_json}))

    monkeypatch.setenv("HAKUBA_PIPELINE_ROUTES", "g1")
    stages = [Stage.of(timetables)]
    first = run(stages, root=root, store=store, offline=True)
    assert first.ran == ["timetables"]
    tt_file = root / "out" / "timetables" / "timetables" / "2026-27" / "line-g-g1.json"
    assert tt_file.is_file()
    tt_data = json.loads(tt_file.read_text())
    assert tt_data["blankTimesAreServed"] is True
    assert tt_data["reviewed"] is False
    snap1 = tt_file.read_bytes()

    # Second clean offline replay must yield byte-identical timetable JSON
    shutil.rmtree(root / "out" / "timetables")
    second = run(stages, root=root, store=store, offline=True)
    assert second.ran == ["timetables"]
    assert tt_file.read_bytes() == snap1
