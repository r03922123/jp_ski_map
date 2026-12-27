from datetime import datetime, timedelta
from typing import Any, get_args
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from hakuba_api.catalog import Resort, load_resorts
from hakuba_api.common import Coord
from hakuba_api.main import app
from hakuba_api.ranking import (
    Filters,
    RankedResort,
    RankInput,
    SortKey,
    get_snow_by_resort,
)
from hakuba_api.ranking import rank as rank_at
from hakuba_api.routing.models import MatrixCell, Mode
from hakuba_api.routing.router import get_valhalla
from hakuba_api.snow.hakubavalley import LiftReading
from hakuba_api.snow.models import (
    NewSnow,
    SnowDepth,
    SnowReport,
    SummitTemps,
)
from hakuba_api.snow.report import with_reported
from hakuba_api.snow.reported import RESORT_REPORT, ReportedDepth, ReportedNewSnow, ReportedSnow

JST = ZoneInfo("Asia/Tokyo")
RESORTS = {r.id: r for r in load_resorts()}
NOW = datetime(2026, 1, 12, 7, 30, tzinfo=JST)


def rank(items: list[RankInput], sort: SortKey, filters: Filters) -> list[RankedResort]:
    return rank_at(items, sort, filters, NOW)


def says(
    model: SnowReport,
    new: int | None = None,
    depth: int | None = None,
    at: datetime = NOW,
    provider: str = RESORT_REPORT,
    lifts: tuple[int, int] | None = None,
) -> SnowReport:
    """The model's report with the resort's own on top."""
    reported = ReportedSnow(
        depth=None if depth is None else ReportedDepth(depth, None, at, provider),
        new_snow=None if new is None else ReportedNewSnow(new, at, RESORT_REPORT),
        lifts=None if lifts is None else LiftReading(*lifts, at),
    )
    return with_reported(model, reported, NOW)


def resort(resort_id: str, **stats: Any) -> Resort:
    data = RESORTS["happo-one"].model_dump(by_alias=True)
    data["id"] = resort_id
    data["stats"].update(stats)
    return Resort.model_validate(data)


def snow(past24h: float | None, next24h: float | None, summit: int | None) -> SnowReport:
    return SnowReport(
        resort_id="x",
        as_of=datetime(2026, 1, 12, 7, tzinfo=JST),
        depth_cm=SnowDepth(base=50, summit=summit, source="model"),
        new_snow_cm=NewSnow(past24h=past24h, past72h=None, next24h=next24h, next72h=None),
        temp_c=SummitTemps(summit_min=None, summit_max=None),
    )


def inputs() -> list[RankInput]:
    return [
        RankInput(
            resort=resort(
                "a",
                runs=10,
                totalRunsM=30000,
                areaHa=60,
                chairLifts=5,
                gondolas=0,
                verticalM=500,
                dayTicketJpy=6000,
            ),
            walk=MatrixCell(id="a-base", duration_s=600, distance_m=5000),
            snow=snow(past24h=10, next24h=10, summit=200),
        ),
        RankInput(
            resort=resort(
                "b",
                runs=20,
                totalRunsM=20000,
                areaHa=150,
                chairLifts=10,
                gondolas=1,
                verticalM=900,
                dayTicketJpy=None,
            ),
            walk=MatrixCell(id="b-base", duration_s=1200, distance_m=12000),
            snow=snow(past24h=30, next24h=0, summit=300),
        ),
        RankInput(
            resort=resort(
                "c",
                runs=15,
                totalRunsM=15000,
                areaHa=200,
                chairLifts=8,
                gondolas=0,
                verticalM=700,
                dayTicketJpy=5000,
            ),
            walk=MatrixCell(id="c-base", duration_s=300, distance_m=2000),
            snow=snow(past24h=None, next24h=5, summit=None),
        ),
    ]


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("walk_time", ["c", "a", "b"]),  # lower is better
        ("runs", ["b", "c", "a"]),
        ("area", ["c", "b", "a"]),
        ("run_length", ["a", "b", "c"]),
        ("vertical", ["b", "c", "a"]),
        ("price", ["c", "a", "b"]),  # b unknown -> last
    ],
)
def test_each_sort_key_orders_resorts(sort: str, expected: list[str]) -> None:
    ranked = rank(inputs(), sort, Filters())  # type: ignore[arg-type]

    assert [r.resort_id for r in ranked] == expected
    unknown = [r.sort_value is None for r in ranked]
    assert [r.rank for r in ranked] == ([1, 2, None] if any(unknown) else [1, 2, 3])


