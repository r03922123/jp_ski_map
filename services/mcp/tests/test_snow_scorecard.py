"""The snow model's scorecard: what it counts, and that a drifted estimate is no longer shown."""

import copy
import json
from datetime import datetime
from typing import Any

import pytest
import snow_scorecard as sc

from hakuba_mcp import provenance

CARD: dict[str, Any] = json.loads(sc.CARD.read_text(encoding="utf-8"))
RULE = CARD["tolerance"]["depthCm"]
AT = "2026-12-27T22:08:00+09:00"


def series(depth_m: float, fell: float) -> dict[str, Any]:
    days = [f"2026-12-{d}T{h:02d}:00" for d in (26, 27) for h in range(24)]
    return {"time": days, "snow_depth": [depth_m] * 48, "snowfall": [fell] * 48}


def report(depth: float | None, new: float | None, at: str = AT) -> dict[str, Any]:
    return {
        "resortId": "goryu",
        "depthCm": {"reported": depth, "asOf": at, "reportedAt": None},
        "newSnowCm": {"reported": new, "asOf": at},
    }


def test_targets_were_fixed_for_ten_resorts_and_two_fields() -> None:
    resorts = json.loads((sc.ROOT / "data" / "resorts.json").read_text(encoding="utf-8"))
    assert set(CARD["targets"]) == {
        f"{r['id']}/{f}" for r in resorts for f in ("depthCm", "newSnowCm")
    }
    assert {r["target"] for s in CARD["snapshots"] for r in s["rows"]} <= set(CARD["targets"])


def test_the_registry_state_is_what_the_tools_do() -> None:
    assert CARD["summary"] == sc.summary(CARD)
    hidden = {f for f, s in CARD["summary"].items() if s["state"] == "hidden"}
    assert hidden == provenance.HIDDEN_ESTIMATES


def test_buckets() -> None:
    assert sc.bucket(RULE, 80, (16, 135)) == ("right", 0.0)
    assert sc.bucket(RULE, 100, (40, 78)) == ("right", -22)  # a quarter of 100 is allowed
    assert sc.bucket(RULE, 50, (90, 90)) == ("error", 40)
    assert sc.bucket(RULE, 50, None) == ("abstain", 0.0)
    assert sc.depth_interval(10, 90, "山麓") == (10, 10)
    assert sc.depth_interval(10, 90, "山頂エリア") == (90, 90)
    assert sc.depth_interval(10, 90, "黒菱") == (10, 90)


def test_the_model_is_read_at_the_hour_of_the_report() -> None:
    assert sc.model_at(series(0.8, 0.5), datetime.fromisoformat(AT)) == (80, 12)
    assert sc.model_at(series(0.8, 0.5), datetime(2027, 1, 1)) == (None, None)


def test_a_report_counts_once_and_a_missing_one_not_at_all() -> None:
    card: dict[str, Any] = CARD | {"snapshots": []}
    models = {"goryu": (series(0.2, 0.1), series(1.3, 0.5))}
    rows = sc.score(card, [report(80, None)], models)
    assert [(r["target"], r["bucket"]) for r in rows] == [("goryu/depthCm", "right")]
    card = card | {"snapshots": [{"asOf": AT, "rows": rows}]}
    assert sc.score(card, [report(80, None)], models) == []


@pytest.mark.parametrize(
    ("errors", "reports", "state"), [(20, 30, "hidden"), (15, 30, "shown"), (20, 20, "shown")]
)
def test_drift_hides_a_field(errors: int, reports: int, state: str) -> None:
    card = copy.deepcopy(CARD)
    rows = [
        {"target": "goryu/depthCm", "bucket": "error" if i < errors else "right", "off": 1.0}
        for i in range(reports)
    ]
    card["snapshots"] = [{"asOf": AT, "rows": rows}]
    assert sc.summary(card)["depthCm"]["state"] == state


def test_a_hidden_estimate_is_not_given(monkeypatch: pytest.MonkeyPatch) -> None:
    snow = {"asOf": AT, "depthCm": {"summit": 130, "base": 20}, "newSnowCm": {"past24h": 4}}
    assert set(provenance.fallback(snow, None, None)["modelEstimate"]) == {
        "summitDepthCm",
        "baseDepthCm",
        "newSnowPast24hCm",
    }
    monkeypatch.setattr(provenance, "HIDDEN_ESTIMATES", frozenset({"depthCm"}))
    assert set(provenance.fallback(snow, None, None)["modelEstimate"]) == {"newSnowPast24hCm"}
