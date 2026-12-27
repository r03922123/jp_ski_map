"""Single-criterion resort ranking (pure; no I/O). See SPEC-resort-ranking.md."""

from dataclasses import dataclass
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response

from hakuba_api.catalog import Resort, load_resorts
from hakuba_api.common import JST, ApiModel, parse_lat_lng
from hakuba_api.routing.client import ValhallaClient
from hakuba_api.routing.models import MatrixCell
from hakuba_api.routing.router import get_valhalla
from hakuba_api.snow.models import SnowReport
from hakuba_api.snow.report import ResortSnow, headline_depth_cm, headline_new_snow_cm, resort_snow
from hakuba_api.snow.router import (
    HourlyFetcher,
    get_hourly_fetcher,
    get_now,
    get_snow,
    get_snow_by_resort,
    set_cache_headers,
)

SortKey = Literal[
    "walk_time",
    "new_snow",
    "fresh_snow",
    "snow_depth",
    "lifts_open",
    "runs",
    "area",
    "run_length",
    "vertical",
    "price",
]
LOWER_IS_BETTER: set[SortKey] = {"walk_time", "price"}
SIZE_SORTS: set[SortKey] = {"runs", "area", "run_length"}


class Factors(ApiModel):
    """Raw values, in their natural units; None = unknown."""

    walk_time: float | None  # seconds
    new_snow: float | None  # cm: reported today, else the model's past 24 h
    fresh_snow: float | None  # cm: new_snow + half of next 24 h
    snow_depth: float | None  # cm: reported, else the model at the summit
    lifts_open: float | None  # 0-1: open / all lifts in the resort's report
    runs: float | None  # as the resort counts them
    area: float | None  # ha skiable
    run_length: float | None  # m: total run length, as the resort reports it
    vertical: float | None  # m
    price: float | None  # JPY day ticket


class RankedResort(ApiModel):
    resort_id: str
    name: str
    rank: int
    sort_value: float | None
    walk_s: int | None
    walk_distance_m: int | None
    access_point_id: str
    factors: Factors
    snow: SnowReport | None
    stats_source: str  # free text with URLs, as stored in the catalog
    website: str


@dataclass
class RankInput:
    resort: Resort
    walk: MatrixCell  # nearest access point (id = access point id)
    snow: SnowReport | None


@dataclass(frozen=True)
class Filters:
    night_skiing: bool | None = None
    hakuba_valley_pass: bool | None = None
    max_walk_min: float | None = None


def _fresh_snow(snow: SnowReport | None) -> float | None:
    if snow is None:
        return None
    past, upcoming = headline_new_snow_cm(snow.new_snow_cm), snow.new_snow_cm.next24h
    if past is None or upcoming is None:
        return None
    return past + 0.5 * upcoming


def _lifts_open(snow: SnowReport | None) -> float | None:
    if snow is None or snow.lifts is None or not snow.lifts.total:
        return None
    return snow.lifts.open / snow.lifts.total


def factors_for(item: RankInput) -> Factors:
    stats = item.resort.stats
    return Factors(
        walk_time=item.walk.duration_s,
        new_snow=headline_new_snow_cm(item.snow.new_snow_cm) if item.snow else None,
        fresh_snow=_fresh_snow(item.snow),
        snow_depth=headline_depth_cm(item.snow.depth_cm) if item.snow else None,
        lifts_open=_lifts_open(item.snow),
        runs=stats.runs,
        area=stats.area_ha,
        run_length=stats.total_runs_m,
        vertical=stats.vertical_m,
        price=stats.day_ticket_jpy,
    )


def _lifts(resort: Resort) -> int:
    return (resort.stats.gondolas or 0) + (resort.stats.chair_lifts or 0)


def _keep(item: RankInput, filters: Filters) -> bool:
    if filters.night_skiing and item.resort.stats.night_skiing is not True:
        return False
    if filters.hakuba_valley_pass and not item.resort.hakuba_valley_pass:
        return False
    if filters.max_walk_min is not None:
        seconds = item.walk.duration_s
        if seconds is None or seconds > filters.max_walk_min * 60:
            return False
    return True


def _open_lifts(item: RankInput) -> int:
    return item.snow.lifts.open if item.snow and item.snow.lifts else 0


def rank(
    items: list[RankInput],
    sort: SortKey,
    filters: Filters,
    tie: Literal["lifts_open"] | None = None,
) -> list[RankedResort]:
    """Best first. `tie="lifts_open"` puts more open lifts ahead of a shorter walk."""
    sign = 1 if sort in LOWER_IS_BETTER else -1
    scored = [(item, factors_for(item)) for item in items if _keep(item, filters)]

    def order(entry: tuple[RankInput, Factors]) -> tuple[bool, float, int, float, str]:
        item, factors = entry
        value: float | None = getattr(factors, sort)
        lift_tiebreak = -_lifts(item.resort) if sort in SIZE_SORTS else 0
        if tie == "lifts_open":
            lift_tiebreak = -_open_lifts(item)
        walk = item.walk.duration_s
        return (
            value is None,  # unknowns last
            sign * (value or 0),
            lift_tiebreak,
            float("inf") if walk is None else walk,
            item.resort.id,
        )

    return [
        RankedResort(
            resort_id=item.resort.id,
            name=item.resort.name.en,
            rank=position,
            sort_value=getattr(factors, sort),
            walk_s=item.walk.duration_s,
            walk_distance_m=item.walk.distance_m,
            access_point_id=item.walk.id,
            factors=factors,
            snow=item.snow,
            stats_source=item.resort.stats_source,
            website=item.resort.website,
        )
        for position, (item, factors) in enumerate(sorted(scored, key=order), start=1)
    ]


