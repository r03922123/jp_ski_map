"""The morning brief ranks reported values only, and crowns nobody on thin or old reports."""

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from hakuba_api.catalog.store import load_resorts
from hakuba_api.main import app
from hakuba_api.ranking import router as ranking_router
from hakuba_api.ranking.brief import Brief, build_brief
from hakuba_api.snow.compute import JST
from hakuba_api.snow.models import LiftStatus, NewSnow, SnowDepth, SnowReport, SummitTemps
from hakuba_api.snow.router import HourlyFetcher, get_now

NOW = datetime(2027, 1, 5, 7, 40, tzinfo=JST)
IDS = [r.id for r in load_resorts()]


def report(
    resort_id: str, cm: float | None, lifts: int | None = 5, at: datetime = NOW, model: float = 99
) -> SnowReport:
    return SnowReport(
        resort_id=resort_id,
        as_of=NOW,
        depth_cm=SnowDepth(base=None, summit=None, source="reported", reported=100, as_of=at),
        new_snow_cm=NewSnow(
            past24h=model, past72h=model, next24h=0, next72h=0, reported=cm, as_of=at
        ),
        temp_c=SummitTemps(summit_min=None, summit_max=None),
        lifts=None if lifts is None else LiftStatus(open=lifts, total=10, as_of=at, source="x"),
    )


def brief(*special: SnowReport, others: float | None = 1) -> Brief:
    by_id = {s.resort_id: s for s in special}
    return build_brief(load_resorts(), [by_id.get(i, report(i, others)) for i in IDS], NOW)


def test_most_reported_new_snow_is_the_pick_and_all_ten_are_ranked() -> None:
    b = brief(report("goryu", 30), report("cortina", 45))

    assert (b.pick, b.no_pick, b.reporting) == ("cortina", None, 10)
    assert [s.resort_id for s in b.resorts][:2] == ["cortina", "goryu"]
    assert sorted(s.resort_id for s in b.resorts) == sorted(IDS)
    assert b.day.isoformat() == "2027-01-05"


def test_a_tie_goes_to_more_lifts_open_not_to_the_name() -> None:
    b = brief(report("cortina", 30, lifts=2), report("tsugaike", 30, lifts=9))

    assert [s.resort_id for s in b.resorts][:2] == ["tsugaike", "cortina"]
    assert brief(report("cortina", 30, lifts=None), report("tsugaike", 30)).pick == "tsugaike"


def test_the_models_snow_never_counts_nor_shows() -> None:
    b = brief(report("goryu", None, model=80), report("cortina", 5))

    assert b.pick == "cortina"
    last = b.resorts[-1]
    assert (last.resort_id, last.new_snow_cm) == ("goryu", None)


def test_yesterdays_report_is_no_report() -> None:
    late = NOW.replace(hour=0, minute=0) - timedelta(minutes=5)
    b = brief(report("goryu", 60, at=late), report("cortina", 5))

    assert b.pick == "cortina"
    goryu = b.resorts[-1]
    assert (goryu.resort_id, goryu.new_snow_cm, goryu.lifts) == ("goryu", None, None)
    assert goryu.reported_depth_cm == 100  # a depth stays true, under its own time


@pytest.mark.parametrize(
    ("reporting", "pick", "why"),
    [(0, None, "too_few_reports"), (4, None, "too_few_reports"), (5, IDS[0], None)],
)
def test_no_pick_until_half_the_valley_reports(
    reporting: int, pick: str | None, why: str | None
) -> None:
    snow = [report(i, 20 - n if n < reporting else None) for n, i in enumerate(IDS)]

    b = build_brief(load_resorts(), snow, NOW)

    assert (b.pick, b.no_pick, b.reporting) == (pick, why, reporting)


def test_no_pick_without_new_snow() -> None:
    assert (brief(others=0).pick, brief(others=0).no_pick) == (None, "no_new_snow")


def test_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    snow = [report(i, 12 if i == "norikura" else 3) for i in IDS]

    def get_snow(fetch: HourlyFetcher, now: datetime) -> list[SnowReport]:
        return snow

    monkeypatch.setattr(ranking_router, "get_snow", get_snow)
    app.dependency_overrides[get_now] = lambda: NOW
    try:
        res = TestClient(app).get("/api/brief")
    finally:
        app.dependency_overrides.clear()

    body = res.json()
    assert (body["day"], body["pick"], body["noPick"]) == ("2027-01-05", "norikura", None)
    assert body["resorts"][0]["newSnowCm"] == 12
    assert "s-maxage" in res.headers["cache-control"]
