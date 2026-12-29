from datetime import datetime, timedelta

import respx
from fastapi.testclient import TestClient

from hakuba_api.common import JST
from hakuba_api.main import app
from hakuba_api.snow.history import ASSET, DailySnow, clear_history_cache, collect
from hakuba_api.snow.report import ResortSnow
from hakuba_api.snow.reported import RESORT_REPORT
from hakuba_api.snow.router import get_now

NOW = datetime(2027, 1, 2, 14, tzinfo=JST)


def report(cm: float | None, source: str = RESORT_REPORT, hours: int = 0) -> ResortSnow:
    return ResortSnow.model_construct(
        resort_id="goryu",
        new_snow_cm=cm,
        new_snow_source=source,
        new_snow_as_of=NOW - timedelta(hours=hours),
    )


def test_only_reported_values_for_the_current_jst_date_enter_history() -> None:
    rows = [
        report(8.0, hours=2),
        report(0.0),
        report(None),
        report(33.0, hours=20),
        report(22.0, "Open-Meteo model estimate"),
        report(17.0, hours=-1),
    ]
    latest = collect(rows, [], NOW)
    assert latest == [DailySnow(resort_id="goryu", cm=0, source="hakubavalley", as_of=NOW)]
    assert collect([report(8.0, hours=2)], latest, NOW) == latest


def test_history_excludes_today_and_unreported_days_and_recovers_from_a_bad_file() -> None:
    clear_history_cache()
    app.dependency_overrides[get_now] = lambda: NOW
    try:
        with respx.mock() as mock:
            asset = mock.get(ASSET).respond(json=[{"cm": 10, "source": "model"}])
            api = TestClient(app)
            failure = api.get("/api/snow/history")
            assert failure.status_code == 502
            assert failure.json()["code"] == "UPSTREAM_UNAVAILABLE"
            asset.respond(
                json=[
                    {
                        "resortId": "goryu",
                        "cm": i,
                        "source": "hakubavalley",
                        "asOf": (NOW - timedelta(days=i)).isoformat(),
                    }
                    for i in (0, 1, 5, 6)
                ]
            )
            result = api.get("/api/snow/history")
            assert [r["cm"] for r in result.json()] == [5, 1]
            assert result.json()[0]["asOf"] == "2026-12-28T14:00:00+09:00"
    finally:
        app.dependency_overrides.clear()
        clear_history_cache()
