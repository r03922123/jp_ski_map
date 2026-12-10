"""Labels for the vision model, read from the season PDF's own text layer (no model, no typing).

Run: uv run python -m timetable_vlm.printed PATH/TO/26-27-New-Timetable_v2.pdf
Writes out/printed/<route>.{png,json} (gitignored: third-party poster) and printed_manifest.json.

The app's timetables are not what the poster prints: they reverse upward columns, resolve stop
names and leave some stops out. A vision model must be graded on what it can see, so these labels
keep the printed rows, columns and order. The PubTables-1M method: align the PDF's text with the
table's ruled lines, and keep a table only when automatic checks find no problem.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import unicodedata
from itertools import pairwise
from pathlib import Path
from statistics import median
from typing import Any

import pymupdf

from timetable_vlm.ir import DASH_TOKENS
from timetable_vlm.paths import GOLD_DIR, MANIFEST, PRINTED, SOURCES
from timetable_vlm.pdf_crop import find_route_crops

Box = tuple[float, float, float, float]
Table = dict[str, Any]
# Unseen until test time. Whole lines, not random images, so a test route's layout, stop names and
# times are never in training or validation; e, n, r and t hold 1-4 routes each.
TEST_LINES = ["line-e", "line-n", "line-r", "line-t"]
VALID_LINES = ["line-i"]  # picks training settings; a whole line for the same reason
TIME_RE = re.compile(r"\d{1,2}:\d{2}")
TRIP_RE = re.compile(r"(\d{1,2})(?:-(\d))?\D*$")  # "7", or "7-2●" for a split trip
STRIKE = "̶"  # some drawn dashes leave this zero-width mark after an unrelated time
LINE_OF = {"go": "line-gurutto", "kn": "line-konayuki"}
APP_ID = {"go": "gurutto", "kn": "konayuki"}
DPI = 300


def split_of(line_id: str) -> str:
    if line_id in TEST_LINES:
        return "test"
    return "valid" if line_id in VALID_LINES else "train"


def _words(page: Any, box: Box) -> list[tuple[float, float, str]]:
    """(centre x, centre y, text) of each word or dash whose centre is in the box."""
    out: list[tuple[float, float, str]] = []

    def add(chars: list[dict[str, Any]]) -> None:
        if not chars:
            return
        x = (chars[0]["bbox"][0] + chars[-1]["bbox"][2]) / 2
        y = (chars[0]["bbox"][1] + chars[0]["bbox"][3]) / 2
        if box[0] <= x < box[2] and box[1] <= y < box[3]:
            out.append((x, y, unicodedata.normalize("NFKC", "".join(c["c"] for c in chars))))

    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            word: list[dict[str, Any]] = []
            for c in (c for span in line["spans"] for c in span["chars"]):
                far = word and c["bbox"][0] - word[-1]["bbox"][2] > 3
                if c["c"] == STRIKE:
                    continue
                if c["c"].isspace() or far:
                    add(word)
                    word = [] if c["c"].isspace() else [c]
                else:
                    word.append(c)
            add(word)
    return out


def _row_lines(page: Any, box: Box, head: Any) -> list[float]:
    """The y of each row edge under a header: ruled lines, plus the header band's lower edge."""
    mid = (head.y0 + head.y1) / 2
    ys: set[float] = set()
    for r in (d["rect"] for d in page.get_drawings()):
        if not (box[0] - 3 <= r.x0 < box[2] and r.width > 40):
            continue
        if r.height < 1 and head.y1 - 3 < r.y0 <= box[3] + 1:
            ys.add(r.y0)
        elif r.y0 < mid < r.y1 < head.y1 + 6:
            ys.add(r.y1)
    out: list[float] = []
    for y in sorted(ys):
        if len(out) > 2 and y - out[-1] > 1.6 * median(b - a for a, b in pairwise(out)):
            break  # the next line's heading, not a row
        if not out or y - out[-1] > 4:
            out.append(y)
    return out


def _has_dash(page: Any, box: Box) -> bool:
    """Is a dash drawn in this cell? A flat dark mark; the pale route arrows do not count."""
    pix = page.get_pixmap(clip=pymupdf.Rect(box), dpi=DPI, colorspace=pymupdf.csGRAY)
    dark = [divmod(i, pix.stride) for i, v in enumerate(pix.samples) if v < 110]
    if not dark:
        return False
    rows, cols = [r for r, _ in dark], [c for _, c in dark]
    high, wide = max(rows) - min(rows) + 1, max(cols) - min(cols) + 1
    return high * 72 / DPI < 1.5 < wide * 72 / DPI


