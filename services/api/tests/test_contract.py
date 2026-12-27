"""The shared contract (SPEC-api-contract): the quadruple, the error codes, the display rules, and
what health tells a deploy."""

from datetime import date, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from hakuba_api import contract
from hakuba_api.common import JST
from hakuba_api.contract import (
    Display,
    ModelEstimate,
    Reported,
    display_of,
    servable,
    worth_showing,
)
from hakuba_api.main import app

client = TestClient(app)
AT = datetime(2026, 12, 27, 8, 5, tzinfo=JST)


def test_a_value_is_refused_without_its_source_time_or_reading_time() -> None:
    full = {"source": "hakubavalley", "as_of": AT, "fetched_at": AT}
    assert Reported[int].model_validate({"value": 0, **full}).value == 0
    for missing in full:
        with pytest.raises(ValidationError, match="source, asOf and fetchedAt"):
            Reported[int].model_validate({"value": 0, **full, missing: None})
    assert Reported[int]().value is None  # unknown needs nothing


def test_a_model_can_not_pass_for_a_report_nor_a_report_for_a_model() -> None:
    with pytest.raises(ValidationError):
        Reported[int].model_validate({"value": 1, "source": "model", "as_of": AT, "fetched_at": AT})
    with pytest.raises(ValidationError):
        ModelEstimate[int].model_validate({"source": "hakubavalley"})


def test_a_value_ends_with_its_day_and_leaves_its_time() -> None:
    count = Reported[int](value=9, source="hakubavalley", as_of=AT, fetched_at=AT)
    assert servable(count, date(2026, 12, 27)) == count
    dropped = servable(count, date(2026, 12, 28))
    assert (dropped.value, dropped.as_of) == (None, AT)


def test_an_estimate_needs_a_spread_and_a_vague_one_is_left_out() -> None:
    known = {"value": 20.0, "as_of": AT, "fetched_at": AT}
    with pytest.raises(ValidationError, match="needs its spread"):
        ModelEstimate[float].model_validate(known)
    close = ModelEstimate[float].model_validate({**known, "spread": 10})
    vague = ModelEstimate[float].model_validate({**known, "spread": 10.5})
    assert worth_showing("newSnowPastDay", close) == close
    assert worth_showing("newSnowPastDay", vague).value is None
    assert worth_showing("undeclared", close).value is None


def test_a_class_nobody_declared_is_today_only() -> None:
    assert display_of("avalanche") is Display.TODAY_ONLY


def test_today_is_the_day_in_japan() -> None:
    late = datetime.fromisoformat("2026-12-26T23:30:00+00:00")  # 08:30 on the 27th in Hakuba
    count = Reported[int](value=9, source="hakubavalley", as_of=late, fetched_at=late)
    assert servable(count, date(2026, 12, 27)) == count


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
    assert got["undeclaredDisplay"] == "today-only"
    lifts = next(r for r in got["displayRules"] if r["dataClass"] == "lifts")
    assert (lifts["api"], lifts["home"]) == ("today-only", "last-known-allowed")
    assert (lifts["softTtlS"], lifts["hardLimit"]) == (1800, "next-service-date")
    assert got["snowFormatWritten"] == 1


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