def test_sort_value_and_factors_carry_raw_values() -> None:
    ranked = rank(inputs(), "price", Filters())

    assert ranked[1].sort_value == 6000
    assert ranked[1].factors.walk_time == 600
    assert (ranked[2].sort_value, ranked[2].rank) == (None, None)
    assert ranked[2].factors.vertical == 900


def test_a_resort_that_reported_nothing_gets_no_place_and_a_labelled_estimate() -> None:
    a, b, c = inputs()  # the model says 10, 30 and nothing
    a.snow = says(snow(10, 10, 200), new=0, depth=40)

    for sort, value, estimate in (("new_snow", 0, 30), ("snow_depth", 40, 300)):
        first, *rest = rank([b, c, a], sort, Filters())  # type: ignore[arg-type]
        assert (first.resort_id, first.rank, first.sort_value) == ("a", 1, value)
        assert first.model_fallback is None
        assert [(r.resort_id, r.rank, r.sort_value) for r in rest] == [
            ("c", None, None),  # the shorter walk first
            ("b", None, None),
        ]
        assert rest[0].model_fallback is None
        fallback = rest[1].model_fallback
        assert fallback and (fallback.value, fallback.source) == (estimate, "model")


@pytest.mark.parametrize(
    ("age", "provider", "depth", "placed"),
    [
        (timedelta(hours=47), RESORT_REPORT, 80, True),
        (timedelta(hours=49), RESORT_REPORT, 80, False),
        (timedelta(0), "Weathernews", 80, False),  # it gives no time, so its age is unknown
        (timedelta(0), RESORT_REPORT, 0, False),  # 0 cm needs a resort that says it is closed
    ],
)
def test_a_depth_ranks_for_48_hours(
    age: timedelta, provider: str, depth: int, placed: bool
) -> None:
    a = inputs()[0]
    a.snow = says(snow(10, 10, 200), depth=depth, at=NOW - age, provider=provider)

    [got] = rank([a], "snow_depth", Filters())

    assert (got.rank, got.sort_value) == ((1, depth) if placed else (None, None))


def test_yesterdays_snowfall_does_not_rank_today() -> None:
    a = inputs()[0]
    a.snow = says(snow(10, 10, 200), new=25, at=NOW - timedelta(hours=8))

    assert rank([a], "new_snow", Filters())[0].rank is None


def test_ties_break_by_walk_time_then_id() -> None:
    data = inputs()
    for item in data:
        item.resort.stats.vertical_m = 800

    ranked = rank(data, "vertical", Filters())

    assert [r.resort_id for r in ranked] == ["c", "a", "b"]


@pytest.mark.parametrize(
    ("sort", "field", "b_value"),
    [("runs", "runs", 20), ("area", "area_ha", 150), ("run_length", "total_runs_m", 20000)],
)
def test_size_sorts_break_ties_by_lift_count(sort: str, field: str, b_value: int) -> None:
    data = inputs()
    setattr(data[0].resort.stats, field, b_value)  # a ties b, with fewer lifts

    order = [r.resort_id for r in rank(data, sort, Filters())]  # type: ignore[arg-type]

    assert order.index("b") == order.index("a") - 1


def test_unreachable_resort_sorts_last_on_walk_time() -> None:
    data = inputs()
    data[2].walk = MatrixCell(id="c-base", duration_s=None, distance_m=None)

    ranked = rank(data, "walk_time", Filters())

    assert [r.resort_id for r in ranked] == ["a", "b", "c"]


def test_max_walk_filter_drops_far_and_unreachable_resorts() -> None:
    ranked = rank(inputs(), "walk_time", Filters(max_walk_min=15))

    assert [r.resort_id for r in ranked] == ["c", "a"]


def test_night_skiing_filter_keeps_only_confirmed_resorts() -> None:
    data = inputs()
    data[0].resort.stats.night_skiing = True
    data[1].resort.stats.night_skiing = False  # c stays unknown

    ranked = rank(data, "walk_time", Filters(night_skiing=True))

    assert [r.resort_id for r in ranked] == ["a"]


def test_valley_pass_filter() -> None:
    data = inputs()
    data[1].resort.hakuba_valley_pass = False

    ranked = rank(data, "walk_time", Filters(hakuba_valley_pass=True))

    assert [r.resort_id for r in ranked] == ["c", "a"]


def test_missing_snow_is_null_factors() -> None:
    data = inputs()
    data[0].snow = None

    ranked = rank(data, "snow_depth", Filters())

    a = next(r for r in ranked if r.resort_id == "a")
    assert (a.factors.new_snow, a.factors.snow_depth, a.rank) == (None, None, None)


