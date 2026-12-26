from datetime import datetime
from typing import Literal

from pydantic import ConfigDict, Field

from hakuba_api.common.models import ApiModel
from hakuba_api.snow.surface import Surface


class SnowDepth(ApiModel):
    """One source at a time. "reported": `reported` holds the resort's figure and base and
    summit are None, because no page says which of the two it is. "model": the reverse."""

    base: int | None
    summit: int | None
    source: Literal["model", "reported"]
    reported: int | None = None
    reported_at: str | None = None  # the measuring point as published ("黒菱")
    provider: str = "Open-Meteo model estimate"
    as_of: datetime | None = None  # when the resort updated the reported figure


class NewSnow(ApiModel):
    """Centimetres. The four windows are the model's, None when any hour in one is missing
    (never 0). `reported` is the resort's own "today's snowfall" and wins over `past24h`."""

    # to_camel would turn past24h into past24H; these names are already wire-ready
    model_config = ConfigDict(alias_generator=None)

    past24h: float | None
    past72h: float | None
    next24h: float | None
    next72h: float | None
    reported: float | None = None
    provider: str = "Open-Meteo model estimate"  # of `reported`, else of `past24h`
    as_of: datetime | None = Field(default=None, serialization_alias="asOf")


class SummitTemps(ApiModel):
    """°C. min/max are over the next 24 h at the summit; `*_now` are the current hour's."""

    summit_min: float | None
    summit_max: float | None
    summit_now: float | None = None
    base_now: float | None = None
    source: str = "Open-Meteo forecast"
    as_of: datetime | None = None  # the forecast hour; None: the report's own time
    summit_elevation_m: int | None = None  # what the summit temperatures refer to


class LiftStatus(ApiModel):
    """How many lifts the resort says are running, at the time it says so."""

    open: int
    total: int  # as the resort lists them, which can differ from the catalogue's count
    as_of: datetime
    source: str


class SnowReport(ApiModel):
    resort_id: str
    as_of: datetime
    depth_cm: SnowDepth
    new_snow_cm: NewSnow
    temp_c: SummitTemps
    lifts: LiftStatus | None = None  # None: not reported today
    surface: Surface | None = None  # the resort's own report
