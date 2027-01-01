import contextvars
import logging
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response

from hakuba_api.cache_keys import cache_control
from hakuba_api.catalog import load_resorts
from hakuba_api.common import JST, TtlCache, UpstreamBusyError, UpstreamError
from hakuba_api.snow.history import DailySnow, past_reports
from hakuba_api.snow.models import NewSnow, SnowDepth, SnowReport, SummitTemps
from hakuba_api.snow.openmeteo import Point, fetch_hourly
from hakuba_api.snow.report import (
    HourlySeries,
    ResortSnow,
    build_report,
    resort_snow,
    with_reported,
)
from hakuba_api.snow.reported import ReportedSnow, fetch_reported
from hakuba_api.snow.ski_day import (
    Hours,
    ResortSkiDays,
    build_ski_days,
    from_open_meteo,
    from_weathernews,
)

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api")

HourlyFetcher = Callable[[list[Point]], list[HourlySeries]]

_cache = TtlCache[str, list[SnowReport]]("snow:model")

# When Open-Meteo fails, the last good reports are served instead (HTTP's stale-if-error,
# RFC 5861): a few hours old beats no snow at all, and each report's `as_of` says how old
# it is. Past this age the forecast windows have moved too far to show.
STALE = timedelta(hours=6)
# A failure is remembered this long, so later requests answer at once instead of each
# waiting on a dead upstream (its timeout is 15 s).
RETRY_AFTER_FAILURE = timedelta(seconds=60)
# Both are keyed by the fetcher, like `_cache`, and aged by the request's `now`, not by a
# process clock: the limit is on the report's own time.
_last_good: dict[int, list[SnowReport]] = {}
_failed: dict[int, tuple[datetime, str]] = {}  # when, and which source
# The hours behind the reports above, for the ski day; replaced together with them
_model_hours: dict[int, dict[str, Hours]] = {}
# One fetch at a time: requests that miss the cache together wait for the first one's
# answer instead of each calling Open-Meteo, or each waiting out its timeout.
_fetching = threading.Lock()

# Read at most once per half-hour slot (SPEC-snow-conditions). A source that fails is not
# retried inside the slot: the next one in line answers, and the values stay put.
_reported_cache = TtlCache[datetime, dict[str, ReportedSnow]]("snow:reported", max_size=4)
_fetching_reported = threading.Lock()
# Shared 2-worker pool so cold requests fetch reported snow and Open-Meteo in parallel.
_snow_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="snow-fetch")


def clear_cache() -> None:
    _cache.clear()
    _last_good.clear()
    _model_hours.clear()
    _failed.clear()
    _reported_cache.clear()


def get_hourly_fetcher() -> HourlyFetcher:
    return fetch_hourly


def get_now() -> datetime:
    return datetime.now(JST)


def _fetch_model(fetch: HourlyFetcher, now: datetime) -> tuple[list[SnowReport], dict[str, Hours]]:
    resorts = load_resorts()
    points: list[Point] = []
    for r in resorts:
        coord = r.access_points[0].coord
        # Unknown elevations fall back to Open-Meteo's own terrain height (0 = "use DEM")
        points.append((coord.lat, coord.lng, r.stats.base_elevation_m or 0))
        points.append((coord.lat, coord.lng, r.stats.top_elevation_m or 0))
    series = fetch(points)
    reports = [
        build_report(r.id, base=series[2 * i], summit=series[2 * i + 1], now=now)
        for i, r in enumerate(resorts)
    ]
    hours = {
        r.id: from_open_meteo(base=series[2 * i], summit=series[2 * i + 1], as_of=reports[i].as_of)
        for i, r in enumerate(resorts)
    }
    return reports, hours


