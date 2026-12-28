"""Snow values (SPEC-agent-tools, "Snow values"): a report and a model's estimate never share a
field, and a model's value never earns a place in rank_resorts."""

from datetime import datetime, timedelta
from typing import Any

import pytest
import respx
from check_snow_provenance import compare, page_figures

from hakuba_mcp import provenance
from hakuba_mcp import server as s
from hakuba_mcp.errors import ErrorCode, ToolFailure

API = "http://127.0.0.1:8010"
ORIGIN = "36.69830,137.86190"
RESORT = "Reported by the resort (hakubavalley.com)"
WEATHERNEWS = "Reported depth (Weathernews)"
AT = "2026-12-27T06:05:00+09:00"
MODEL_AT = "2026-12-27T07:00:00+09:00"
READING = {"value", "source", "asOf", "fetchedAt", "stale", "provenance"}
NOTHING = {
    "value": None,
    "source": None,
    "asOf": None,
    "fetchedAt": None,
    "stale": None,
    "provenance": "reported",
}


@pytest.fixture(autouse=True)
def clock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(provenance, "_now", lambda: datetime.fromisoformat(MODEL_AT))


def report(depth: int | None, new: float | None, provider: str = RESORT) -> dict[str, Any]:
    """/api/snow for one resort. The model always has figures: 300 cm deep, 80 cm new."""
    model = "Open-Meteo model estimate"
    return {
        "resortId": "happo-one",
        "asOf": MODEL_AT,
        "depthCm": {
            "base": None if depth is not None else 200,
            "summit": None if depth is not None else 300,
            "source": "model" if depth is None else "reported",
            "reported": depth,
            "provider": model if depth is None else provider,
            "asOf": MODEL_AT if depth is None else AT,
        },
        "newSnowCm": {
            "past24h": 80.0,
            "next24h": 5.0,
            "next72h": 9.0,
            "reported": new,
            "provider": model if new is None else RESORT,
            "asOf": MODEL_AT if new is None else AT,
        },
    }


def contract(depth: int | None, new: float | None, provider: str = RESORT) -> dict[str, Any]:
    """/api/snow/resorts for one resort: the flat fields, where new snow falls back to the model."""
    model = "Open-Meteo model estimate"
    return {
        "resortId": "happo-one",
        "summitDepthCm": 300 if depth is None else None,
        "baseDepthCm": 200 if depth is None else None,
        "newSnowCm": 80.0 if new is None else new,
        "source": model if depth is None else provider,
        "asOf": MODEL_AT if depth is None else AT,
        "depthSource": "model" if depth is None else "reported",
        "reportedDepthCm": depth,
        "reportedDepthAt": None if depth is None else "黒菱",
        "newSnowSource": model if new is None else RESORT,
        "newSnowAsOf": MODEL_AT if new is None else AT,
        "temperatureC": -6.5,
        "elevationM": 1831,
        "temperatureSource": "Weathernews forecast",
    }


def conditions(*figures: Any, **format2: Any) -> dict[str, Any]:
    respx.get(f"{API}/api/snow").respond(json=[report(*figures)])
    respx.get(f"{API}/api/snow/resorts").respond(json=[contract(*figures) | format2])
    (row,) = s.snow_conditions()
    return row


@respx.mock
def test_a_reported_value_has_its_source_and_time() -> None:
    row = conditions(70, 0.0)
    assert set(row) == {
        *("resortId", "depthCm", "newSnowCm", "forecast"),
        *("temperatureC", "elevationM", "temperatureSource"),
    }
    assert set(row["depthCm"]) == READING | {"measuredAt"} and set(row["newSnowCm"]) == READING
    assert row["depthCm"] == {
        "value": 70,
        "source": RESORT,
        "asOf": "2026-12-27T06:05",
        "fetchedAt": None,  # the API doesn't send it yet, and it is not guessed from asOf
        "stale": False,
        "provenance": "reported",
        "measuredAt": "黒菱",
    }
    assert row["newSnowCm"]["value"] == 0.0  # a published 0 is a report
    for estimate in row["forecast"].values():
        assert set(estimate) == READING and estimate["provenance"] == "model"


@respx.mock
def test_a_missing_report_is_null_beside_a_labelled_estimate() -> None:
    row = conditions(None, None)
    assert row["depthCm"] == NOTHING | {"measuredAt": None}
    assert row["newSnowCm"] == NOTHING  # though the API's flat newSnowCm says 80
    estimates = row["modelEstimate"]
    assert {k: v["value"] for k, v in estimates.items()} == {
        "summitDepthCm": 300,
        "baseDepthCm": 200,
        "newSnowPast24hCm": 80.0,
    }
    assert {v["provenance"] for v in estimates.values()} == {"model"}


@respx.mock
def test_only_the_missing_half_gets_an_estimate() -> None:
    assert set(conditions(70, None)["modelEstimate"]) == {"newSnowPast24hCm"}


@respx.mock
def test_weathernews_prints_no_time_so_as_of_is_null() -> None:
    depth = conditions(70, 0.0, WEATHERNEWS)["depthCm"]
    assert (depth["asOf"], depth["fetchedAt"]) == (None, "2026-12-27T06:05")


