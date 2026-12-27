"""Every sort and the brief, recorded: from real pages of 2026-12-26, with two resorts left
unreported. A change to the ranking shows as a change to the recording, to be read in review.

    RECORD_RANKING=1 uv run pytest tests/ranking/test_rank_recorded.py   # only for a wanted change
"""

import json
import os
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, get_args

import pytest
from fastapi.testclient import TestClient

from hakuba_api.common import JST, Coord
from hakuba_api.main import app
from hakuba_api.ranking import SortKey, get_snow_by_resort
from hakuba_api.routing.models import MatrixCell, Mode
from hakuba_api.routing.router import get_valhalla
from hakuba_api.snow import router as snow_router
from hakuba_api.snow.hakubavalley import parse_detail, parse_lifts, parse_new_snow
from hakuba_api.snow.openmeteo import HourlySeries, Point
from hakuba_api.snow.reported import (
    HAKUBA_SOURCES,
    RESORT_REPORT,
    ReportedDepth,
    ReportedNewSnow,
    ReportedSnow,
)
from hakuba_api.snow.router import get_hourly_fetcher, get_now, get_snow

FIXTURES = Path(__file__).parents[1] / "fixtures"
GOLDEN = FIXTURES / "ranking" / "2026-12-26.json"
NOW = datetime(2026, 12, 26, 20, 10, tzinfo=JST)
UNREPORTED = {"iwatake", "cortina"}


def pages(_now: datetime) -> dict[str, ReportedSnow]:
    out: dict[str, ReportedSnow] = {}
    for s in HAKUBA_SOURCES:
        if s.resort_id in UNREPORTED:
            continue
        html = (FIXTURES / "hakubavalley" / f"2026-12-26_{s.hakubavalley_slug}.html").read_text()
        d, n = parse_detail(html, NOW), parse_new_snow(html, NOW)
        assert d is not None and n is not None
        out[s.resort_id] = ReportedSnow(
            depth=ReportedDepth(d.depth_cm, d.at, d.as_of, RESORT_REPORT),
            new_snow=ReportedNewSnow(n.new_snow_cm, n.as_of, RESORT_REPORT),
            lifts=parse_lifts(html, NOW),
        )
    return out


def model(points: list[Point]) -> list[HourlySeries]:
    """A different amount for each point, so that no order comes from a tie."""
    hour = NOW.replace(minute=0)
    times = [hour + timedelta(hours=h) for h in range(-72, 73)]
    n = len(times)
    return [
        HourlySeries(times, [0.1 * (i + 1)] * n, [0.3 + 0.05 * i] * n, [-5.0] * n)
        for i in range(len(points))
    ]


class Walks:
    def matrix(self, _m: Mode, _o: Coord, targets: list[tuple[str, Coord]]) -> list[MatrixCell]:
        return [
            MatrixCell(id=i, duration_s=600 + 60 * n, distance_m=800 + 80 * n)
            for n, (i, _) in enumerate(targets)
        ]


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr(snow_router, "fetch_reported", pages)
    app.dependency_overrides |= {
        get_valhalla: Walks,
        get_hourly_fetcher: lambda: model,
        get_now: lambda: NOW,
        get_snow_by_resort: lambda: {r.resort_id: r for r in get_snow(model, NOW)},
    }
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_every_sort_and_the_brief_answer_as_recorded(api: TestClient) -> None:
    got: dict[str, Any] = {
        sort: api.get("/api/rank", params={"from": "36.7,137.86", "sort": sort}).json()
        for sort in get_args(SortKey)
    }
    got["brief"] = api.get("/api/brief").json()
    if os.environ.get("RECORD_RANKING"):
        GOLDEN.parent.mkdir(exist_ok=True)
        GOLDEN.write_text(json.dumps(got, ensure_ascii=False, separators=(",", ":")) + "\n")
    assert got == json.loads(GOLDEN.read_text())