def slot_of(now: datetime) -> datetime:
    """The half hour `now` is in: reported values are read once per slot."""
    jst = now.astimezone(JST)
    return jst.replace(minute=jst.minute // 30 * 30, second=0, microsecond=0)


def cache_seconds(reports: list[SnowReport], now: datetime) -> int:
    """How long a shared cache may keep a snow answer: until its half-hour slot ends.

    Every Vercel instance keeps its own caches, so without this two page loads could reach
    two instances that asked upstream minutes apart. With it the CDN serves one copy per
    slot. A stale or model-less answer (Open-Meteo down) is kept a minute only, so the fresh
    one replaces it soon after the upstream is back.
    """
    hour = now.astimezone(JST).replace(minute=0, second=0, microsecond=0)
    if not reports or reports[0].as_of != hour:
        return 60
    if all(r.new_snow_cm.past24h is None for r in reports):  # only reported values: model down
        return 60
    return max(60, int((slot_of(now) + timedelta(minutes=30) - now).total_seconds()))


def set_cache_headers(response: Response, reports: list[SnowReport], now: datetime) -> None:
    response.headers["Cache-Control"] = cache_control("http:snow", cache_seconds(reports, now))


@router.get("/snow", response_model=list[SnowReport], response_model_by_alias=True)
def snow_endpoint(
    response: Response,
    fetch: Annotated[HourlyFetcher, Depends(get_hourly_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
) -> list[SnowReport]:
    reports = get_snow(fetch, now)
    set_cache_headers(response, reports, now)
    return reports


def resort_snow_list(fetch: HourlyFetcher, now: datetime) -> list[ResortSnow]:
    """ResortSnow for every resort, in catalog order: the contract's only producer."""
    by_id = {r.id: r for r in load_resorts()}
    return [resort_snow(rep, by_id[rep.resort_id]) for rep in get_snow(fetch, now)]


@router.get("/snow/resorts", response_model=list[ResortSnow], response_model_by_alias=True)
def snow_by_resort_endpoint(
    response: Response,
    fetch: Annotated[HourlyFetcher, Depends(get_hourly_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
) -> list[ResortSnow]:
    reports = get_snow(fetch, now)
    by_id = {r.id: r for r in load_resorts()}
    snow = [resort_snow(rep, by_id[rep.resort_id]) for rep in reports]
    set_cache_headers(response, reports, now)
    return snow


@router.get("/snow/resorts/{resort_id}", response_model=ResortSnow, response_model_by_alias=True)
def snow_for_resort_endpoint(
    resort_id: str,
    response: Response,
    fetch: Annotated[HourlyFetcher, Depends(get_hourly_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
) -> ResortSnow:
    reports = get_snow(fetch, now)
    by_id = {r.id: r for r in load_resorts()}
    rep = next((r for r in reports if r.resort_id == resort_id), None)
    if rep is None:
        raise HTTPException(404, f"unknown resort: {resort_id}")
    set_cache_headers(response, reports, now)
    return resort_snow(rep, by_id[rep.resort_id])


def _fetch_reported_and_model(
    fetch: HourlyFetcher, now: datetime
) -> tuple[dict[str, ReportedSnow], list[SnowReport] | None, UpstreamError | None]:
    """Fetch reported snow and Open-Meteo model in parallel when either misses cache."""
    slot = slot_of(now)
    key = f"{now:%Y-%m-%dT%H}|{id(fetch)}"
    rep_cached = _reported_cache.get(slot)
    mod_cached = _cache.get(key)
    if rep_cached is not None and mod_cached is not None:
        return rep_cached, mod_cached, None

    rep_fut = (
        _snow_pool.submit(contextvars.copy_context().run, reported_snow, now)
        if rep_cached is None
        else None
    )
    mod_err: UpstreamError | None = None
    model: list[SnowReport] | None = mod_cached
    if mod_cached is None:
        try:
            model = model_reports(fetch, now)
        except UpstreamError as e:
            mod_err = e
        except BaseException:
            if rep_fut is not None:
                rep_fut.cancel()
            raise
    reported = rep_fut.result() if rep_fut is not None else rep_cached
    assert reported is not None
    return reported, model, mod_err


def ski_days(fetch: HourlyFetcher, now: datetime) -> list[ResortSkiDays]:
    """Every resort's ski days, Weathernews' forecast ahead of the Open-Meteo model."""
    reported, _model, mod_err = _fetch_reported_and_model(fetch, now)
    if mod_err is not None:
        if not any(r.forecast for r in reported.values()):
            raise mod_err
        model: dict[str, Hours] = {}
    else:
        model = _model_hours.get(id(fetch), {})
    hour = now.astimezone(JST).replace(minute=0, second=0, microsecond=0)
    days: list[ResortSkiDays] = []
    for r in load_resorts():
        rep = reported.get(r.id)
        providers = [from_weathernews(rep.forecast, hour)] if rep and rep.forecast else []
        if r.id in model:
            providers.append(model[r.id])
        days.append(build_ski_days(r.id, providers, now))
    return days


@router.get("/snow/ski-days", response_model=list[ResortSkiDays], response_model_by_alias=True)
def ski_days_endpoint(
    response: Response,
    fetch: Annotated[HourlyFetcher, Depends(get_hourly_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
) -> list[ResortSkiDays]:
    days = ski_days(fetch, now)
    set_cache_headers(response, get_snow(fetch, now), now)
    return days


def reported_snow(now: datetime) -> dict[str, ReportedSnow]:
    slot = slot_of(now)
    if (cached := _reported_cache.get(slot)) is not None:
        return cached
    with _fetching_reported:
        if (cached := _reported_cache.get(slot)) is None:
            # read as of the slot, so two Vercel instances give the same times
            cached = fetch_reported(slot)
            _reported_cache.set(slot, cached)
        return cached


def _no_model(resort_id: str, now: datetime) -> SnowReport:
    return SnowReport(
        resort_id=resort_id,
        as_of=now.astimezone(JST).replace(minute=0, second=0, microsecond=0),
        depth_cm=SnowDepth(base=None, summit=None, source="model"),
        new_snow_cm=NewSnow(past24h=None, past72h=None, next24h=None, next72h=None),
        temp_c=SummitTemps(summit_min=None, summit_max=None),
    )


def get_snow(fetch: HourlyFetcher, now: datetime) -> list[SnowReport]:
    """Snow for every resort: the only place depth, new snow or temperature is composed.

    Reported depth and the Weathernews forecast win; the Open-Meteo model fills in per
    resort. With the model down, what is reported is still served.
    """
    reported, model, mod_err = _fetch_reported_and_model(fetch, now)
    if mod_err is not None or model is None:
        if not any(r.depth or r.forecast for r in reported.values()):
            assert mod_err is not None
            raise mod_err
        model = [_no_model(r.id, now) for r in load_resorts()]
    hour = now.astimezone(JST)
    return [with_reported(m, reported.get(m.resort_id), hour) for m in model]


def model_reports(fetch: HourlyFetcher, now: datetime) -> list[SnowReport]:
    """The Open-Meteo model's report for every resort, once an hour."""
    key = f"{now:%Y-%m-%dT%H}|{id(fetch)}"
    if (cached := _cache.get(key)) is not None:
        return cached
    with _fetching:
        if (cached := _cache.get(key)) is not None:  # fetched while this request waited
            return cached
        failed = _failed.get(id(fetch))
        if failed is not None and now - failed[0] < RETRY_AFTER_FAILURE:
            source, busy = failed[1], False
        else:
            try:
                reports, hours = _fetch_model(fetch, now)
            except UpstreamError as e:
                # Over our own request budget Open-Meteo wasn't called, so nothing failed:
                # nothing is remembered, and with no report to serve the answer stays "busy"
                source, busy = e.source, isinstance(e, UpstreamBusyError)
                if not busy:
                    _failed[id(fetch)] = (now, source)
                    log.warning(
                        "snow fetch failed, not retried for %.0f s: %s",
                        RETRY_AFTER_FAILURE.total_seconds(),
                        e,
                    )
            else:
                _cache.set(key, reports)
                _last_good[id(fetch)] = reports
                _model_hours[id(fetch)] = hours
                return reports
    stale = _last_good.get(id(fetch))
    if stale is None or now - stale[0].as_of > STALE:
        # A new error, not the caught one kept in a local: raising that from here would tie
        # it to this frame in a reference cycle
        if busy:
            raise UpstreamBusyError(source)
        raise UpstreamError(source, "failed, and no report recent enough to serve")
    return stale


def get_snow_by_resort() -> dict[str, SnowReport]:
    """Snow by resort id for ranking; an Open-Meteo outage gives {} so ranking still works."""
    try:
        reports = get_snow(get_hourly_fetcher(), get_now())
    except UpstreamError:
        return {}
    return {r.resort_id: r for r in reports}


@router.get("/snow/history")
def snow_history(response: Response, now: Annotated[datetime, Depends(get_now)]) -> list[DailySnow]:
    """Five preceding Hakuba dates. Only measured figures, with their original timestamp."""
    response.headers["Cache-Control"] = cache_control("http:snow", 1800)
    return past_reports(now)
