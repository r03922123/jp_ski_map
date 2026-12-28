"""Where a snow figure comes from, as the tools say it (SPEC-agent-tools, "Snow values").

A reading is {value, source, asOf, fetchedAt, stale, provenance}. `reported` is the resort's own
figure or Weathernews' observed depth; `model` is an estimate and lives under `modelEstimate` or
`forecast`, never in a reported field. `stale` is over 90 minutes old, null without a time. The API
is moving to the same split (SPEC-api-contract, format 2). Until it writes that, its flat fields are
read and `fetchedAt` is null: a time we don't have is not made up.
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Literal, cast

SOURCE_NAMES = {
    "hakubavalley": "Reported by the resort (hakubavalley.com)",
    "weathernews": "Reported depth (Weathernews)",
    "surfsnow": "Reported (SURF&SNOW)",
}
# The API's provider names for figures somebody measured
REPORTERS = frozenset(SOURCE_NAMES.values())
NO_TIME = SOURCE_NAMES["weathernews"]  # it prints no time: the flat asOf is when we read it
MODEL = "Open-Meteo model estimate"
# Estimates that missed the reports too often to show: "depthCm", "newSnowCm". A test keeps this
# equal to what ml/registry/snow_scorecard.json says.
HIDDEN_ESTIMATES: frozenset[str] = frozenset()
STALE = timedelta(minutes=90)  # as the web marks an old number (SPEC-snow-presentation)
JST = timezone(timedelta(hours=9))


def _minute(iso: str | None) -> str | None:
    return datetime.fromisoformat(iso).strftime("%Y-%m-%dT%H:%M") if iso else None


def _now() -> datetime:
    return datetime.now(JST)


def _stale(iso: str | None) -> bool | None:
    """Older than 90 minutes; None without a time."""
    if not iso:
        return None
    at = datetime.fromisoformat(iso)
    return _now() - (at if at.tzinfo else at.replace(tzinfo=JST)) > STALE


def _dict(value: Any) -> dict[str, Any]:
    return cast(dict[str, Any], value) if isinstance(value, dict) else {}


def reading(
    value: float | None,
    source: str | None,
    as_of: str | None,
    fetched_at: str | None = None,
    kind: Literal["reported", "model"] = "reported",
) -> dict[str, Any]:
    """One value with its five companions. A `reported` one whose source is not a reporter is
    refused: the value is dropped, not relabelled."""
    if value is None or (kind == "reported" and source not in REPORTERS):
        value = source = as_of = fetched_at = None
    if kind == "reported" and source == NO_TIME and fetched_at is None:
        as_of, fetched_at = None, as_of
    return {
        "value": value,
        "source": source,
        "asOf": _minute(as_of),
        "fetchedAt": _minute(fetched_at),
        "stale": _stale(as_of or fetched_at),
        "provenance": kind,
    }


def _format2(contract: dict[str, Any], name: str) -> dict[str, Any] | None:
    """The API's own quadruple when it sends one."""
    if (half := contract.get("reported")) is None:
        return None
    r = _dict(_dict(half).get(name))
    source = r.get("source")
    return reading(r.get("value"), SOURCE_NAMES.get(str(source)), r.get("asOf"), r.get("fetchedAt"))


def depth(contract: dict[str, Any]) -> dict[str, Any]:
    if (new := _format2(contract, "reportedDepth")) is not None:
        return new
    reported = contract.get("depthSource") == "reported"
    return reading(
        contract.get("reportedDepthCm") if reported else None,
        contract.get("source"),
        contract.get("asOf"),
    )


def measured_at(contract: dict[str, Any]) -> str | None:
    named = _dict(_dict(contract.get("reported")).get("reportedDepth")).get("measurementLocation")
    return named or contract.get("reportedDepthAt")


def new_snow(contract: dict[str, Any], report: dict[str, Any]) -> dict[str, Any]:
    """Today's snowfall. The contract's flat `newSnowCm` falls back to the model, so the report's
    own `reported` figure is read instead."""
    if (new := _format2(contract, "newSnow")) is not None:
        return new
    figure = _dict(report.get("newSnowCm"))
    return reading(figure.get("reported"), figure.get("provider"), figure.get("asOf"))


def fallback(
    report: dict[str, Any], depth_cm: float | None, new_cm: float | None
) -> dict[str, dict[str, Any]]:
    """{"modelEstimate": …} for the figures the resort did not report; {} when it reported both or
    the model has nothing, or its scorecard hides it."""
    at = report.get("asOf")
    depth, new = _dict(report.get("depthCm")), _dict(report.get("newSnowCm"))
    show_depth = depth_cm is None and "depthCm" not in HIDDEN_ESTIMATES
    show_new = new_cm is None and "newSnowCm" not in HIDDEN_ESTIMATES
    figures = {
        "summitDepthCm": depth.get("summit") if show_depth else None,
        "baseDepthCm": depth.get("base") if show_depth else None,
        "newSnowPast24hCm": new.get("past24h") if show_new else None,
    }
    known = {k: reading(v, MODEL, at, kind="model") for k, v in figures.items() if v is not None}
    return {"modelEstimate": known} if known else {}


def forecast(report: dict[str, Any]) -> dict[str, Any]:
    new = _dict(report.get("newSnowCm"))
    return {
        f"newSnowNext{h}hCm": reading(new.get(f"next{h}h"), MODEL, report.get("asOf"), kind="model")
        for h in (24, 72)
    }
