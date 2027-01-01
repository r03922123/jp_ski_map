"""The shared contract (SPEC-api-contract): the quadruple, the error codes, the display rules, and
what health tells a deploy."""

from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from hakuba_api import contract
from hakuba_api.common import JST
from hakuba_api.contract import (
    ModelEstimate,
    Reported,
    servable,
    worth_showing,
)
from hakuba_api.main import app

client = TestClient(app)
AT = datetime(2026, 12, 27, 8, 5, tzinfo=JST)


def test_a_value_is_refused_without_its_source_or_reading_time() -> None:
    full = {"source": "hakubavalley", "as_of": AT, "fetched_at": AT}
    assert Reported[int].model_validate({"value": 0, **full}).value == 0
    for missing in ("source", "fetched_at"):
        with pytest.raises(ValidationError, match="its source and fetchedAt"):
            Reported[int].model_validate({"value": 0, **full, missing: None})
    assert Reported[int]().value is None  # unknown needs nothing
    undated = Reported[int].model_validate({"value": 70, **full, "as_of": None})
    assert undated.as_of is None  # the source prints no time; ours never stands in for it


def test_a_model_can_not_pass_for_a_report_nor_a_report_for_a_model() -> None:
    with pytest.raises(ValidationError):
        Reported[int].model_validate({"value": 1, "source": "model", "as_of": AT, "fetched_at": AT})
    with pytest.raises(ValidationError):
        ModelEstimate[int].model_validate({"source": "hakubavalley"})


def reading(as_of: datetime = AT) -> Reported[int]:
    return Reported[int](value=9, source="hakubavalley", as_of=as_of, fetched_at=as_of)


@pytest.mark.parametrize("data_class", ["lifts", "newSnow", "status", "avalanche"])
def test_todays_values_and_undeclared_ones_end_at_midnight_in_japan(data_class: str) -> None:
    late = datetime(2026, 12, 27, 23, 59, tzinfo=JST)
    assert servable(data_class, reading(), late) == reading()
    dropped = servable(data_class, reading(), late + timedelta(minutes=1))
    assert (dropped.value, dropped.as_of) == (None, AT)  # None, never 0, and still dated


def test_a_depth_outlives_the_night_and_goes_after_seven_days() -> None:
    week = timedelta(days=7)
    assert servable("reportedDepth", reading(), AT + week).value == 9
    assert servable("reportedDepth", reading(), AT + week + timedelta(minutes=1)).value is None


def test_without_a_time_of_its_own_a_depth_goes_by_our_reading_and_nothing_is_todays() -> None:
    undated = reading().model_copy(update={"as_of": None})
    assert servable("reportedDepth", undated, AT + timedelta(days=7)).value == 9
    late = AT + timedelta(days=7, minutes=1)
    assert servable("reportedDepth", undated, late).value is None
    assert servable("newSnow", undated, AT).value is None


def test_an_estimate_needs_a_spread_and_a_vague_one_is_left_out() -> None:
    known = {"value": 20.0, "as_of": AT, "fetched_at": AT}
    with pytest.raises(ValidationError, match="needs its spread"):
        ModelEstimate[float].model_validate(known)
    close = ModelEstimate[float].model_validate({**known, "spread": 10})
    vague = ModelEstimate[float].model_validate({**known, "spread": 10.5})
    assert worth_showing("newSnowPastDay", close) == close
    assert worth_showing("newSnowPastDay", vague).value is None
    assert worth_showing("undeclared", close).value is None


def test_the_contract_is_served() -> None:
    got = client.get("/api/contract").json()
    assert got["contractVersion"] == contract.CONTRACT_VERSION
    assert set(got["errorCodes"]) == {
        "UPSTREAM_TIMEOUT",
        "UPSTREAM_UNAVAILABLE",
        "NOT_FOUND",
        "NO_DATA",
        "SERVICE_ENDED",
        "OUT_OF_SCOPE",
    }
    rules = {r["dataClass"]: r for r in got["displayRules"]}
    depth, lifts, new = rules["reportedDepth"], rules["lifts"], rules["newSnow"]
    assert (depth["staleAfterS"], depth["dropAfterS"]) == (48 * 3600, 7 * 24 * 3600)
    assert (depth["ranking"], depth["rankingMaxAgeS"]) == ("last-known", 48 * 3600)
    assert depth["todayPage"] == "today-only"
    for today in (lifts, new):
        assert (today["api"], today["todayPage"], today["ranking"]) == ("today-only",) * 3
        assert today["home"] == "last-known"
    assert rules["weather"]["ranking"] is None
    assert (got["undeclared"]["api"], got["undeclared"]["home"]) == ("today-only",) * 2
    assert got["snowFormatWritten"] == 1
    assert (got["notCheckedAfterS"], got["unchangedAfterS"]) == (12 * 3600, 72 * 3600)


def test_contract_caches_gzips_and_refreshes_when_cleared(monkeypatch: pytest.MonkeyPatch) -> None:
    from hakuba_api.main import _contract_json  # pyright: ignore[reportPrivateUsage]

    contract.current_contract.cache_clear()
    first = client.get("/api/contract", headers={"Accept-Encoding": "gzip"})
    assert first.status_code == 200
    assert first.headers["cache-control"] == "public, max-age=3600"
    assert first.headers.get("content-encoding") == "gzip"
    first_bytes = _contract_json()
    assert _contract_json() is first_bytes

    try:
        monkeypatch.setattr(contract, "CONTRACT_VERSION", contract.CONTRACT_VERSION + 1)
        contract.current_contract.cache_clear()
        refreshed = client.get("/api/contract")
        assert refreshed.status_code == 200
        assert refreshed.json()["contractVersion"] == contract.CONTRACT_VERSION
    finally:
        contract.current_contract.cache_clear()


def test_the_build_id_is_the_stamp_the_deploy_wrote(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / contract.BUILD_ID_FILE).write_text("0123abc\n")

    def package(_name: str) -> Path:
        return tmp_path

    monkeypatch.setattr(contract, "files", package)
    contract.build_id.cache_clear()
    try:
        assert client.get("/api/health").json()["buildId"] == "0123abc"
    finally:
        contract.build_id.cache_clear()