def _order(cells: list[list[str | None]], c: int) -> int:
    """1 if a column's times run down the page, -1 if up, 0 if neither shows."""
    col = [v.split("/")[0] for r in cells if (v := r[c]) and v != "skip"]
    if len(col) < 2:
        return 0
    return (col == sorted(col)) - (col == sorted(col, reverse=True))


def _cell(words: list[str], pair: bool) -> str | None:
    times = [t for w in words for t in TIME_RE.findall(w)]
    if times:
        # "+" (two trips in one cell) matches no printed time, so problems() reports it
        return ("/" if pair else "+").join(
            f"{int(t.split(':')[0]):02d}:{t.split(':')[1]}" for t in times
        )
    return "skip" if any(w in DASH_TOKENS for w in words) else None


def tables(page: Any, box: Box) -> list[Table]:
    """The printed tables in a box: stops as rows, trips as columns, in the printed order."""
    heads: list[Any] = []
    for h in sorted(page.search_for("Bus Stop", clip=pymupdf.Rect(box)), key=lambda r: r.y0):
        if not heads or h.y0 - heads[-1].y0 > 4:
            heads.append(h)
    words = _words(page, box)
    out: list[Table] = []
    trip_rows: list[tuple[Any, list[tuple[float, tuple[int, int]]]]] = []
    for h in heads:
        nums = sorted(
            (x, (int(m[1]), int(m[2] or 0)))
            for x, y, w in words
            if abs(y - (h.y0 + h.y1) / 2) < 4 and x > h.x1 and (m := TRIP_RE.match(w))
        )
        if nums:  # a stop can be called "… Bus Stop" too
            trip_rows.append((h, nums))
    for i, (h, nums) in enumerate(trip_rows):
        end = trip_rows[i + 1][0].y0 - 2 if i + 1 < len(trip_rows) else box[3] + 1
        ruled = [y for y in _row_lines(page, box, h) if y < end]
        if len(ruled) < 2:
            continue
        xs = [x for x, _ in nums]
        # a trip number can sit off its column's centre ("1 SNOW-GO"); the times do not
        near: list[list[float]] = [[] for _ in xs]
        for x, y, w in words:
            if x > h.x1 and ruled[0] <= y < ruled[-1] and TIME_RE.fullmatch(w):
                near[min(range(len(xs)), key=lambda c: abs(x - xs[c]))].append(x)
        xs = [median(n) if n else x for n, x in zip(near, xs, strict=True)]
        left = xs[0] - (xs[1] - xs[0]) / 2 if len(xs) > 1 else (h.x1 + xs[0]) / 2
        stops: list[str] = []
        cells: list[list[str | None]] = []
        for y0, y1 in pairwise(ruled):
            row = [w for w in words if y0 <= w[1] < y1]
            # the English name is the row's upper line; the Japanese one is below it
            name = sorted(w for w in row if w[0] < left and w[1] < (y0 + y1) / 2 + 0.8)
            stops.append(" ".join(w[2] for w in name if w[2] not in "▲●"))
            pair = any(w[2].startswith(("Arr.", "Dep.")) for w in row)
            by_col: list[list[str]] = [[] for _ in xs]
            for x, _, w in sorted(row, key=lambda w: (w[1], w[0])):
                if x >= left:
                    by_col[min(range(len(xs)), key=lambda c: abs(x - xs[c]))].append(w)
            cells.append(
                [
                    _cell(c, pair)
                    or ("skip" if _has_dash(page, (x - 5, y0 + 1, x + 5, y1 - 1)) else None)
                    for x, c in zip(xs, by_col, strict=True)
                ]
            )
        starts: list[int] = []
        way = 0
        for c, (_, n) in enumerate(nums):
            now = _order(cells, c)
            # a new direction: the trip numbers restart, or the times turn around
            if c == 0 or n <= nums[c - 1][1] or now * way < 0:
                starts.append(c)
                way = now
            way = now or way
        blocks = [list(b) for b in zip(starts, [*starts[1:], len(xs)], strict=True)]
        trips = [f"{n}-{part}" if part else str(n) for _, (n, part) in nums]
        out.append(
            {"trips": trips, "blocks": blocks, "stops": stops, "cells": cells, "bottom": ruled[-1]}
        )
    return out


