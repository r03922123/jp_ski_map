"""What the resorts and Weathernews say, for every resort: reported depth and new snow,
and the summit and base temperature forecast. `snow.router` puts these ahead of the
Open-Meteo model.

Depth precedence (SPEC-snow-conditions): the resort's own page on hakubavalley.com, then
Weathernews' reported depth; only `snow.router` falls back to the model. New snow has one
reporter, the resort's page: Weathernews publishes none, and SURF&SNOW only the change in depth.
"""

import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, time

import httpx

from hakuba_api.common import JST, UpstreamError
from hakuba_api.snow.hakubavalley import LiftReading, NewSnowReading, fetch_page
from hakuba_api.snow.models import SurfaceReport
from hakuba_api.snow.weathernews import WeathernewsFcst, fetch_spot_fcst, fetch_spot_obs

log = logging.getLogger(__name__)

# JST, from the readings of 28 December 2026 (SPEC-api-contract, "The cutoffs")
SNOWFALL_CUTOFF = time(10)  # unless the resort was seen to update its snowfall earlier
EARLY_SNOWFALL_CUTOFF = time(8)
LIFTS_CUTOFF = time(8)


@dataclass(frozen=True)
class ResortSourceIds:
    """A resort's ids on Weathernews Ski, SURF&SNOW and hakubavalley.com, and how its page stamps
    its report."""

    resort_id: str
    weathernews_spot_id: str
    surfsnow_id: str
    hakubavalley_slug: str
    has_jsg_en: bool = False
    # The page's update time moves by machine (SPEC-api-contract, "What asOf is"), so just after
    # midnight it can date yesterday's snowfall and lifts today. Only a stamp from the cutoff on
    # counts: this one for snowfall, `LIFTS_CUTOFF` for lifts.
    restamps: bool = False
    snowfall_cutoff: time = SNOWFALL_CUTOFF


HAKUBA_SOURCES: tuple[ResortSourceIds, ...] = (
    ResortSourceIds(
        "jigatake",
        "34888",
        "r0857",
        "jiigatake",
        restamps=True,
        snowfall_cutoff=EARLY_SNOWFALL_CUTOFF,
    ),
    ResortSourceIds("kashimayari", "34851", "r0196", "kashimayari"),
    ResortSourceIds(
        "sanosaka",
        "34850",
        "r0326",
        "sanosaka",
        restamps=True,
        snowfall_cutoff=EARLY_SNOWFALL_CUTOFF,
    ),
    ResortSourceIds("goryu", "34811", "r0041", "goryu", has_jsg_en=True, restamps=True),
    ResortSourceIds("hakuba47", "34859", "r0061", "hakuba47"),
    ResortSourceIds("happo-one", "34810", "r0142", "happo", has_jsg_en=True),
    ResortSourceIds("iwatake", "34809", "r0143", "iwatake", has_jsg_en=True),
    ResortSourceIds("tsugaike", "34808", "r0144", "tsugaike", restamps=True),
    ResortSourceIds("norikura", "34841", "r0010", "norikura", restamps=True),
    ResortSourceIds(
        "cortina",
        "34846",
        "r0033",
        "cortina",
        has_jsg_en=True,
        restamps=True,
        snowfall_cutoff=EARLY_SNOWFALL_CUTOFF,
    ),
)


RESORT_REPORT = "Reported by the resort (hakubavalley.com)"
WEATHERNEWS_REPORT = "Reported depth (Weathernews)"


@dataclass(frozen=True)
class ReportedDepth:
    depth_cm: int
    at: str | None
    as_of: datetime
    provider: str


@dataclass(frozen=True)
class ReportedNewSnow:
    cm: int
    as_of: datetime
    provider: str


@dataclass(frozen=True)
class ReportedSnow:
    depth: ReportedDepth | None = None
    forecast: WeathernewsFcst | None = None
    lifts: LiftReading | None = None
    surface: SurfaceReport | None = None  # the resort's own words
    new_snow: ReportedNewSnow | None = None
    fetched_at: datetime | None = None  # when we read it; without it no value is a quadruple


def _before_cutoff(src: ResortSourceIds, as_of: datetime, cutoff: time) -> bool:
    """Whether this stamp may be the machine's, on yesterday's figures."""
    return src.restamps and as_of.astimezone(JST).time() < cutoff


def todays_lifts(src: ResortSourceIds, lifts: LiftReading | None) -> LiftReading | None:
    return None if lifts is None or _before_cutoff(src, lifts.as_of, LIFTS_CUTOFF) else lifts


def todays_snowfall(src: ResortSourceIds, n: NewSnowReading | None) -> ReportedNewSnow | None:
    if n is None:
        return None
    if _before_cutoff(src, n.as_of, src.snowfall_cutoff):
        if n.new_snow_cm > 0:
            log.warning(
                "new snow left out, stamped before the cutoff: %s %d cm at %s, cutoff %s",
                src.resort_id,
                n.new_snow_cm,
                n.as_of.isoformat(),
                src.snowfall_cutoff,
            )
        return None
    return ReportedNewSnow(n.new_snow_cm, n.as_of, RESORT_REPORT)


def _fetch_one(
    src: ResortSourceIds, client: httpx.Client, now: datetime
) -> tuple[bool, ReportedSnow]:
    forecast = fetch_spot_fcst(src.weathernews_spot_id, client, now)
    page = fetch_page(src.hakubavalley_slug, client, now)
    surface = (
        SurfaceReport(
            text=page.surface,
            source=RESORT_REPORT,
            as_of=page.snow_table_at,
            fetched_at=datetime.now(JST),
        )
        if page.surface
        else None
    )
    if (d := page.depth) is not None:
        depth = ReportedDepth(d.depth_cm, d.at, d.as_of, RESORT_REPORT)
    else:
        obs = fetch_spot_obs(src.weathernews_spot_id, client)
        depth = None
        if obs is not None and obs.snow_depth_cm is not None:
            # Weathernews gives no time for the depth: `now` is the half hour we read it in
            depth = ReportedDepth(obs.snow_depth_cm, None, now, WEATHERNEWS_REPORT)
    new_snow, lifts = todays_snowfall(src, page.new_snow), todays_lifts(src, page.lifts)
    return page.readable, ReportedSnow(
        depth, forecast, lifts, surface, new_snow, fetched_at=datetime.now(JST)
    )


def fetch_reported(now: datetime) -> dict[str, ReportedSnow]:
    """Every resort at once; a source that fails for one resort leaves the others alone."""
    with httpx.Client() as client, ThreadPoolExecutor(max_workers=len(HAKUBA_SOURCES)) as pool:
        futures = {s.resort_id: pool.submit(_fetch_one, s, client, now) for s in HAKUBA_SOURCES}
        results = {resort_id: f.result() for resort_id, f in futures.items()}
    if not any(readable for readable, _ in results.values()):
        log.error("No readable Hakuba Valley snow tables across %d resorts", len(results))
        raise UpstreamError("hakubavalley", "all resort reports unavailable")
    return {rid: report for rid, (_, report) in results.items()}
