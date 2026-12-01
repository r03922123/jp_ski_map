"""Universal vector-PDF route cropper using 'Bus Stop/バス停' headers and grid stepping."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pymupdf
from PIL import Image

ROUTE_BADGE_RE = re.compile(r"^(?:[A-Z]\d{1,2}|KN|GO|HAS)$")
FREQUENCY_HINTS = ("runs every", "continuous shuttle", "時刻表はありません")
DEFAULT_IGNORED_ROUTES = frozenset({"has"})


@dataclass(frozen=True)
class RouteCrop:
    route_id: str
    page_index: int
    bbox: tuple[float, float, float, float]
    kind: str  # "timetable" | "frequency_only"
    image_path: Path | None = None
    image_sha256: str = ""


def _cluster_columns(xs: list[float], gap: float = 90.0) -> list[float]:
    if not xs:
        return []
    clusters: list[list[float]] = []
    for x in sorted(xs):
        if not clusters or x - clusters[-1][-1] > gap:
            clusters.append([x])
        else:
            clusters[-1].append(x)
    return [min(c) for c in clusters]


def _col_index(x: float, col_starts: list[float]) -> int:
    return min(range(len(col_starts)), key=lambda i: abs(x - col_starts[i]))


def step_contiguous_grid_bottom(
    horizontals: list[tuple[float, float]],
    start_y: float,
    max_y: float,
    max_gap: float = 25.0,
) -> float:
    """Walk down contiguous horizontal table borders and stop before gaps (e.g., Taxi block)."""
    ys = sorted(
        {round(y, 1) for y0, y1 in horizontals for y in (y0, y1) if start_y - 2.0 <= y < max_y}
    )
    if not ys:
        return min(start_y + 40.0, max_y)
    cur = ys[0]
    for y in ys[1:]:
        if y - cur > max_gap:
            break
        cur = y
    return cur


def _extract_headers(page: Any) -> list[Any]:
    raw_headers = page.search_for("Bus Stop/バス停")
    headers: list[Any] = []
    for h in sorted(raw_headers, key=lambda r: (r.y0, r.x0)):
        if not any(abs(h.y0 - ex.y0) < 4.0 and abs(h.x0 - ex.x0) < 60.0 for ex in headers):
            headers.append(h)
    return headers


def find_route_crops(
    pdf_path: Path,
    out_dir: Path | None = None,
    *,
    dpi: int = 300,
    max_side: int = 1024,
    ignored_routes: frozenset[str] = DEFAULT_IGNORED_ROUTES,
) -> list[RouteCrop]:
    """Locate every shuttle route table in a vector PDF and optionally render 300 DPI PNG crops."""
    doc: Any = pymupdf.open(pdf_path)
    if out_dir is not None:
        out_dir.mkdir(parents=True, exist_ok=True)

    crops: list[RouteCrop] = []
    for page_idx, page in enumerate(doc):
        headers = _extract_headers(page)
        if not headers:
            continue
        col_starts = _cluster_columns([float(h.x0) for h in headers])
        words: list[Any] = page.get_text("words")
        drawings: list[Any] = page.get_drawings()
        horiz_rects = [
            d["rect"] for d in drawings if d["rect"].width > 120.0 and d["rect"].height < 15.0
        ]

        tables: list[tuple[int, Any, str | None, float]] = []
        for h in sorted(headers, key=lambda r: (_col_index(float(r.x0), col_starts), float(r.y0))):
            col = _col_index(float(h.x0), col_starts)
            col_x0 = col_starts[col]
            cands = [
                w
                for w in words
                if col_x0 - 5.0 <= float(w[0]) <= col_x0 + 20.0
                and float(h.y0) - 25.0 <= float(w[1]) <= float(h.y0) + 2.0
                and ROUTE_BADGE_RE.fullmatch(str(w[4]).strip())
            ]
            badge = str(max(cands, key=lambda w: float(w[1]))[4]).strip().lower() if cands else None
            badge_y0 = float(max(cands, key=lambda w: float(w[1]))[1]) if cands else float(h.y0)
            tables.append((col, h, badge, badge_y0))

        grouped: list[tuple[int, str, float, float, list[Any]]] = []
        for col, h, badge, badge_y0 in tables:
            top_cand = badge_y0 - 2.0 if badge is not None else float(h.y0) - 12.0
            if badge is not None and (
                not grouped or grouped[-1][1] != badge or grouped[-1][0] != col
            ):
                grouped.append((col, badge, max(0.0, top_cand), badge_y0, [h]))
            elif grouped and grouped[-1][0] == col:
                grouped[-1][4].append(h)

        for idx, (col, route_id, top_y, _badge_y0, sub_headers) in enumerate(grouped):
            if route_id in ignored_routes:
                continue
            col_x0 = col_starts[col]
            col_x1 = (
                col_starts[col + 1] - 6.0
                if col + 1 < len(col_starts)
                else float(page.rect.width) - 4.0
            )
            next_top = (
                grouped[idx + 1][2] - 0.5
                if idx + 1 < len(grouped) and grouped[idx + 1][0] == col
                else float(page.rect.height) - 2.0
            )
            last_h = sub_headers[-1]
            col_lines = [
                (float(r.y0), float(r.y1))
                for r in horiz_rects
                if col_x0 - 15.0 <= float(r.x0) <= col_x0 + 80.0
            ]
            bottom_y = step_contiguous_grid_bottom(col_lines, float(last_h.y0), next_top) + 2.0
            bx0 = max(0.0, col_x0 - 8.0)
            by0 = top_y
            bx1 = col_x1
            by1 = min(float(page.rect.height), bottom_y)
            clip_rect = pymupdf.Rect(bx0, by0, bx1, by1)

            snippet = str(page.get_text("text", clip=clip_rect)).lower()
            kind = (
                "frequency_only"
                if any(hint in snippet for hint in FREQUENCY_HINTS)
                else "timetable"
            )
            if kind == "frequency_only" and route_id in ignored_routes:
                continue

            img_path: Path | None = None
            img_sha = ""
            if out_dir is not None:
                pix = page.get_pixmap(clip=clip_rect, dpi=dpi)
                img_path = out_dir / f"{route_id}.png"
                if max(pix.width, pix.height) > max_side:
                    pil = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                    pil.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
                    pil.save(img_path)
                else:
                    pix.save(img_path)
                img_sha = hashlib.sha256(img_path.read_bytes()).hexdigest()

            crops.append(
                RouteCrop(
                    route_id=route_id,
                    page_index=page_idx,
                    bbox=(round(bx0, 1), round(by0, 1), round(bx1, 1), round(by1, 1)),
                    kind=kind,
                    image_path=img_path,
                    image_sha256=img_sha,
                )
            )
    return crops
