"""ResortSnow: the one snow-and-temperature record every consumer reads (SPEC-snow v2).

Map markers (through /api/weather), the ranked list (/api/rank), resort detail and the MCP
`snow_conditions` tool all read values that come from `snow.router.get_snow`, the only place
snow depth, new snow or air temperature is fetched or computed. Two consumers can therefore
never show two different depths or temperatures for the same resort and hour: before this
module the map read Weathernews and the list read Open-Meteo, and they disagreed.

`None` means "no data" and the UI shows "—"; it is never replaced by 0.
"""

from datetime import datetime

from hakuba_api.catalog.models import Resort
from hakuba_api.common.models import ApiModel
from hakuba_api.snow.models import SnowReport

SOURCE = "Open-Meteo model"


class ResortSnow(ApiModel):
    """The frozen contract shared with the web app (do not rename fields; add only)."""

    resort_id: str
    base_depth_cm: int | None
    summit_depth_cm: int | None
    new_snow_cm: float | None  # past 24 h at the summit
    temperature_c: float | None  # current hour, at `elevation_m`
    elevation_m: int | None  # elevation the temperature refers to; None = model terrain height
    source: str
    as_of: datetime


def resort_snow(report: SnowReport, resort: Resort) -> ResortSnow:
    return ResortSnow(
        resort_id=report.resort_id,
        base_depth_cm=report.depth_cm.base,
        summit_depth_cm=report.depth_cm.summit,
        new_snow_cm=report.new_snow_cm.past24h,
        temperature_c=report.temp_c.summit_now,
        elevation_m=resort.stats.top_elevation_m,
        source=SOURCE,
        as_of=report.as_of,
    )
