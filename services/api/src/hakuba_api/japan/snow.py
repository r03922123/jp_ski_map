"""Reported snow and the forecast for the nationwide resorts (SPEC-japan-resorts).

Reported: Weathernews' list of ski spots, one request for the whole country each half hour.
Forecast: asked for one resort at a time, when somebody opens it, with the same providers in the
same order as Hakuba's (snow/ski_day.py).
"""

import logging
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import TimeoutError as Late
from contextvars import copy_context
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

import httpx

from hakuba_api.common import JST, USER_AGENT, ApiModel, Coord, TtlCache, UpstreamError
from hakuba_api.japan.catalog import JapanResort, load_japan_resorts
from hakuba_api.snow.reported import WEATHERNEWS_REPORT
from hakuba_api.snow.router import HourlyFetcher, slot_of
from hakuba_api.snow.ski_day import (
    Hours,
    ResortSkiDays,
    build_ski_days,
    from_open_meteo,
    from_weathernews,
)
from hakuba_api.snow.weathernews import fetch_spot_fcst
from hakuba_api.timing import timed

log = logging.getLogger(__name__)

SPOT_LIST_URL = "https://site.weathernews.jp/site/ski/json/searchdata.json"

Status = Literal["open", "mostly_open", "partly_open", "closed", "before_opening", "season_over"]
# Its `rank_num`; 5 is its own "unknown" and gives no status
STATUS: dict[str, Status] = {
    "1": "open",
    "2": "mostly_open",
    "3": "partly_open",
    "4": "closed",
    "6": "before_opening",
    "7": "season_over",
}
# Once Weathernews has answered, a card waits this much longer for the model and no more:
# connecting to Open-Meteo sometimes hangs for 15 s (measured 2026-12-29)
MODEL_WAIT_S = 2.5
NO_REPORT_CM = 999  # its "no depth reported"


@dataclass(frozen=True)
class SpotRow:
    id: str
    coord: Coord
    status: Status | None
    depth_cm: int | None


class SpotSnow(ApiModel):
    spot_id: str
    status: Status | None  # None: Weathernews says it doesn't know
    depth_cm: int | None  # None: not reported, never 0


class ResortReport(ApiModel):
    resort_id: str
    spots: list[SpotSnow]


class JapanForecast(ResortSkiDays):
    # a provider was too slow for this answer and is still being asked: ask again in a moment
    waiting: bool = False


class JapanSnow(ApiModel):
    """What each listed resort reports. A resort that isn't here isn't on Weathernews' list:
    whether it is open is not known."""

    source: str
    as_of: datetime  # the half hour it was read in: the list gives no time of its own
    resorts: list[ResortReport]


def _row(raw: Any) -> SpotRow:
    depth = str(raw["depth"]).strip()
    cm = int(depth) if depth.isdigit() else None
    return SpotRow(
        id=str(raw["spotid"]),
        coord=Coord(lat=float(raw["lat"]), lng=float(raw["lon"])),
        status=STATUS.get(str(raw["rank_num"])),
        depth_cm=cm if cm is not None and cm < NO_REPORT_CM else None,
    )


def parse_spot_list(data: Any) -> list[SpotRow]:
    """Raises ValueError when it isn't the list we know: a half-read list would show resorts
    without a report that have one."""
    try:
        rows = [_row(r) for r in data]
    except (KeyError, TypeError, ValueError) as e:
        raise ValueError(f"not Weathernews' spot list: {e!r}") from e
    if not rows:
        raise ValueError("Weathernews' spot list is empty")
    return rows


_list = TtlCache[datetime, JapanSnow]("snow:japan-list", max_size=2)
_forecast = TtlCache[tuple[str, datetime], Hours]("snow:japan-forecast", max_size=512)
_model = TtlCache[tuple[str, datetime, int], Hours]("snow:japan-model", max_size=512)
# what the model said last, for when it is slow or down; its `as_of` says how old it is
_last_model = TtlCache[tuple[str, int], Hours]("snow:japan-last-model", max_size=512)
_asking = ThreadPoolExecutor(max_workers=16, thread_name_prefix="japan-forecast")