# --- endpoint -----------------------------------------------------------------


class FakeValhalla:
    modes: list[Mode] = []  # every matrix mode asked for, across instances

    def matrix(
        self, mode: Mode, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]:
        FakeValhalla.modes.append(mode)
        # pretend every access point is (index + 1) minutes away
        return [
            MatrixCell(id=t[0], duration_s=60 * (i + 1), distance_m=1000)
            for i, t in enumerate(targets)
        ]


@pytest.fixture
def api() -> Any:
    app.dependency_overrides[get_valhalla] = FakeValhalla
    app.dependency_overrides[get_snow_by_resort] = lambda: {}
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_rank_endpoint_returns_all_resorts_by_walk_time(api: TestClient) -> None:
    response = api.get("/api/rank", params={"from": "36.6987,137.8617", "sort": "walk_time"})

    assert response.status_code == 200
    body = response.json()
    assert len(body) == 10
    assert body[0]["resortId"] == "jigatake"  # first access point in the fake matrix
    assert body[0]["accessPointId"] == "jigatake-base"
    assert body[0]["walkS"] == 60


def test_rank_endpoint_ranks_by_walking_not_road_times(api: TestClient) -> None:
    FakeValhalla.modes.clear()
    api.get("/api/rank", params={"from": "36.6987,137.8617"})

    assert FakeValhalla.modes == ["walk"]


@pytest.mark.parametrize("sort", ["drive_time", "crowd", "fresh_snow", "forecast_snow"])
def test_rank_endpoint_rejects_removed_sorts(api: TestClient, sort: str) -> None:
    response = api.get("/api/rank", params={"from": "36.6987,137.8617", "sort": sort})

    assert response.status_code == 422
    for valid in get_args(SortKey):  # the error says what there is
        assert f"'{valid}'" in response.text


def test_rank_endpoint_has_no_crowd_field(api: TestClient) -> None:
    row = api.get("/api/rank", params={"from": "36.6987,137.8617"}).json()[0]

    assert "crowd" not in row
    assert "crowd" not in row["factors"]


def test_rank_endpoint_uses_nearest_access_point(api: TestClient) -> None:
    body = api.get("/api/rank", params={"from": "36.7,137.86"}).json()

    goryu = next(r for r in body if r["resortId"] == "goryu")
    assert goryu["accessPointId"] == "goryu-escal-plaza"  # listed before Iimori -> shorter


def test_rank_endpoint_rejects_unknown_sort(api: TestClient) -> None:
    response = api.get("/api/rank", params={"from": "36.7,137.86", "sort": "best"})

    assert response.status_code == 422


@pytest.mark.live
def test_live_rank_returns_all_resorts_quickly() -> None:
    import time

    live = TestClient(app)
    live.get("/api/rank", params={"from": "36.6987,137.8617"})  # warm the hourly snow cache

    started = time.perf_counter()
    response = live.get("/api/rank", params={"from": "36.6987,137.8617"})

    assert response.status_code == 200
    assert len(response.json()) == 10
    assert time.perf_counter() - started < 1.0


def test_rank_endpoint_carries_each_resorts_sources(api: TestClient) -> None:
    body = api.get("/api/rank", params={"from": "36.7,137.86"}).json()

    for row in body:
        resort = RESORTS[row["resortId"]]
        assert row["statsSource"] == resort.stats_source
        assert row["website"] == resort.website


def test_new_snow_and_open_lifts_rank_highest_first_with_unknown_last() -> None:
    a, b, c = inputs()
    a.snow = says(snow(99, 0, None), new=10, lifts=(3, 4))
    b.snow = says(snow(0, 0, None), new=30, lifts=(5, 20))
    c.snow = None
    assert [r.resort_id for r in rank([a, b, c], "new_snow", Filters())] == ["b", "a", "c"]
    # the share, not the count: 3 of 4 before 5 of 20
    ranked = rank([a, b, c], "lifts_open", Filters())
    assert [(r.resort_id, r.sort_value) for r in ranked] == [("a", 0.75), ("b", 0.25), ("c", None)]


def test_activate_waits_until_no_model_value_ranks_a_resort() -> None:
    """`inputs()` has model values only: nobody in it has reported. Snow format 2 may be written
    only while such a resort gets no place in a snow sort."""
    for sort in ("new_snow", "snow_depth"):
        ranked = [r.resort_id for r in rank(inputs(), sort, Filters()) if r.rank is not None]
        assert not ranked, f"the model ranks {ranked} by {sort}"
