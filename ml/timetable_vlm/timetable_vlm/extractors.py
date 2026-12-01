"""Sequential local MLX VLM extractors with content-addressed caching and dynamic parsing."""

from __future__ import annotations

import gc
import hashlib
import json
import re
from pathlib import Path
from typing import Any, Protocol, cast

from timetable_vlm.ir import CanonicalDirection, CanonicalRoute, CanonicalTrip, normalize_cell

PADDLE_MODEL_ID = "mlx-community/PaddleOCR-VL-4bit"
PADDLE_REVISION = "7bdffc598cde0149a4101ea9fe4cc71cbfd33351"

QWEN_4B_MODEL_ID = "mlx-community/Qwen3-VL-4B-Instruct-4bit"
QWEN_4B_REVISION = "2fd8dacbdb8f1e54b8c005f081ec5bf79c56376b"

QWEN_8B_MODEL_ID = "mlx-community/Qwen3-VL-8B-Instruct-4bit"
QWEN_8B_REVISION = "defcdea7cc7a4b0858fea563cbbce171d328e457"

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


class Extractor(Protocol):
    name: str
    model_id: str
    revision: str

    def extract_batch(
        self, items: list[tuple[str, Path]], *, cache_dir: Path | None = None, offline: bool = False
    ) -> dict[str, CanonicalRoute | None]: ...