def problems(found: list[Table], page: Any, box: Box) -> list[str]:
    """Why a label can't be trusted. Empty: every printed time is in the grid, under a trip."""
    out: list[str] = []
    if not found:
        return ["no table found"]
    printed = sorted(
        f"{int(t.split(':')[0]):02d}:{t.split(':')[1]}"
        for _, _, w in _words(page, box)
        for t in TIME_RE.findall(w)
    )
    flat = [c for t in found for row in t["cells"] for c in row]
    gridded = sorted(x for c in flat if c and c != "skip" for x in c.split("/"))
    if printed != gridded:
        lost = list(printed)
        for x in gridded:
            if x in lost:
                lost.remove(x)
        out.append(f"printed times not in the grid: {lost}")
    for t in found:
        if not all(t["stops"]):
            out.append(f"{t['stops'].count('')} rows without a stop name")
        for c, n in enumerate(t["trips"]):
            col = [r[c].split("/")[0] for r in t["cells"] if r[c] and r[c] != "skip"]
            if not col:
                out.append(f"trip {n} (column {c}) has no time")
    return out


def mixed_order(found: list[Table]) -> int:
    """Columns that run neither down nor up: real (the bus skips around), and hard to read."""
    n = 0
    for t in found:
        for c in range(len(t["trips"])):
            col = [r[c].split("/")[0] for r in t["cells"] if r[c] and r[c] != "skip"]
            n += col != sorted(col) and col != sorted(col, reverse=True)
    return n


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKC", name).casefold())


def app_gaps(found: list[Table], app: dict[str, Any]) -> list[str]:
    """Printed stops that the app's record of the route does not have."""
    known = {_key(s) for d in app["directions"] for s in d["stops"]}
    names = dict.fromkeys(s for t in found for s in t["stops"])
    return [s for s in names if _key(s) not in known]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("pdf", type=Path)
    pdf = ap.parse_args().pdf
    sha = hashlib.sha256(pdf.read_bytes()).hexdigest()
    if sha not in {a["sha256"] for a in json.loads(SOURCES.read_text())["assets"]}:
        ap.error(f"{pdf.name} is not the file in data/bus/sources.json (sha256 {sha[:12]}…)")
    dest = PRINTED
    dest.mkdir(parents=True, exist_ok=True)
    page: Any = pymupdf.open(pdf)[0]
    apps = {}
    for f in sorted(GOLD_DIR.glob("*.json")):
        record = json.loads(f.read_text())
        apps.setdefault(record["routeId"], record)
    entries: list[dict[str, Any]] = []
    for crop in find_route_crops(pdf):
        route, box = crop.route_id, crop.bbox
        if route == "v2":  # the cropper cuts this full-width table at its first column
            box = (box[0], box[1], float(page.rect.width), box[3])
        app = apps[APP_ID.get(route, route)]
        found = tables(page, box)
        bad = problems(found, page, box)
        if found:  # the crop can run into the next line's heading
            box = (*box[:3], found[-1]["bottom"] + 2)
        split = "quarantine" if bad else split_of(LINE_OF.get(route, f"line-{route[0]}"))
        page.get_pixmap(clip=pymupdf.Rect(box), dpi=DPI).save(dest / f"{route}.png")
        (dest / f"{route}.json").write_text(
            json.dumps({"route": route, "tables": found}, ensure_ascii=False, indent=1) + "\n"
        )
        flat = [c for t in found for row in t["cells"] for c in row]
        entries.append(
            {
                "route": route,
                "split": split,
                "rows": sum(len(t["stops"]) for t in found),
                "times": sum(c not in (None, "skip") for c in flat),
                "dashes": flat.count("skip"),
                "blanks": flat.count(None),
                "mixedOrder": mixed_order(found),
                "problems": bad,
                "notInApp": app_gaps(found, app),
            }
        )
    manifest = {"source": pdf.name, "sha256": sha, "dpi": DPI, "routes": entries}
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n")
    for e in entries:
        print(*e.values(), sep=" | ")


if __name__ == "__main__":
    main()
