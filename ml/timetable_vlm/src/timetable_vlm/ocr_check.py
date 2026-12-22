"""Check the printed labels against a reader that shares nothing with them: macOS Vision OCR.

Run (macOS): swiftc -O tools/ocr.swift -o out/ocr && uv run python -m timetable_vlm.ocr_check
Reads out/printed/ (from printed.py) and writes ocr_check.json (committed: counts only).

printed.py reads the PDF's text layer; Vision reads the pixels. A mistake would have to be made by
both to stay hidden. Each crop is read whole and again in enlarged tiles, since Vision shrinks a
large image and then skips small text; a time counts as seen when either pass has it.

- times_seen: label times that OCR also reads, as a multiset, over all label times.
- rows_in_order: label rows whose times OCR reads in the same left-to-right order.
- in_column: of the times in those rows, how many OCR places nearest their own label column. A
  time moved sideways across a blank cell keeps its row's order and fails here.
- ocr_only: times OCR reads that no label has. Each one is a label error or an OCR error.
"""

import json
import re
import subprocess
from collections import Counter
from pathlib import Path
from statistics import median

from PIL import Image

from timetable_vlm.metric import norm_time
from timetable_vlm.paths import MANIFEST, OUT, PKG, PRINTED

OCR = OUT / "ocr"
TILES = OUT / "ocr-tiles"
RESULT = PKG / "ocr_check.json"
SIDE, OVERLAP, ZOOM = 700, 200, 2
TIME_RE = re.compile(r"(?<!\d)\d{1,2}:\d{2}(?!\d)")
Seen = tuple[float, float, str]  # centre x, centre y (pixels of the crop), time
Box = tuple[float, float, float, float]  # left, top, width, height


def times_in(boxes: list[dict], left: float, top: float, wide: float, high: float) -> list[Seen]:
    """The times in OCR boxes (0-1 inside a tile), placed on the crop. A box can hold two."""
    out: list[Seen] = []
    for b in boxes:
        text = b["text"].replace("：", ":")
        for m in TIME_RE.finditer(text):
            along = (m.start() + m.end()) / 2 / len(text) - 0.5
            x = left + (b["x"] + along * b["w"]) * wide
            out.append((x, top + b["y"] * high, str(norm_time(m[0]))))
    return out


def whole_ones(
    seen: list[Seen], tile: Box, size: tuple[int, int], margin: float = 50
) -> list[Seen]:
    """Drop times on a cut edge, where "14:30" can lose its 1; the next tile has them whole."""
    left, top, w, h = tile
    lo_x, hi_x = left + margin * (left > 0), left + w - margin * (left + w < size[0])
    lo_y, hi_y = top + margin * (top > 0), top + h - margin * (top + h < size[1])
    return [s for s in seen if lo_x <= s[0] <= hi_x and lo_y <= s[1] <= hi_y]


def merge(seen: list[Seen], near: float = 25) -> list[Seen]:
    """Overlapping tiles read a time twice: keep one of each time per place."""
    out: list[Seen] = []
    for x, y, t in seen:
        if not any(t == u and abs(x - a) < near and abs(y - b) < near for a, b, u in out):
            out.append((x, y, t))
    return out


def rows(seen: list[Seen], gap: float = 14) -> list[list[Seen]]:
    """Times grouped into printed rows, top to bottom, each left to right."""
    out: list[list[Seen]] = []
    for s in sorted(seen, key=lambda s: s[1]):
        if out and s[1] - out[-1][-1][1] < gap:
            out[-1].append(s)
        else:
            out.append([s])
    return [sorted(r) for r in out]


def in_column(xs: dict[int, list[float]]) -> int:
    """How many times stand nearer their own column's centre than any other column's."""
    centre = {c: median(v) for c, v in xs.items()}
    return sum(min(centre, key=lambda k: abs(x - centre[k])) == c for c, v in xs.items() for x in v)


def check(label: dict, passes: list[list[Seen]]) -> dict:
    """One route's label against several OCR passes; the passes only add, they never vote."""
    found = [Counter(t for _, _, t in p) for p in passes]
    seen = Counter({t: max(f[t] for f in found) for f in found for t in f})
    read = [{tuple(t for _, _, t in r): r for r in rows(p)} for p in passes]
    times: Counter[str] = Counter()
    n = Counter({"rows": 0, "rows_in_order": 0, "placed": 0, "in_column": 0})
    for table in label["tables"]:
        xs: dict[int, list[float]] = {}
        for row in table["cells"]:
            cells = [(c, v.split("/")) for c, v in enumerate(row) if v and v != "skip"]
            # an "Arr. / Dep." cell prints its two times on two lines
            for line in ([(c, v[i]) for c, v in cells if len(v) > i] for i in range(2)):
                if not line:
                    continue
                times.update(t for _, t in line)
                n["rows"] += 1
                key = tuple(t for _, t in line)
                if hit := next((r[key] for r in read if key in r), None):
                    n["rows_in_order"] += 1
                    for (c, _), (x, _, _) in zip(line, hit, strict=True):
                        xs.setdefault(c, []).append(x)
        n["placed"] += sum(map(len, xs.values()))
        n["in_column"] += in_column(xs)
    return {
        "times": times.total(),
        "times_seen": (times & seen).total(),
        **n,
        "label_only": sorted((times - seen).elements()),
        "ocr_only": sorted((seen - times).elements()),
    }


def tiles(png: Path) -> list[tuple[Path, Box]]:
    """Overlapping enlarged pieces of a crop, and where each one sits."""
    out = []
    with Image.open(png) as im:
        step = SIDE - OVERLAP
        for top in range(0, max(im.height - OVERLAP, 1), step):
            for left in range(0, max(im.width - OVERLAP, 1), step):
                box = (left, top, min(left + SIDE, im.width), min(top + SIDE, im.height))
                w, h = box[2] - left, box[3] - top
                dest = TILES / f"{png.stem}_{left}_{top}.png"
                im.crop(box).resize((w * ZOOM, h * ZOOM), Image.Resampling.LANCZOS).save(dest)
                out.append((dest, (left, top, w, h)))
    return out


def read(files: list[Path]) -> dict[str, list[dict]]:
    run = subprocess.run([OCR, *files], check=True, capture_output=True, text=True)
    return {r["route"]: r["boxes"] for r in map(json.loads, run.stdout.splitlines())}


def main() -> None:
    TILES.mkdir(parents=True, exist_ok=True)
    routes = [r["route"] for r in json.loads(MANIFEST.read_text())["routes"]]
    whole = read([PRINTED / f"{r}.png" for r in routes])
    cut = {r: tiles(PRINTED / f"{r}.png") for r in routes}
    part = read([t[0] for ts in cut.values() for t in ts])
    result = {}
    for r in routes:
        with Image.open(PRINTED / f"{r}.png") as im:
            size = im.size
        one = times_in(whole[r], 0, 0, *size)
        two = merge(
            [s for f, at in cut[r] for s in whole_ones(times_in(part[f.stem], *at), at, size)]
        )
        result[r] = check(json.loads((PRINTED / f"{r}.json").read_text()), [one, two])
    total = {
        k: sum(v[k] for v in result.values())
        for k in ("times", "times_seen", "rows", "rows_in_order", "placed", "in_column")
    }
    total["ocr_only"] = sum(len(v["ocr_only"]) for v in result.values())
    RESULT.write_text(json.dumps({"summary": total, "routes": result}, indent=1) + "\n")
    print(json.dumps(total))
    for r, v in result.items():
        if v["label_only"] or v["ocr_only"] or v["times"] != v["in_column"]:
            print(r, v)


if __name__ == "__main__":
    main()
