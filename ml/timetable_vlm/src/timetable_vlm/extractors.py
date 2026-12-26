"""Sequential local MLX VLM extractors with content-addressed caching and dynamic parsing."""

from __future__ import annotations

import gc
import hashlib
import json
import re
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, cast

from timetable_vlm.ir import CanonicalDirection, CanonicalRoute, CanonicalTrip, normalize_cell
from timetable_vlm.pdf_crop import find_route_crops

ASCII_LETTER_RE = re.compile(r"[A-Za-z]")
STOP_HINT_IGNORE = ("bus stop", "※", "operation period", "from ")
TIME_EXTRACT_RE = re.compile(r"\b(\d{1,2}[:：]\d{2})\b")
CJK_START_RE = re.compile(r"\s*[A-Za-z0-9]*[\u3040-\u30ff\u4e00-\u9fff\uff00-\uffef]")
GRID_TOKEN_RE = re.compile(r"^(?:[▲●]|[-—–ー]|\d{1,2}[:：]\d{2})$")


def _clean_stop_name(raw: str) -> str:
    """Keep the English stop name by dropping trailing Japanese subtitle and repeated prefix."""
    s = raw.strip()
    if m := CJK_START_RE.search(s):
        prefix = s[: m.start()].strip()
        if ASCII_LETTER_RE.search(prefix):
            s = prefix
    words = s.split()
    for k in range(len(words) // 2, 0, -1):
        if [w.lower() for w in words[:k]] == [w.lower() for w in words[-k:]]:
            return " ".join(words[:-k])
    return s


def cache_key(model_id: str, revision: str, prompt: str, image_sha256: str) -> str:
    payload = f"{model_id}|{revision}|{hashlib.sha256(prompt.encode()).hexdigest()}|{image_sha256}"
    return hashlib.sha256(payload.encode()).hexdigest()


def _safe_cell(raw: str) -> str | None:
    s = raw.strip()
    if not s:
        return None
    if s in ("-", "—", "–", "ー"):
        return "skip"
    if m := TIME_EXTRACT_RE.search(s):
        return normalize_cell(m[1])
    return None


def _is_decreasing(col_vals: list[str | None]) -> bool:
    times = [v for v in col_vals if v is not None and v != "skip"]
    if len(times) < 2:
        return False
    return any(b < a for a, b in zip(times, times[1:], strict=False))


def _is_stop_row(row: list[str]) -> bool:
    if not row:
        return False
    col0 = row[0].strip()
    if not col0 or not ASCII_LETTER_RE.search(col0):
        return False
    low = col0.lower()
    if any(low.startswith(prefix) for prefix in STOP_HINT_IGNORE):
        return False
    return not re.fullmatch(r"(?:[A-Z]\d{1,2}|KN|GO|HAS)", col0)


def _split_trip_blocks(header_row: list[str]) -> list[tuple[int, int]]:
    """Find contiguous (start_col, end_col) spans for each trip group from '1, 2, 3...' headers."""
    spans: list[tuple[int, int]] = []
    cur_start: int | None = None
    last_num = 0
    for idx, cell in enumerate(header_row):
        val = cell.strip()
        if val.isdigit():
            num = int(val)
            if num == 1 or (cur_start is not None and num != last_num + 1):
                if cur_start is not None:
                    spans.append((cur_start, idx))
                cur_start = idx
            last_num = num
        elif cur_start is not None:
            spans.append((cur_start, idx))
            cur_start = None
    if cur_start is not None:
        spans.append((cur_start, len(header_row)))
    return spans


def _column(rows: list[list[str]], j: int) -> list[str | None]:
    return [_safe_cell(r[j]) if j < len(r) else None for r in rows]


def _route(
    route_id: str,
    stops: list[str],
    outward: list[list[str | None]],
    back: list[list[str | None]] | None = None,
    *,
    upward: bool = False,
) -> CanonicalRoute:
    """A route from its printed columns, one per trip. `upward`: the return side reads from the
    bottom row up, so its stops and times are turned into travel order."""

    def direction(name: str, cols: list[list[str | None]], step: int) -> CanonicalDirection:
        trips = [CanonicalTrip(n=i, cells=col[::step]) for i, col in enumerate(cols, 1)]
        return CanonicalDirection(id=name, stops=stops[::step], trips=trips)

    directions = [direction("outward", outward, 1)]
    if back is not None:
        directions.append(direction("return", back, -1 if upward else 1))
    return CanonicalRoute(route_id=route_id, directions=directions)


def parse_paddle_otsl(route_id: str, otsl: str) -> CanonicalRoute:
    """Parse PaddleOCR-VL OTSL output dynamically (supports with or without ▲/● markers)."""
    raw_rows: list[list[str]] = []
    for line in otsl.split("<nl>"):
        tokens = re.findall(r"(<fcel>|<ecel>|<lcel>)([^<]*)", line)
        if not tokens:
            continue
        row: list[str] = []
        for tag, text in tokens:
            if tag == "<ecel>":
                row.append("")
                continue
            cell = text.strip()
            parts = cell.split()
            if row and len(parts) > 1 and all(GRID_TOKEN_RE.match(p) for p in parts):
                row.extend(parts)
            else:
                row.append(cell)
        raw_rows.append(row)

    header_idx = next(
        (i for i, r in enumerate(raw_rows) if any("bus stop" in c.lower() for c in r)),
        None,
    )
    stop_rows = [
        r for r in raw_rows[(header_idx + 1 if header_idx is not None else 0) :] if _is_stop_row(r)
    ]
    if not stop_rows:
        raise ValueError(f"no stop rows found in PaddleOCR-VL output for {route_id}")

    stops = [_clean_stop_name(r[0]) for r in stop_rows]
    spans = _split_trip_blocks(raw_rows[header_idx]) if header_idx is not None else []

    # Fallback when header row didn't align cleanly: split via marker columns (▲/●)
    marker_cols = sorted(
        {j for r in stop_rows for j, c in enumerate(r) if j > 0 and c in ("▲", "●")}
    )

    if len(marker_cols) >= 2:
        m0, m1 = marker_cols[0], marker_cols[1]
        aligned_rows: list[list[str]] = []
        for r in stop_rows:
            nr = list(r)
            if m0 < len(nr) and nr[m0] not in ("▲", "●") and _safe_cell(nr[m0]) is not None:
                nr.insert(m0, "")
            if m1 < len(nr) and nr[m1] not in ("▲", "●") and _safe_cell(nr[m1]) is not None:
                nr.insert(m1, "")
            aligned_rows.append(nr)
        stop_rows = aligned_rows

        span_out = (spans[0][1] - spans[0][0]) if len(spans) >= 1 else 0
        span_ret = (spans[1][1] - spans[1][0]) if len(spans) >= 2 else 0
        out_width = max((m1 - (m0 + 1)), span_out, 1)
        ret_data_width = max(
            (max((i for i in range(m1 + 1, len(r)) if r[i].strip()), default=m1) - m1)
            for r in stop_rows
        )
        ret_width = max(ret_data_width, span_ret, 1)
        # a row that ends before the return marker is a misread: IndexError, so the route fails
        outward = [
            [_safe_cell(r[m0 + 1 + t]) if m0 + 1 + t < m1 else None for r in stop_rows]
            for t in range(out_width)
        ]
        back = [_column(stop_rows, m1 + 1 + t) for t in range(ret_width)]
        # Bottom-to-top return check: ▲ at bottom or decreasing printed times
        upward = stop_rows[-1][m1] == "▲" or any(map(_is_decreasing, back))
        return _route(route_id, stops, outward, back, upward=upward)

    if len(spans) >= 2:
        outward, back = ([_column(stop_rows, j) for j in range(*span)] for span in spans[:2])
        return _route(route_id, stops, outward, back, upward=any(map(_is_decreasing, back)))

    start_col = spans[0][0] if spans else (marker_cols[0] + 1 if marker_cols else 1)
    width = (spans[0][1] - spans[0][0]) if spans else (max(len(r) for r in stop_rows) - start_col)
    return _route(
        route_id, stops, [_column(stop_rows, start_col + t) for t in range(max(width, 1))]
    )


def qwen_prompt(route_id: str) -> str:
    return (
        f"Transcribe the bus timetable grid for route {route_id.upper()} "
        "strictly in VISUAL TOP-TO-BOTTOM row order.\n"
        "Rules:\n"
        "- List English stop names from top row to bottom row as printed on the image.\n"
        "- Provide `outward_rows` (left side) and `return_rows` (right side, or null if none).\n"
        "- Each `*_rows` list MUST have ONE row list per stop (same length as `stops`), "
        "containing ONLY the numbered trip columns (NEVER include ▲ or ● marker columns!).\n"
        "- Every cell value MUST be one of:\n"
        "  * 'HH:MM' (24-hour time) when a clock time is printed\n"
        "  * '-' ONLY when a dash character ('-' or '—' or 'ー') is visibly printed\n"
        "  * '' (empty string) when the cell is blank. NEVER output '-' for a blank cell!\n"
        "- Set `return_bottom_to_top`: true if the right side has an upward arrow or times "
        "run bottom-to-top, else false.\n"
        'Shape: {"stops":[str],"outward_rows":[[cell_per_trip],...],'
        '"return_bottom_to_top":bool,"return_rows":[[cell_per_trip],...]|null}\n'
        "Output ONLY valid JSON."
    )


def _without_markers(cells: list[Any]) -> list[Any]:
    return [c for c in cells if str(c).strip() not in ("▲", "●")]


def _transpose(rows: list[list[Any]]) -> list[list[str | None]]:
    """[[cell_per_trip], ...], one list per stop, into one column per trip."""
    rows = [_without_markers(r) for r in rows]
    width = max((len(r) for r in rows), default=0)
    return [[normalize_cell(r[c]) if c < len(r) else None for r in rows] for c in range(width)]


def _columns(raw: list[list[Any]], n_stops: int) -> list[list[str | None]]:
    """Trip columns from a list that may be per stop or per trip: the length tells which."""
    if raw and len(raw) == n_stops and len(raw[0]) != n_stops:
        return _transpose(raw)
    return [[normalize_cell(c) for c in _without_markers(col)] for col in raw]


def parse_qwen_visual_json(route_id: str, raw_text: str) -> CanonicalRoute:
    start, end = raw_text.find("{"), raw_text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError(f"no JSON object in Qwen3-VL output for {route_id}")
    obj: dict[str, Any] = json.loads(raw_text[start : end + 1])

    # Support either the explicit directions shape or visual row-major / col-major shapes
    if "directions" in obj:
        dirs = [
            CanonicalDirection(
                id=str(d["id"]),
                stops=[_clean_stop_name(str(s)) for s in d["stops"]],
                trips=[
                    CanonicalTrip(n=int(tr["n"]), cells=[normalize_cell(c) for c in tr["times"]])
                    for tr in d["trips"]
                ],
            )
            for d in obj["directions"]
        ]
        return CanonicalRoute(route_id=route_id, directions=dirs)

    stops = [_clean_stop_name(str(s)) for s in obj["stops"]]
    if "outward_rows" in obj:
        outward = _transpose(obj["outward_rows"] or [])
    else:
        outward = _columns(obj.get("outward") or [], len(stops))

    ret = obj.get("return")
    if obj.get("return_rows"):
        back, says_upward = _transpose(obj["return_rows"]), obj.get("return_bottom_to_top")
    elif isinstance(ret, dict):
        ret_map = cast(dict[str, Any], ret)
        back = _columns(ret_map.get("trips") or [], len(stops))
        says_upward = ret_map.get("bottom_to_top")
    else:
        return _route(route_id, stops, outward)
    upward = bool(says_upward) or any(map(_is_decreasing, back))
    return _route(route_id, stops, outward, back, upward=upward)


@dataclass(frozen=True)
class Reader:
    """A vision model: what it is asked about a route's crop, and how its answer is parsed."""

    model_id: str
    revision: str
    prompt: Callable[[str], str]
    parse: Callable[[str, str], CanonicalRoute]


PADDLE = Reader(
    "mlx-community/PaddleOCR-VL-4bit",
    "7bdffc598cde0149a4101ea9fe4cc71cbfd33351",
    lambda _: "Table Recognition:",
    parse_paddle_otsl,
)
QWEN_4B = Reader(
    "mlx-community/Qwen3-VL-4B-Instruct-4bit",
    "2fd8dacbdb8f1e54b8c005f081ec5bf79c56376b",
    qwen_prompt,
    parse_qwen_visual_json,
)
QWEN_8B = replace(
    QWEN_4B,
    model_id="mlx-community/Qwen3-VL-8B-Instruct-4bit",
    revision="defcdea7cc7a4b0858fea563cbbce171d328e457",
)


def _answers(
    reader: Reader, crops: list[tuple[str, Path]], cache_dir: Path, offline: bool
) -> dict[str, str]:
    """The model's raw text per route, from the cache or by running it on what is missing."""
    outputs: dict[str, str] = {}
    pending: list[tuple[str, Path, str, Path]] = []
    cache_dir.mkdir(parents=True, exist_ok=True)
    for route_id, image in crops:
        prompt = reader.prompt(route_id)
        image_sha = hashlib.sha256(image.read_bytes()).hexdigest()
        cached = (
            cache_dir / f"{cache_key(reader.model_id, reader.revision, prompt, image_sha)}.json"
        )
        if cached.is_file():
            outputs[route_id] = json.loads(cached.read_text())["raw_text"]
        elif offline:
            raise FileNotFoundError(
                f"--offline: missing cached VLM output for {route_id} "
                f"({reader.model_id}@{reader.revision[:8]})"
            )
        else:
            pending.append((route_id, image, prompt, cached))
    if pending:
        _run_model(reader, pending, outputs)
    return outputs


def _run_model(
    reader: Reader, pending: list[tuple[str, Path, str, Path]], outputs: dict[str, str]
) -> None:
    """Run one MLX model over the crops in turn, then free its memory: 16 GB holds one."""
    import importlib

    mx: Any = importlib.import_module("mlx.core")
    mlx_vlm: Any = importlib.import_module("mlx_vlm")
    prompt_utils: Any = importlib.import_module("mlx_vlm.prompt_utils")

    model: Any
    processor: Any
    model, processor = mlx_vlm.load(reader.model_id, revision=reader.revision)
    try:
        for route_id, image, prompt, cached in pending:
            formatted = prompt_utils.apply_chat_template(
                processor, model.config, prompt, num_images=1
            )
            result = mlx_vlm.generate(
                model,
                processor,
                formatted,
                image=[str(image)],
                max_tokens=1600,
                temperature=0.0,
            )
            outputs[route_id] = str(result.text)
            record = {
                "model_id": reader.model_id,
                "revision": reader.revision,
                "route_id": route_id,
                "raw_text": outputs[route_id],
            }
            cached.write_text(json.dumps(record, ensure_ascii=False, indent=2))
    finally:
        del model, processor
        gc.collect()
        mx.clear_cache()


def read_routes(
    reader: Reader, crops: list[tuple[str, Path]], cache_dir: Path, offline: bool
) -> dict[str, CanonicalRoute | None]:
    """Each route as one model reads it; None where its answer can't be parsed."""
    answers = _answers(reader, crops, cache_dir, offline)
    routes: dict[str, CanonicalRoute | None] = {}
    for route_id, _ in crops:
        try:
            routes[route_id] = reader.parse(route_id, answers[route_id])
        except Exception:
            routes[route_id] = None
    return routes


@dataclass
class Reading:
    """One timetable crop and what the two models read in it."""

    route_id: str
    crop_path: Path | None
    a: CanonicalRoute | None  # Qwen
    b: CanonicalRoute | None  # PaddleOCR


def read_timetables(
    pdf: Path,
    crops_dir: Path,
    cache_dir: Path,
    *,
    only: str | None = None,
    offline: bool = False,
    qwen: Reader = QWEN_4B,
) -> list[Reading]:
    """Crop every route's timetable out of the season PDF and read each with both models, one
    model after the other. `only`: comma-separated route ids."""
    crops = [c for c in find_route_crops(pdf, crops_dir) if c.kind == "timetable"]
    if only:
        keep = {r.strip().lower() for r in only.split(",") if r.strip()}
        crops = [c for c in crops if c.route_id in keep]
    images = [(c.route_id, c.image_path) for c in crops if c.image_path is not None]
    by_paddle = read_routes(PADDLE, images, cache_dir, offline)
    by_qwen = read_routes(qwen, images, cache_dir, offline)
    return [
        Reading(c.route_id, c.image_path, by_qwen.get(c.route_id), by_paddle.get(c.route_id))
        for c in crops
    ]
