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

from pydantic import ConfigDict, model_validator

from hakuba_api.common import JST, ApiModel

# Raise it with any change to a shape or a rule in this file, `ResortSnow` or `Health`.
CONTRACT_VERSION = 1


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
    """A model's value. It lives in its own field and never stands in for a `Reported` one."""

    value: T | None = None
    source: Literal["model"] = "model"
    provider: str | None = None  # whose model


class Display(StrEnum):
    TODAY_ONLY = "today-only"  # only while its asOf is today in Japan; else None, not an error
    LAST_KNOWN = "last-known-allowed"  # may be older, always with its source and asOf


class DisplayRule(ApiModel):
    data_class: str
    api: Display
    # The home page may keep the last value it was given, with source and asOf
    home: Display
    # Past this age a last-known value must be marked stale; None where nothing outlives its day
    stale_after_s: int | None


_STALE_AFTER_S = 24 * 3600


def _rule(data_class: str, api: Display, home: Display) -> DisplayRule:
    outlives = Display.LAST_KNOWN in (api, home)
    return DisplayRule(
        data_class=data_class,
        api=api,
        home=home,
        stale_after_s=_STALE_AFTER_S if outlives else None,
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


def servable[T](data_class: str, reading: Reported[T], today: date) -> Reported[T]:
    """The reading, or an empty one when its class is today-only and its day has passed."""
    if reading.as_of is None or display_of(data_class) is Display.LAST_KNOWN:
        return reading
    return reading if reading.as_of.astimezone(JST).date() == today else type(reading)()


class Contract(ApiModel):
    contract_version: int
    error_codes: list[ErrorCode]
    reported_sources: list[ReportedSource]
    display_rules: list[DisplayRule]
    undeclared_display: Display


def current_contract() -> Contract:
    return Contract(
        contract_version=CONTRACT_VERSION,
        error_codes=list(ErrorCode),
        reported_sources=list(REPORTED_SOURCES),
        display_rules=list(DISPLAY_RULES),
        undeclared_display=display_of(""),
    )


# What /api/health says, so a deploy can prove which build and which data answer.


class SourceHealth(ApiModel):
    source: ReportedSource
    latest_as_of: datetime | None  # in the current snapshot; None = nothing from it


class Health(ApiModel):
    status: Literal["ok"]
    build_id: str  # the deployed commit, "dev" outside a deploy
    contract_version: int
    snapshot_version: int | None  # None until the snapshot store exists (SPEC-api-contract)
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
        sources=[SourceHealth(source=s, latest_as_of=None) for s in REPORTED_SOURCES],
    )
