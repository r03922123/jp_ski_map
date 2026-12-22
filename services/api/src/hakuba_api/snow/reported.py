"""What the resorts and Weathernews say, for every resort: reported depth, and the summit and
base temperature forecast. `snow.router` puts these ahead of the Open-Meteo model.

Depth precedence (SPEC-snow-conditions): the resort's own page on hakubavalley.com, then
Weathernews' reported depth; only `snow.router` falls back to the model.
"""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime

import httpx

from hakuba_api.snow.hakubavalley import fetch_depth
from hakuba_api.snow.sources import HAKUBA_SOURCES, ResortSourceIds
from hakuba_api.snow.weathernews import WeathernewsFcst, fetch_spot_fcst, fetch_spot_obs

RESORT_REPORT = "Reported by the resort (hakubavalley.com)"
WEATHERNEWS_REPORT = "Reported depth (Weathernews)"


@dataclass(frozen=True)
class ReportedDepth:
    depth_cm: int
    at: str | None
    as_of: datetime
    provider: str


@dataclass(frozen=True)
class ReportedSnow:
    depth: ReportedDepth | None = None
    forecast: WeathernewsFcst | None = None


def _fetch_one(src: ResortSourceIds, client: httpx.Client, now: datetime) -> ReportedSnow:
    forecast = fetch_spot_fcst(src.weathernews_spot_id, client, now)
    if (page := fetch_depth(src.hakubavalley_slug, client, now)) is not None:
        depth = ReportedDepth(page.depth_cm, page.at, page.as_of, RESORT_REPORT)
        return ReportedSnow(depth, forecast)
    obs = fetch_spot_obs(src.weathernews_spot_id, client)
    if obs is None or obs.snow_depth_cm is None:
        return ReportedSnow(None, forecast)
    # Weathernews gives no time for the depth: `now` is the half hour we read it in
    return ReportedSnow(ReportedDepth(obs.snow_depth_cm, None, now, WEATHERNEWS_REPORT), forecast)


def fetch_reported(now: datetime) -> dict[str, ReportedSnow]:
    """Every resort at once; a source that fails for one resort leaves the others alone."""
    with httpx.Client() as client, ThreadPoolExecutor(max_workers=len(HAKUBA_SOURCES)) as pool:
        futures = {s.resort_id: pool.submit(_fetch_one, s, client, now) for s in HAKUBA_SOURCES}
        return {resort_id: f.result() for resort_id, f in futures.items()}