@respx.mock
@pytest.mark.parametrize(("minutes", "stale"), [(90, False), (91, True)])
def test_a_report_over_90_minutes_old_is_stale(
    monkeypatch: pytest.MonkeyPatch, minutes: int, stale: bool
) -> None:
    now = datetime.fromisoformat(AT) + timedelta(minutes=minutes)
    monkeypatch.setattr(provenance, "_now", lambda: now)
    for provider in (RESORT, WEATHERNEWS):  # Weathernews has only the time we read it
        row = conditions(70, 0.0, provider)
        assert (row["depthCm"]["stale"], row["newSnowCm"]["stale"]) == (stale, stale)
        assert row["depthCm"]["value"] == 70  # marked, never taken away
    assert conditions(None, None)["depthCm"]["stale"] is None


@respx.mock
def test_the_apis_format_2_is_read_when_it_comes() -> None:
    value = {"value": 90, "source": "hakubavalley", "asOf": AT, "fetchedAt": MODEL_AT}
    half = {"reportedDepth": value | {"measurementLocation": "Top"}, "newSnow": {"value": None}}
    row = conditions(70, 5.0, reported=half)
    assert row["depthCm"] == {
        "value": 90,
        "source": RESORT,
        "asOf": "2026-12-27T06:05",
        "fetchedAt": "2026-12-27T07:00",
        "stale": False,
        "provenance": "reported",
        "measuredAt": "Top",
    }
    assert row["newSnowCm"] == NOTHING


@respx.mock
def test_a_model_value_in_a_reported_field_is_dropped() -> None:
    row = conditions(70, 5.0, reportedDepthCm=300, source="Open-Meteo model estimate")
    assert row["depthCm"]["value"] is None


def ranked(place: int | None, value: float | None, snow: dict[str, Any]) -> dict[str, Any]:
    return {
        "resortId": "happo-one",
        "name": "Happo-One",
        "rank": place,
        "sortValue": value,
        "walkS": 600,
        "snow": snow,
    }


@respx.mock
@pytest.mark.parametrize(
    ("sort", "modelled"), [("snow_depth", 300), ("new_snow", 80.0)], ids=["depth", "new"]
)
def test_a_place_earned_by_a_model_value_is_refused(sort: s.SortKey, modelled: float) -> None:
    first = ranked(1, 60, report(60, 60))
    respx.get(f"{API}/api/rank").respond(json=[ranked(1, modelled, report(None, None)), first])
    with pytest.raises(ToolFailure) as refused:
        s.rank_resorts(ORIGIN, sort=sort)
    assert refused.value.code is ErrorCode.UPSTREAM_UNAVAILABLE
    # the same figure is no obstacle where snow isn't what ranks
    assert s.rank_resorts(ORIGIN, sort="walk_time")


@respx.mock
def test_an_unranked_resort_comes_last_with_no_place() -> None:
    rows = [ranked(1, 60, report(60, 1.0)), ranked(None, None, report(None, None))]
    respx.get(f"{API}/api/rank").respond(json=rows)
    first, last = s.rank_resorts(ORIGIN, sort="snow_depth")
    assert (first["rank"], first["sortValue"], first["depthCm"]["provenance"]) == (
        1,
        60,
        "reported",
    )
    assert "modelEstimate" not in first
    assert (last["rank"], last["sortValue"], last["depthCm"]) == (None, None, NOTHING)
    assert last["modelEstimate"]["summitDepthCm"]["value"] == 300


@respx.mock
def test_both_snow_tools_give_the_same_reading() -> None:
    row = conditions(70, 5.0)
    respx.get(f"{API}/api/rank").respond(json=[ranked(1, 70, report(70, 5.0))])
    (best,) = s.rank_resorts(ORIGIN, sort="snow_depth")
    assert best["depthCm"] | {"measuredAt": "黒菱"} == row["depthCm"]
    assert best["newSnowCm"] == row["newSnowCm"]


@respx.mock
def test_a_report_too_old_to_rank_is_still_shown() -> None:
    old = ranked(None, None, report(70, None))
    respx.get(f"{API}/api/rank").respond(json=[old])
    (row,) = s.rank_resorts(ORIGIN, sort="snow_depth")
    assert row["rank"] is None and row["depthCm"]["value"] == 70


PAGE = """<p class="detail_date">2026/12/27 06:05 Update</p><table><tr><th></th><th>Weather</th>
<th>Snow Depth(cm)</th><th>today’s snowfall(cm)</th></tr>
<tr><td>黒菱</td><td>Snow</td><td>70</td><td> 5 </td></tr></table>
<p class="detail_date">2026/12/27 09:00 Update</p><table><tr><th>lift name</th></tr></table>"""


@respx.mock
def test_the_live_check_compares_only_the_same_update() -> None:
    assert page_figures(PAGE) == ("2026-12-27T06:05", 70, 5)
    assert page_figures("<html></html>") == (None, None, None)
    row = conditions(70, 5.0)
    assert compare(row, page_figures(PAGE)) == []
    assert compare(row, ("2026-12-27T06:05", 75, 5)) == [
        "happo-one depthCm: served 70, the page says 75"
    ]
    assert compare(row, ("2026-12-27T08:00", 75, 5)) == []
