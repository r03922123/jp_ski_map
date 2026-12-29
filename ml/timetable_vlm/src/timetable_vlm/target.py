"""What the model is asked to produce: the stops and times a poster table shows, as printed."""

import json
from typing import Any

from hakuba_api.bus.models import Timetable

from timetable_vlm.paths import GOLD_DIR, PRINTED


def to_target(t: Timetable) -> dict[str, Any]:
    """The app record as a target: the label of the old method, kept to compare against."""
    return {
        "directions": [
            {
                "id": d.id,
                "stops": list(d.stops),
                "trips": [{"n": tr.n, "times": list(tr.times)} for tr in d.trips],
            }
            for d in t.directions
        ]
    }


def from_printed(tables: list[dict[str, Any]]) -> dict:
    """A printed label (printed.tables) as a target: one direction per block, in printed order."""
    dirs = []
    for t in tables:
        for a, b in t["blocks"]:
            dirs.append(
                {
                    "id": str(len(dirs) + 1),
                    "stops": list(t["stops"]),
                    "trips": [
                        {"n": t["trips"][c], "times": [_time(r[c]) for r in t["cells"]]}
                        for c in range(a, b)
                    ],
                }
            )
    return {"directions": dirs}


def printed_target(route: str) -> dict:
    """The printed label of one route, as printed.py wrote it."""
    return from_printed(json.loads((PRINTED / f"{route}.json").read_text())["tables"])


def app_targets() -> dict[str, list[dict]]:
    """The app's records of every route; one with several periods (V2) has several."""
    out: dict[str, list[dict]] = {}
    for f in sorted(GOLD_DIR.glob("*.json")):
        t = Timetable.model_validate_json(f.read_bytes())
        out.setdefault(t.route_id, []).append(to_target(t))
    return out


def _time(cell: str | None) -> str | None:
    return None if cell in (None, "skip") else cell


def prompt_for(route_id: str) -> str:
    return (
        f"Transcribe the bus timetable for route {route_id.upper()} in this image as JSON. "
        "One direction per block of trip columns, in printed order: top to bottom, then left "
        "to right. Copy rows and columns in the order printed, even where an arrow points up. "
        'Shape: {"directions":[{"id":"1","stops":[English stop name as printed],'
        '"trips":[{"n":trip label as printed,"times":["HH:MM" per stop, or null]}]}]}. '
        "Write null for a dash or an empty cell. "
        'A cell with two times is "HH:MM/HH:MM". Use 24-hour HH:MM with two-digit hours. '
        "Output only the JSON."
    )