# The morning brief: every resort by reported new snow, and the day's Powder Pick (pure; no I/O).
#
# The order is `rank`'s own `new_snow` sort. What differs is what goes in: only what a resort
# reported today, never the model that `/api/rank` falls back to (SPEC-share-cards).

# Fewer resorts than this share of them, and the most new snow may be at one still to report
QUORUM = 0.5


class Brief(ApiModel):
    day: date  # in Hakuba
    pick: str | None  # resort id
    no_pick: Literal["too_few_reports", "no_new_snow"] | None  # why `pick` is None
    reporting: int  # resorts that reported new snow today
    resorts: list[ResortSnow]  # ranked; reported values only, None where there is no report


def reported_today(report: SnowReport, day: date) -> SnowReport:
    """The report without the model's values, and without new snow or lifts of another day."""

    def is_today(at: datetime | None) -> bool:
        return at is not None and at.astimezone(JST).date() == day

    new, depth = report.new_snow_cm, report.depth_cm
    fresh = new.reported is not None and is_today(new.as_of)
    return report.model_copy(
        update={
            "new_snow_cm": new.model_copy(
                update={
                    "reported": new.reported if fresh else None,
                    "past24h": None,
                    "past72h": None,
                }
            ),
            "depth_cm": depth
            if depth.source == "reported"
            else depth.model_copy(update={"base": None, "summit": None}),
            "lifts": report.lifts if report.lifts and is_today(report.lifts.as_of) else None,
            "model_values": None,
        }
    )


def build_brief(resorts: list[Resort], snow: list[SnowReport], now: datetime) -> Brief:
    day = now.astimezone(JST).date()
    by_id = {r.id: r for r in resorts}
    reports = {s.resort_id: reported_today(s, day) for s in snow if s.resort_id in by_id}
    # from nowhere in particular: no walk time
    items = [
        RankInput(
            resort=r,
            walk=MatrixCell(id=r.access_points[0].id, duration_s=None, distance_m=None),
            snow=reports[r.id],
        )
        for r in resorts
        if r.id in reports
    ]
    ranked = rank(items, "new_snow", Filters(), tie="lifts_open")
    reporting = sum(r.sort_value is not None for r in ranked)
    no_pick: Literal["too_few_reports", "no_new_snow"] | None = None
    if reporting < max(1, len(resorts) * QUORUM):
        no_pick = "too_few_reports"
    elif not ranked[0].sort_value:
        no_pick = "no_new_snow"
    return Brief(
        day=day,
        pick=None if no_pick else ranked[0].resort_id,
        no_pick=no_pick,
        reporting=reporting,
        resorts=[resort_snow(reports[r.resort_id], by_id[r.resort_id]) for r in ranked],
    )


router = APIRouter(prefix="/api")


@router.get("/rank", response_model=list[RankedResort], response_model_by_alias=True)
def get_rank(
    origin: Annotated[str, Query(alias="from")],
    valhalla: Annotated[ValhallaClient, Depends(get_valhalla)],
    snow: Annotated[dict[str, SnowReport], Depends(get_snow_by_resort)],
    sort: SortKey = "walk_time",
    night_skiing: Annotated[bool | None, Query(alias="nightSkiing")] = None,
    hakuba_valley_pass: Annotated[bool | None, Query(alias="hakubaValleyPass")] = None,
    max_walk_min: Annotated[float | None, Query(alias="maxWalkMin", gt=0)] = None,
) -> list[RankedResort]:
    resorts = load_resorts()
    targets = [(a.id, a.coord) for r in resorts for a in r.access_points]
    cells = {c.id: c for c in valhalla.matrix("walk", parse_lat_lng(origin, "from"), targets)}

    def nearest(resort_access_ids: list[str]) -> MatrixCell:
        candidates = [cells[i] for i in resort_access_ids]
        reachable = [c for c in candidates if c.duration_s is not None]
        return min(reachable, key=lambda c: c.duration_s or 0) if reachable else candidates[0]

    items = [
        RankInput(
            resort=r,
            walk=nearest([a.id for a in r.access_points]),
            snow=snow.get(r.id),
        )
        for r in resorts
    ]
    filters = Filters(
        night_skiing=night_skiing,
        hakuba_valley_pass=hakuba_valley_pass,
        max_walk_min=max_walk_min,
    )
    return rank(items, sort, filters)


@router.get("/brief", response_model=Brief, response_model_by_alias=True)
def get_brief(
    response: Response,
    fetch: Annotated[HourlyFetcher, Depends(get_hourly_fetcher)],
    now: Annotated[datetime, Depends(get_now)],
) -> Brief:
    """The day's reported snow, most new snow first, and the Powder Pick if there is one."""
    snow = get_snow(fetch, now)
    set_cache_headers(response, snow, now)
    return build_brief(load_resorts(), snow, now)