def cache_key(model_id: str, revision: str, prompt: str, image_sha256: str) -> str:
    payload = f"{model_id}|{revision}|{hashlib.sha256(prompt.encode()).hexdigest()}|{image_sha256}"
    return hashlib.sha256(payload.encode()).hexdigest()


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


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

    directions: list[CanonicalDirection] = []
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
        out_trips = [
            CanonicalTrip(
                n=t + 1,
                cells=[_safe_cell(r[m0 + 1 + t]) if m0 + 1 + t < m1 else None for r in stop_rows],
            )
            for t in range(out_width)
        ]
        # Bottom-to-top return check: ▲ at bottom or decreasing printed times
        ret_raw_cols = [
            [_safe_cell(r[m1 + 1 + t]) if m1 + 1 + t < len(r) else None for r in stop_rows]
            for t in range(ret_width)
        ]
        ret_bottom_origin = stop_rows[-1][m1] == "▲" or any(
            _is_decreasing(col) for col in ret_raw_cols
        )
        ret_stops = list(reversed(stops)) if ret_bottom_origin else list(stops)
        ret_trips = [
            CanonicalTrip(
                n=t + 1,
                cells=list(reversed(col)) if ret_bottom_origin else col,
            )
            for t, col in enumerate(ret_raw_cols)
        ]
        directions.append(CanonicalDirection(id="outward", stops=stops, trips=out_trips))
        directions.append(CanonicalDirection(id="return", stops=ret_stops, trips=ret_trips))
        return CanonicalRoute(route_id=route_id, directions=directions)

    if len(spans) >= 2:
        (s0, e0), (s1, e1) = spans[0], spans[1]
        out_trips = [
            CanonicalTrip(
                n=t + 1,
                cells=[_safe_cell(r[s0 + t]) if s0 + t < len(r) else None for r in stop_rows],
            )
            for t in range(e0 - s0)
        ]
        ret_cols = [
            [_safe_cell(r[s1 + t]) if s1 + t < len(r) else None for r in stop_rows]
            for t in range(e1 - s1)
        ]
        ret_reverse = any(_is_decreasing(col) for col in ret_cols)
        ret_stops = list(reversed(stops)) if ret_reverse else list(stops)
        ret_trips = [
            CanonicalTrip(n=t + 1, cells=list(reversed(col)) if ret_reverse else col)
            for t, col in enumerate(ret_cols)
        ]
        directions.append(CanonicalDirection(id="outward", stops=stops, trips=out_trips))
        directions.append(CanonicalDirection(id="return", stops=ret_stops, trips=ret_trips))
        return CanonicalRoute(route_id=route_id, directions=directions)

    start_col = spans[0][0] if spans else (marker_cols[0] + 1 if marker_cols else 1)
    width = (spans[0][1] - spans[0][0]) if spans else (max(len(r) for r in stop_rows) - start_col)
    trips = [
        CanonicalTrip(
            n=t + 1,
            cells=[
                _safe_cell(r[start_col + t]) if start_col + t < len(r) else None for r in stop_rows
            ],
        )
        for t in range(max(width, 1))
    ]
    return CanonicalRoute(
        route_id=route_id,
        directions=[CanonicalDirection(id="outward", stops=stops, trips=trips)],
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


def _strip_markers_and_transpose(rows: list[list[Any]], n_stops: int) -> list[list[str | None]]:
    """Convert row-major [[cell_per_trip], ...] (or already column-major) into trip columns."""
    cleaned_rows = [[c for c in r if str(c).strip() not in ("▲", "●")] for r in rows]
    if not cleaned_rows:
        return []
    # If outer length matches n_stops and inner length != n_stops (or rows key was used): transpose
    width = max(len(r) for r in cleaned_rows)
    if width == 0:
        return []
    return [
        [normalize_cell(r[col]) if col < len(r) else None for r in cleaned_rows]
        for col in range(width)
    ]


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
        out_cols = _strip_markers_and_transpose(obj.get("outward_rows") or [], len(stops))
    else:
        out_raw: list[list[Any]] = obj.get("outward") or []
        if len(out_raw) == len(stops) and out_raw and len(out_raw[0]) != len(stops):
            out_cols = _strip_markers_and_transpose(out_raw, len(stops))
        else:
            out_cols = [
                [normalize_cell(c) for c in col if str(c).strip() not in ("▲", "●")]
                for col in out_raw
            ]

    directions = [
        CanonicalDirection(
            id="outward",
            stops=stops,
            trips=[CanonicalTrip(n=i + 1, cells=col) for i, col in enumerate(out_cols)],
        )
    ]
    ret_rows = obj.get("return_rows")
    ret_obj = obj.get("return")
    if ret_rows:
        norm_cols = _strip_markers_and_transpose(ret_rows, len(stops))
        reverse = bool(obj.get("return_bottom_to_top")) or any(
            _is_decreasing(col) for col in norm_cols
        )
        directions.append(
            CanonicalDirection(
                id="return",
                stops=list(reversed(stops)) if reverse else list(stops),
                trips=[
                    CanonicalTrip(n=i + 1, cells=list(reversed(col)) if reverse else col)
                    for i, col in enumerate(norm_cols)
                ],
            )
        )
    elif isinstance(ret_obj, dict):
        ret_map = cast(dict[str, Any], ret_obj)
        ret_raw: list[list[Any]] = ret_map.get("trips") or []
        if len(ret_raw) == len(stops) and ret_raw and len(ret_raw[0]) != len(stops):
            norm_cols = _strip_markers_and_transpose(ret_raw, len(stops))
        else:
            norm_cols = [
                [normalize_cell(c) for c in col if str(c).strip() not in ("▲", "●")]
                for col in ret_raw
            ]
        reverse = bool(ret_map.get("bottom_to_top")) or any(
            _is_decreasing(col) for col in norm_cols
        )
        directions.append(
            CanonicalDirection(
                id="return",
                stops=list(reversed(stops)) if reverse else list(stops),
                trips=[
                    CanonicalTrip(n=i + 1, cells=list(reversed(col)) if reverse else col)
                    for i, col in enumerate(norm_cols)
                ],
            )
        )
    return CanonicalRoute(route_id=route_id, directions=directions)


def _run_mlx_batch(
    model_id: str,
    revision: str,
    prompts_by_route: list[tuple[str, Path, str]],
    *,
    cache_dir: Path | None,
    offline: bool,
    max_tokens: int = 1600,
) -> dict[str, str]:
    """Run one MLX VLM sequentially over uncached items, then release unified memory."""
    outputs: dict[str, str] = {}
    pending: list[tuple[str, Path, str, str]] = []
    if cache_dir is not None:
        cache_dir.mkdir(parents=True, exist_ok=True)

    for route_id, img_path, prompt in prompts_by_route:
        img_sha = _sha256_file(img_path)
        key = cache_key(model_id, revision, prompt, img_sha)
        if cache_dir is not None:
            cached = cache_dir / f"{key}.json"
            if cached.is_file():
                outputs[route_id] = json.loads(cached.read_text())["raw_text"]
                continue
        if offline:
            raise FileNotFoundError(
                f"--offline: missing cached VLM output for {route_id} ({model_id}@{revision[:8]})"
            )
        pending.append((route_id, img_path, prompt, key))

    if not pending:
        return outputs

    import importlib

    mx: Any = importlib.import_module("mlx.core")
    mlx_vlm: Any = importlib.import_module("mlx_vlm")
    prompt_utils: Any = importlib.import_module("mlx_vlm.prompt_utils")

    model: Any
    processor: Any
    model, processor = mlx_vlm.load(model_id, revision=revision)
    try:
        for route_id, img_path, prompt, key in pending:
            formatted = prompt_utils.apply_chat_template(
                processor, model.config, prompt, num_images=1
            )
            result = mlx_vlm.generate(
                model,
                processor,
                formatted,
                image=[str(img_path)],
                max_tokens=max_tokens,
                temperature=0.0,
            )
            raw_text = str(result.text)
            outputs[route_id] = raw_text
            if cache_dir is not None:
                (cache_dir / f"{key}.json").write_text(
                    json.dumps(
                        {
                            "model_id": model_id,
                            "revision": revision,
                            "route_id": route_id,
                            "raw_text": raw_text,
                        },
                        ensure_ascii=False,
                        indent=2,
                    )
                )
    finally:
        del model, processor
        gc.collect()
        mx.clear_cache()

    return outputs


class PaddleOCRVLExtractor:
    name = "paddleocr-vl"

    def __init__(self, model_id: str = PADDLE_MODEL_ID, revision: str = PADDLE_REVISION) -> None:
        self.model_id = model_id
        self.revision = revision

    def extract_batch(
        self,
        items: list[tuple[str, Path]],
        *,
        cache_dir: Path | None = None,
        offline: bool = False,
    ) -> dict[str, CanonicalRoute | None]:
        reqs = [(rid, path, "Table Recognition:") for rid, path in items]
        raws = _run_mlx_batch(
            self.model_id, self.revision, reqs, cache_dir=cache_dir, offline=offline
        )
        out: dict[str, CanonicalRoute | None] = {}
        for rid, _ in items:
            try:
                out[rid] = parse_paddle_otsl(rid, raws[rid])
            except Exception:
                out[rid] = None
        return out


class Qwen3VLExtractor:
    name = "qwen3-vl"

    def __init__(self, model_id: str = QWEN_4B_MODEL_ID, revision: str = QWEN_4B_REVISION) -> None:
        self.model_id = model_id
        self.revision = revision

    def extract_batch(
        self,
        items: list[tuple[str, Path]],
        *,
        cache_dir: Path | None = None,
        offline: bool = False,
    ) -> dict[str, CanonicalRoute | None]:
        reqs = [(rid, path, qwen_prompt(rid)) for rid, path in items]
        raws = _run_mlx_batch(
            self.model_id, self.revision, reqs, cache_dir=cache_dir, offline=offline
        )
        out: dict[str, CanonicalRoute | None] = {}
        for rid, _ in items:
            try:
                out[rid] = parse_qwen_visual_json(rid, raws[rid])
            except Exception:
                out[rid] = None
        return out
