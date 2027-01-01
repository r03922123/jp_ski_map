"""The API contract every consumer shares: the quadruple a value is served with, the error codes,
which data may be shown after its day, and the version of all of it (SPEC-api-contract).

Defined here and nowhere else. The web app reads it through the generated `api-types.ts` and the
MCP layer over HTTP, from `GET /api/contract`.
"""

from datetime import datetime, timedelta
from enum import StrEnum
from functools import cache
from importlib.resources import files
from typing import Literal, Self

from pydantic import ConfigDict, Field, model_validator

from hakuba_api.common import JST, ApiModel

# Raise it with any change to a shape or a rule in this file, `ResortSnow` or `Health`.
CONTRACT_VERSION = 2  # 2: `code` and dates in the bus answers

# ResortSnow as written: 1 is the flat fields, 2 adds `reported` and `model`. Every reader takes
# both. Raising it is the Activate release, on its own, after this one has been live for a full
# deploy cycle (SPEC-api-contract, "Changing a format").
SNOW_FORMAT_WRITTEN: int = 1


class ErrorCode(StrEnum):
    """The one table of failure codes, shared with the MCP layer. Never add a private one."""

    UPSTREAM_TIMEOUT = "UPSTREAM_TIMEOUT"
    UPSTREAM_UNAVAILABLE = "UPSTREAM_UNAVAILABLE"
    NOT_FOUND = "NOT_FOUND"
    NO_DATA = "NO_DATA"
    SERVICE_ENDED = "SERVICE_ENDED"
    OUT_OF_SCOPE = "OUT_OF_SCOPE"


# The named sources of measured values. A model is never one of them.
ReportedSource = Literal["hakubavalley", "weathernews", "surfsnow"]
REPORTED_SOURCES: tuple[ReportedSource, ...] = ("hakubavalley", "weathernews", "surfsnow")


class Served(ApiModel):
    """An answer that always has all its fields, so the generated types don't make them optional."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class _Quadruple(Served):
    """A value without its source and our reading time is refused, not served."""

    # When the source says it reported it (a store calls this reportedAt). None when it prints no
    # time: never filled from `fetched_at`
    as_of: datetime | None = None
    fetched_at: datetime | None = None  # the last reading that passed validation

    @model_validator(mode="after")
    def _complete(self) -> Self:
        # `value` and `source` are declared, with their types, by the two kinds below
        known = getattr(self, "value", None) is not None
        if known and None in (getattr(self, "source", None), self.fetched_at):
            raise ValueError("a value needs its source and fetchedAt")
        return self


class Reported[T](_Quadruple):
    """A measured value. `value` None is "not reported": shown as "—", never 0 or a model's."""

    value: T | None = None
    source: ReportedSource | None = None
    # When we first read this value rather than another. Some sources restamp an old value
    # every hour, so asOf alone can't show its age. None until a store remembers.
    value_changed_at: datetime | None = None


class ModelEstimate[T](_Quadruple):
    """A model's value and how far off it may be. It lives in its own field and never stands in
    for a `Reported` one, nor feeds a ranking."""

    value: T | None = None
    spread: float | None = Field(default=None, ge=0)  # value ± spread, in the value's unit
    source: Literal["model"] = "model"
    provider: str | None = None  # whose model

    @model_validator(mode="after")
    def _has_spread(self) -> Self:
        if self.value is not None and None in (self.spread, self.as_of):
            raise ValueError("a model estimate needs its spread and asOf")
        return self


# Wider than this, an estimate helps nobody decide and is left out ("—")
MAX_SPREAD: dict[str, float] = {
    "depthAtBase": 50,  # cm
    "depthAtSummit": 50,  # cm
    "newSnowPastDay": 10,  # cm
    "temperature": 5,  # °C
}


def worth_showing[T](data_class: str, estimate: ModelEstimate[T]) -> ModelEstimate[T]:
    """The estimate, or an empty one when it is too vague; an undeclared class never shows."""
    if estimate.spread is not None and estimate.spread <= MAX_SPREAD.get(data_class, -1):
        return estimate
    return type(estimate)()


class Display(StrEnum):
    TODAY_ONLY = "today-only"  # its asOf is today in Japan; at 00:00 it becomes None, never 0
    LAST_KNOWN = "last-known"  # may be older: always dated, and never called today's
    UNTIL_VALID = "until-valid-time"  # a forecast, for the hour it is for; labelled as one


class DisplayRule(ApiModel):
    """Ages count from asOf, the time the source reports, or from fetchedAt where it prints none."""

    data_class: str
    api: Display
    home: Display
    today_page: Display
    ranking: Display | None  # None: never sorts resorts
    ranking_max_age_s: int | None  # for a last-known value in a ranking
    stale_after_s: int | None  # mark it stale
    drop_after_s: int | None  # show "—"