def clear_cache() -> None:
    for cache in (_list, _forecast, _model, _last_model):
        cache.clear()


def _read_list(slot: datetime) -> JapanSnow:
    try:
        with timed("weathernews"):
            r = httpx.get(SPOT_LIST_URL, headers={"User-Agent": USER_AGENT}, timeout=10)
        r.raise_for_status()
        rows = {row.id: row for row in parse_spot_list(r.json())}
    except (httpx.HTTPError, ValueError) as e:
        raise UpstreamError("weathernews", str(e)) from e
    reports = [
        ResortReport(
            resort_id=resort.id,
            spots=[
                SpotSnow(spot_id=row.id, status=row.status, depth_cm=row.depth_cm)
                for s in resort.spots
                if (row := rows.get(s.id)) is not None
            ],
        )
        for resort in load_japan_resorts()
    ]
    return JapanSnow(source=WEATHERNEWS_REPORT, as_of=slot, resorts=[r for r in reports if r.spots])


def reported(now: datetime) -> JapanSnow:
    slot = slot_of(now)
    return _list.get_or_make(slot, lambda: _read_list(slot))


def _weathernews_hours(spot_id: str, now: datetime) -> Hours:
    def read() -> Hours:
        with httpx.Client() as client:
            found = fetch_spot_fcst(spot_id, client, now)
        if found is None:  # raised, so that it isn't kept
            raise UpstreamError("weathernews", f"no forecast for spot {spot_id}")
        return from_weathernews(found, now.replace(minute=0, second=0, microsecond=0))

    return _forecast.get_or_make((spot_id, slot_of(now)), read)


def _model_hours(resort: JapanResort, fetch: HourlyFetcher, now: datetime) -> Hours:
    base_m, top_m = resort.base_elevation_m, resort.top_elevation_m
    if base_m is None or top_m is None:
        # without its heights the model would answer for the wrong one
        raise UpstreamError("open-meteo", f"{resort.id} has no mapped heights to ask for")
    hour = now.replace(minute=0, second=0, microsecond=0)

    def read() -> Hours:
        at = resort.coord
        base, summit = fetch([(at.lat, at.lng, base_m), (at.lat, at.lng, top_m)])
        hours = from_open_meteo(base=base, summit=summit, as_of=hour)
        _last_model.set((resort.id, id(fetch)), hours)
        return hours

    return _model.get_or_make((resort.id, hour, id(fetch)), read)


def _ask(read: Callable[[], Hours]) -> Future[Hours]:
    return _asking.submit(copy_context().run, read)  # the context has the request's timings


def forecast(
    resort: JapanResort, fetch: HourlyFetcher, now: datetime
) -> tuple[JapanForecast, bool]:
    """The resort's ski days, and whether every provider it has gave a fresh answer. The two are
    asked at once. One that fails leaves the other; when all fail, so does this. A model that is
    late or down is replaced by what it said last, up to six hours ago."""
    now = now.astimezone(JST)
    providers: list[Hours] = []
    failed: UpstreamError | None = None
    waiting = False
    model = _ask(lambda: _model_hours(resort, fetch, now))
    if resort.spots:
        try:
            providers.append(_ask(lambda: _weathernews_hours(resort.spots[0].id, now)).result())
        except UpstreamError as e:
            log.warning("forecast for %s: %s", resort.id, e)
            failed = e
    last = _last_model.get((resort.id, id(fetch)))
    try:
        # with nothing else to show, the model has all the time its own timeout gives it
        providers.append(model.result(MODEL_WAIT_S if providers or last else None))
    except Late:
        waiting = True  # it goes on, and its answer is kept for the next request
    except UpstreamError as e:
        log.warning("forecast for %s: %s", resort.id, e)
        failed = e
    complete = failed is None and not waiting
    if last and (waiting or model.exception() is not None):
        providers.append(last)
    if not providers and failed is not None:
        raise failed
    at = (resort.coord.lat, resort.coord.lng)
    days = build_ski_days(resort.id, providers, now, sun_over=at)
    return JapanForecast(**dict(days), waiting=waiting), complete
