"""Single-criterion resort ranking (pure; no I/O). See SPEC-resort-ranking.md."""

from dataclasses import dataclass
from typing import Literal

from hakuba_api.catalog.models import Resort
from hakuba_api.common.models import ApiModel
from hakuba_api.routing.models import MatrixCell
from hakuba_api.snow.conditions import headline_depth_cm, headline_new_snow_cm
from hakuba_api.snow.models import SnowReport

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
