"""The API contract every consumer shares: the quadruple a value is served with, the error codes,
which data may be shown after its day, and the version of all of it (SPEC-api-contract).

Defined here and nowhere else. The web app reads it through the generated `api-types.ts` and the
MCP layer over HTTP, from `GET /api/contract`.
"""

from datetime import date, datetime
from enum import StrEnum
from functools import cache
from importlib.resources import files
from typing import Literal, Self

from pydantic import ConfigDict, Field, model_validator

from hakuba_api.common import JST, ApiModel

# Raise it with any change to a shape or a rule in this file, `ResortSnow` or `Health`.
CONTRACT_VERSION = 1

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
    """A value without its source, its own time and our reading time is refused, not served."""

    as_of: datetime | None = None  # when the source says it was true
    fetched_at: datetime | None = None  # when we read it

    @model_validator(mode="after")
    def _complete(self) -> Self:
        # `value` and `source` are declared, with their types, by the two kinds below
        known = getattr(self, "value", None) is not None
        parts = (getattr(self, "source", None), self.as_of, self.fetched_at)
        if known and None in parts:
            raise ValueError("a value needs its source, asOf and fetchedAt")
        return self


class Reported[T](_Quadruple):
    """A measured value. `value` None is "not reported": shown as "—", never 0 or a model's."""

    value: T | None = None
    source: ReportedSource | None = None


class ModelEstimate[T](_Quadruple):
    """A model's value and how far off it may be. It lives in its own field and never stands in
    for a `Reported` one, nor feeds a ranking."""

    value: T | None = None
    spread: float | None = Field(default=None, ge=0)  # value ± spread, in the value's unit
    source: Literal["model"] = "model"
    provider: str | None = None  # whose model

    @model_validator(mode="after")
    def _has_spread(self) -> Self:
        if self.value is not None and self.spread is None:
            raise ValueError("a model estimate needs its spread")
        return self


# Wider than this, an estimate helps nobody decide and is left out ("—")
MAX_SPREAD: dict[str, float] = {
    "baseDepth": 50,  # cm
    "summitDepth": 50,  # cm
    "newSnowPastDay": 10,  # cm
    "temperature": 5,  # °C
}


def worth_showing[T](data_class: str, estimate: ModelEstimate[T]) -> ModelEstimate[T]:
    """The estimate, or an empty one when it is too vague; an undeclared class never shows."""
    if estimate.spread is not None and estimate.spread <= MAX_SPREAD.get(data_class, -1):
        return estimate
    return type(estimate)()


class Display(StrEnum):
    TODAY_ONLY = "today-only"
    # The last value may stand in when a refresh fails, with its asOf, until the hard limit
    LAST_KNOWN = "last-known-allowed"


class DisplayRule(ApiModel):
    data_class: str
    api: Display
    home: Display  # what the home page may do with the last value it was given
    # Counted from fetchedAt, the ingest's rhythm: past it a last-known value is marked stale.
    # None where nothing is ever served stale.
    soft_ttl_s: int | None
    # Counted from asOf: past it the value is dropped and its asOf kept
    hard_limit: Literal["next-service-date"]


_SNOW_EVERY_S = 30 * 60


def _rule(data_class: str, api: Display, home: Display) -> DisplayRule:
    return DisplayRule(
        data_class=data_class,
        api=api,
        home=home,
        soft_ttl_s=_SNOW_EVERY_S if Display.LAST_KNOWN in (api, home) else None,
        hard_limit="next-service-date",
    )


DISPLAY_RULES: tuple[DisplayRule, ...] = (
    _rule("lifts", api=Display.TODAY_ONLY, home=Display.LAST_KNOWN),
    _rule("status", api=Display.TODAY_ONLY, home=Display.LAST_KNOWN),
    _rule("newSnow", api=Display.TODAY_ONLY, home=Display.TODAY_ONLY),
    _rule("depth", api=Display.LAST_KNOWN, home=Display.LAST_KNOWN),
)


def display_of(data_class: str) -> Display:
    """What the API may serve; a class nobody declared is today-only (fail closed)."""
    rule = next((r for r in DISPLAY_RULES if r.data_class == data_class), None)
    return rule.api if rule else Display.TODAY_ONLY


def servable[T](reading: Reported[T], today: date) -> Reported[T]:
    """The reading while its own day lasts in Japan. After that the value goes and its asOf
    stays, so the page can say when the last one was. This is both classes' last moment."""
    if reading.as_of is None or reading.as_of.astimezone(JST).date() == today:
        return reading
    return reading.model_copy(update={"value": None})


class Contract(ApiModel):
    contract_version: int
    snow_format_written: int
    error_codes: list[ErrorCode]
    reported_sources: list[ReportedSource]
    display_rules: list[DisplayRule]
    undeclared_display: Display


def current_contract() -> Contract:
    return Contract(
        contract_version=CONTRACT_VERSION,
        snow_format_written=SNOW_FORMAT_WRITTEN,
        error_codes=list(ErrorCode),
        reported_sources=list(REPORTED_SOURCES),
        display_rules=list(DISPLAY_RULES),
        undeclared_display=display_of(""),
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
