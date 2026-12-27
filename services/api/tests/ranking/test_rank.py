from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from hakuba_api import contract
from hakuba_api.catalog import Resort, load_resorts
from hakuba_api.common import Coord
from hakuba_api.main import app
from hakuba_api.ranking import Filters, RankInput, SortKey, get_snow_by_resort, rank
from hakuba_api.routing.models import MatrixCell, Mode
from hakuba_api.routing.router import get_valhalla
from hakuba_api.snow.models import LiftStatus, NewSnow, SnowDepth, SnowReport, SummitTemps

JST = ZoneInfo("Asia/Tokyo")
RESORTS = {r.id: r for r in load_resorts()}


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
        ("fresh_snow", ["b", "a", "c"]),  # b: 30, a: 10 + 5 = 15, c: unknown -> last
        ("snow_depth", ["b", "a", "c"]),  # c unknown -> last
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
    assert [r.rank for r in ranked] == [1, 2, 3]


def test_sort_value_and_factors_carry_raw_values() -> None:
    ranked = rank(inputs(), "fresh_snow", Filters())

    assert ranked[1].sort_value == 15
    assert ranked[1].factors.walk_time == 600
    assert ranked[2].sort_value is None
    assert ranked[2].factors.price == 5000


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
    assert (a.factors.fresh_snow, a.factors.snow_depth) == (None, None)
    assert ranked[-1].resort_id == "a"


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


@pytest.mark.parametrize("sort", ["drive_time", "crowd"])
def test_rank_endpoint_rejects_removed_sorts(api: TestClient, sort: str) -> None:
    response = api.get("/api/rank", params={"from": "36.6987,137.8617", "sort": sort})

    assert response.status_code == 422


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
    assert a.snow and b.snow
    a.snow.lifts = LiftStatus(open=3, total=4, as_of=a.snow.as_of, source="s")
    b.snow.lifts = LiftStatus(open=5, total=20, as_of=b.snow.as_of, source="s")
    c.snow = None
    # past 24 h alone: 30 cm fell at b, 10 at a
    assert [r.resort_id for r in rank([a, b, c], "new_snow", Filters())] == ["b", "a", "c"]
    # the share, not the count: 3 of 4 before 5 of 20
    ranked = rank([a, b, c], "lifts_open", Filters())
    assert [(r.resort_id, r.sort_value) for r in ranked] == [("a", 0.75), ("b", 0.25), ("c", None)]


def test_activate_waits_until_no_model_value_ranks_a_resort() -> None:
    """`inputs()` has model values only: nobody in it has reported. Snow format 2 may be written
    only once such a resort gets no place in a snow sort."""
    sorts: tuple[SortKey, ...] = ("new_snow", "snow_depth")
    ranked = {
        s: [r.resort_id for r in rank(inputs(), s, Filters()) if r.sort_value is not None]
        for s in sorts
    }
    assert contract.SNOW_FORMAT_WRITTEN == 1 or not any(ranked.values()), (
        f"snow format {contract.SNOW_FORMAT_WRITTEN} is written, but the model ranks {ranked}"
    )