NOT_CHECKED_AFTER = timedelta(hours=12)  # since fetchedAt: "Not checked since {time}"
OLD_REPORT_AFTER = timedelta(hours=48)  # "Old report"
DROP_AFTER = timedelta(days=7)  # "—"
# since valueChangedAt: the neutral text "unchanged since {date}". It never marks a value, drops
# it or moves it in a ranking
UNCHANGED_AFTER = timedelta(hours=72)
DEPTH_RANKS_FOR = timedelta(hours=48)


def _s(limit: timedelta) -> int:
    return int(limit.total_seconds())


def _todays(data_class: str, home: Display) -> DisplayRule:
    return DisplayRule(
        data_class=data_class,
        api=Display.TODAY_ONLY,
        home=home,
        today_page=Display.TODAY_ONLY,
        ranking=Display.TODAY_ONLY,
        ranking_max_age_s=None,
        stale_after_s=None,
        drop_after_s=_s(DROP_AFTER) if home is Display.LAST_KNOWN else None,
    )


DISPLAY_RULES: tuple[DisplayRule, ...] = (
    DisplayRule(
        data_class="reportedDepth",
        api=Display.LAST_KNOWN,
        home=Display.LAST_KNOWN,
        today_page=Display.TODAY_ONLY,
        ranking=Display.LAST_KNOWN,
        ranking_max_age_s=_s(DEPTH_RANKS_FOR),
        stale_after_s=_s(OLD_REPORT_AFTER),
        drop_after_s=_s(DROP_AFTER),
    ),
    _todays("newSnow", home=Display.LAST_KNOWN),
    _todays("lifts", home=Display.LAST_KNOWN),
    _todays("status", home=Display.LAST_KNOWN),
    DisplayRule(
        data_class="weather",
        api=Display.UNTIL_VALID,
        home=Display.UNTIL_VALID,
        today_page=Display.UNTIL_VALID,
        ranking=None,
        ranking_max_age_s=None,
        stale_after_s=None,
        drop_after_s=None,
    ),
)
UNDECLARED = _todays("undeclared", home=Display.TODAY_ONLY)  # fail closed


def rule_for(data_class: str) -> DisplayRule:
    return next((r for r in DISPLAY_RULES if r.data_class == data_class), UNDECLARED)


def servable[T](data_class: str, reading: Reported[T], now: datetime) -> Reported[T]:
    """The reading while the API may serve it. After that the value goes and its asOf stays,
    so the page can say when the last one was."""
    rule = rule_for(data_class)
    if rule.api is Display.LAST_KNOWN:
        at = reading.as_of or reading.fetched_at
        keep = at is not None and now - at <= timedelta(seconds=rule.drop_after_s or 0)
    else:  # without a time of its own, nothing says that it is today's
        at = reading.as_of
        keep = at is not None and at.astimezone(JST).date() == now.astimezone(JST).date()
    return reading if keep else reading.model_copy(update={"value": None})


class Contract(ApiModel):
    contract_version: int
    snow_format_written: int
    error_codes: list[ErrorCode]
    reported_sources: list[ReportedSource]
    display_rules: list[DisplayRule]
    undeclared: DisplayRule
    not_checked_after_s: int  # since fetchedAt
    unchanged_after_s: int  # since valueChangedAt; text only


@cache
def current_contract() -> Contract:
    return Contract(
        contract_version=CONTRACT_VERSION,
        snow_format_written=SNOW_FORMAT_WRITTEN,
        error_codes=list(ErrorCode),
        reported_sources=list(REPORTED_SOURCES),
        display_rules=list(DISPLAY_RULES),
        undeclared=UNDECLARED,
        not_checked_after_s=_s(NOT_CHECKED_AFTER),
        unchanged_after_s=_s(UNCHANGED_AFTER),
    )


# What /api/health says, so a deploy can prove which build and which data answer.


class SourceHealth(ApiModel):
    source: ReportedSource
    latest_as_of: datetime | None  # in the current snapshot; None = nothing from it
    partition_version: int | None  # each source moves on by itself
    frozen: bool | None  # True: its last batch failed, so it stays at its last good one


class Health(ApiModel):
    status: Literal["ok"]
    build_id: str  # the deployed commit, "dev" outside a deploy
    contract_version: int
    # Every source's partition version in one text; None until the store exists (SPEC-api-contract)
    snapshot_version: str | None
    sources: list[SourceHealth]


BUILD_ID_FILE = "build_id.txt"  # written into the upload by scripts/deploy-vercel.sh


@cache
def build_id() -> str:
    stamp = files("hakuba_api") / BUILD_ID_FILE
    return stamp.read_text().strip() if stamp.is_file() else "dev"


def current_health() -> Health:
    return Health(
        status="ok",
        build_id=build_id(),
        contract_version=CONTRACT_VERSION,
        snapshot_version=None,
        sources=[
            SourceHealth(source=s, latest_as_of=None, partition_version=None, frozen=None)
            for s in REPORTED_SOURCES
        ],
    )
