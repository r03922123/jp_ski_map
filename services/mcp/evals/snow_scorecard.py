"""How far the snow model is from the resorts' reports. For governance only, not a product claim.

    HAKUBA_API_URL=<deployed API> python evals/snow_scorecard.py [--write]

The model's figure is shown only where a resort reports nothing, so users never see it beside the
truth. This does: for each of the 20 targets (10 resorts, depth and new snow), fixed before the
first score, it takes the resort's report from the API and what Open-Meteo said for that hour, with
the same request the API makes. `--write` adds the snapshot to ml/registry/snow_scorecard.json; a
report scored before is not counted twice.

A field whose errors pass the limit is `hidden`: a test then fails until provenance.HIDDEN_ESTIMATES
names it, and the tools stop giving that estimate and leave "not reported".
"""

import argparse
import json
import os
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any, Literal, cast

import httpx

ROOT = Path(__file__).resolve().parents[3]
CARD = ROOT / "ml" / "registry" / "snow_scorecard.json"
OPEN_METEO = "https://api.open-meteo.com/v1/forecast"

Bucket = Literal["right", "error", "abstain"]
Interval = tuple[float, float]


def tolerance(rule: dict[str, float], reported: float) -> float:
    return max(rule["cm"], rule["share"] * reported)


def bucket(rule: dict[str, float], reported: float, model: Interval | None) -> tuple[Bucket, float]:
    """`model` is an interval: a report often doesn't say how high it was measured, so any depth
    between the base's and the summit's estimate fits. The number is signed: + is too much snow."""
    if model is None:
        return "abstain", 0.0
    low, high = model
    off = low - reported if reported < low else high - reported if reported > high else 0.0
    return ("right" if abs(off) <= tolerance(rule, reported) else "error"), round(off, 1)


def depth_interval(base: float | None, summit: float | None, where: str) -> Interval | None:
    if where == "山麓":
        summit = base
    elif where.startswith("山頂"):
        base = summit
    known = [x for x in (base, summit) if x is not None]
    return (min(known), max(known)) if known else None


def model_at(hourly: dict[str, Any], when: datetime) -> tuple[float | None, float | None]:
    """(depth in cm, snowfall in cm over the 24 hours) up to the hour of the report."""
    hour = when.strftime("%Y-%m-%dT%H:00")
    times: list[str] = hourly["time"]
    if hour not in times:
        return None, None
    i = times.index(hour)
    depth = hourly["snow_depth"][i]
    fell = [x for x in hourly["snowfall"][max(0, i - 23) : i + 1] if x is not None]
    return (None if depth is None else depth * 100), (sum(fell) if len(fell) == 24 else None)


def score(
    card: dict[str, Any], snow: list[dict[str, Any]], models: dict[str, tuple[Any, Any]]
) -> list[dict[str, Any]]:
    """One row per target with a report that no earlier snapshot scored."""
    seen = {(r["target"], r["reportAsOf"]) for s in card["snapshots"] for r in s["rows"]}
    rows: list[dict[str, Any]] = []
    for report in snow:
        rid = report["resortId"]
        for field, key in (("depthCm", "depthCm"), ("newSnowCm", "newSnowCm")):
            figure = report[key]
            reported, as_of = figure.get("reported"), figure.get("asOf")
            target = f"{rid}/{field}"
            if reported is None or as_of is None or (target, as_of) in seen:
                continue
            base, summit = (model_at(m, datetime.fromisoformat(as_of)) for m in models[rid])
            if field == "depthCm":
                model = depth_interval(base[0], summit[0], figure.get("reportedAt") or "")
            else:  # the tools show the summit's snowfall
                model = None if summit[1] is None else (summit[1], summit[1])
            found, off = bucket(card["tolerance"][field], reported, model)
            rows.append(
                {
                    "target": target,
                    "reportAsOf": as_of,
                    "reported": reported,
                    "model": None if model is None else [round(x, 1) for x in model],
                    "off": off,
                    "bucket": found,
                }
            )
    return rows


def summary(card: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Per field over the last `window` reports: three buckets, the mean miss and the state."""
    out: dict[str, dict[str, Any]] = {}
    for field in ("depthCm", "newSnowCm"):
        rows = [r for s in card["snapshots"] for r in s["rows"] if r["target"].endswith(field)]
        rows = rows[-card["window"] :]
        n = Counter(r["bucket"] for r in rows)
        answered = n["right"] + n["error"]
        drifted = answered >= card["minReports"] and n["error"] / answered > card["maxErrorShare"]
        out[field] = {
            "right": n["right"],
            "error": n["error"],
            "abstain": n["abstain"],
            "penalisedScore": round((n["right"] - n["error"]) / len(rows), 2) if rows else None,
            "bias": round(sum(r["off"] for r in rows) / answered, 1) if answered else None,
            "state": "hidden" if drifted else "shown",
        }
    return out


def fetch_models(client: httpx.Client) -> dict[str, tuple[Any, Any]]:
    """Base and summit series of every resort, asked for as services/api does."""
    resorts = json.loads((ROOT / "data" / "resorts.json").read_text(encoding="utf-8"))
    points = [
        (r["accessPoints"][0]["coord"], r["stats"][k] or 0)
        for r in resorts
        for k in ("baseElevationM", "topElevationM")
    ]
    got = client.get(
        OPEN_METEO,
        params={
            "latitude": ",".join(str(c["lat"]) for c, _ in points),
            "longitude": ",".join(str(c["lng"]) for c, _ in points),
            "elevation": ",".join(str(e) for _, e in points),
            "hourly": "snowfall,snow_depth",
            "past_days": 3,
            "forecast_days": 1,
            "timezone": "Asia/Tokyo",
        },
    )
    got.raise_for_status()
    series = [cast(dict[str, Any], x["hourly"]) for x in got.json()]
    return {r["id"]: (series[2 * i], series[2 * i + 1]) for i, r in enumerate(resorts)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="add this snapshot to the registry")
    args = parser.parse_args()
    if not (api := os.environ.get("HAKUBA_API_URL")):
        sys.exit("set HAKUBA_API_URL to the deployed API")
    card = json.loads(CARD.read_text(encoding="utf-8"))
    with httpx.Client(timeout=20) as client:
        snow = client.get(f"{api.rstrip('/')}/api/snow")
        snow.raise_for_status()
        rows = score(card, snow.json(), fetch_models(client))
    for r in rows:
        print(f"{r['bucket']:8} {r['target']:24} reported {r['reported']:g}, model {r['model']}")
    if rows:
        at = max(rows, key=lambda r: datetime.fromisoformat(r["reportAsOf"]))["reportAsOf"]
        card["snapshots"].append({"asOf": at, "rows": rows})
    card["summary"] = summary(card)
    print(json.dumps(card["summary"], indent=2))
    if args.write and rows:
        CARD.write_text(json.dumps(card, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
