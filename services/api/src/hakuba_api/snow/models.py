from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import ConfigDict, Field

from hakuba_api.common import ApiModel
from hakuba_api.contract import ModelEstimate, Reported, Served
from hakuba_api.snow.hakubavalley import LiftWord

# One word for the snow surface, from what a resort or SURF&SNOW reports.
#
# Only a report makes one: no report, or words not in the table, gives None and the app shows no
# chip. The model never guesses one (SPEC-snow-conditions).

Surface = Literal["powder", "groomed", "icy", "wet", "spring"]

_SURFACES: dict[str, Surface] = {
    # Powder / パウダー (explicit fresh or powder snow; broad "Dry Snow" / "乾雪" stays unmapped)
    "powder": "powder",
    "powder snow": "powder",
    "new snow": "powder",
    "fresh snow": "powder",
    "パウダースノー": "powder",
    "パウダー": "powder",
    "新雪": "powder",
    "粉雪": "powder",
    # Groomed / 圧雪
    "groomed": "groomed",
    "packed powder": "groomed",
    "packed snow": "groomed",
    "圧雪": "groomed",
    # Icy / アイス
    "icy": "icy",
    "ice": "icy",
    "ice burn": "icy",
    "アイスバーン": "icy",
    "アイス": "icy",
    # Wet / 湿雪
    "wet snow": "wet",
    "wet": "wet",
    "slush": "wet",
    "湿雪": "wet",
    "重い雪": "wet",
    "シャーベット": "wet",
    # Spring / 春雪: grains that thawed and froze again
    "corn snow": "spring",
    "granular": "spring",
    "ザラメ": "spring",
    "ざらめ": "spring",
    "ザラメ雪": "spring",
    "春雪": "spring",
}


def surface_of(reported: str | None) -> Surface | None:
    words = " ".join((reported or "").lower().split())
    if not words:
        return None
    # hakubavalley.com publishes "Corn Snow Snow"; SURF&SNOW can split Japanese words with <br>
    compact = "".join(words.split())
    return (
        _SURFACES.get(words) or _SURFACES.get(words.removesuffix(" snow")) or _SURFACES.get(compact)
    )


class SurfaceReport(ApiModel):
    """The words and times of one page, before translation or classification."""

    text: str
    source: str
    as_of: datetime | None
    fetched_at: datetime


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


class LiftRecord(ApiModel):
    name: str
    line_id: str | None
    reported_status: LiftWord
    status: Literal["OPEN", "CLOSED", "UNKNOWN"]
    as_of: datetime
    source: str


class LiftStatus(ApiModel):
    """How many lifts the resort says are running, at the time it says so."""

    open: int
    total: int  # as the resort lists them, which can differ from the catalogue's count
    as_of: datetime
    source: str
    records: list[LiftRecord] = Field(default_factory=list[LiftRecord])
    valid_until: datetime | None = None

    @property
    def closed(self) -> bool:
        """Every lift is CLOSED. None running with one on HOLD or STAND BY isn't that."""
        return not self.open and all(r.reported_status == "CLOSED" for r in self.records)


class LiftCount(ApiModel):
    open: int
    total: int


class OpenStatus(StrEnum):
    OPEN = "open"
    CLOSED = "closed"


class ReportedDepth(Reported[int]):
    """cm at the resort's one measuring point. No source says it is the base's or the summit's."""

    measurement_location: str | None = None  # as published ("黒菱"); None = not named


class ReportedValues(Served):
    """Measured values only. An empty one stays empty: nothing here is ever a model's."""

    reported_depth: ReportedDepth = ReportedDepth()
    new_snow: Reported[int] = Reported[int]()  # cm, the resort's "today's snowfall"
    lifts: Reported[LiftCount] = Reported[LiftCount]()
    # From the lift report: "closed" when it lists every lift as closed
    status: Reported[OpenStatus] = Reported[OpenStatus]()
    # Another day's figure, for "Reported 26 Dec: 20 cm" on the home page. Filled only while the
    # field above is empty, and never ranked. Empty until a store remembers (SPEC-api-contract).
    last_new_snow: Reported[int] = Reported[int]()
    last_lifts: Reported[LiftCount] = Reported[LiftCount]()


class ModelValues(Served):
    """Estimates only, whether or not the resort reported."""

    depth_at_base: ModelEstimate[int] = ModelEstimate[int]()  # cm
    depth_at_summit: ModelEstimate[int] = ModelEstimate[int]()  # cm
    new_snow_past_day: ModelEstimate[float] = ModelEstimate[float]()  # cm, past 24 h at the summit
    temperature: ModelEstimate[float] = ModelEstimate[float]()  # °C at the summit, this hour


class SnowReport(ApiModel):
    resort_id: str
    as_of: datetime
    depth_cm: SnowDepth
    new_snow_cm: NewSnow
    temp_c: SummitTemps
    lifts: LiftStatus | None = None  # None: not reported today
    surface: Surface | None = None  # the resort's own report
    surface_report: SurfaceReport | None = Field(default=None, exclude=True)
    # What is measured, unmixed, for ResortSnow; not on this model's wire
    reported_values: ReportedValues = Field(default_factory=ReportedValues, exclude=True)
