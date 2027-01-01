"""ResortSnow: the one snow-and-temperature record every consumer reads (SPEC-snow-conditions).

Map markers, the ranked list, resort detail and the MCP tools all read values composed by
`snow.router.get_snow`. Its `reported` and `model` hold the two apart (SPEC-api-contract); the
older flat fields hold the reported depth, or the model's only where nothing is reported.

`None` means "no data" and the UI shows "—"; it is never replaced by 0.
"""

from collections import Counter
from datetime import datetime, timedelta
from typing import Literal

from pydantic import Field

from hakuba_api import contract
from hakuba_api.catalog import Resort
from hakuba_api.common import JST, ApiModel
from hakuba_api.contract import Reported, ReportedSource, servable
from hakuba_api.snow.lift_lines import CYCLES, LINES
from hakuba_api.snow.models import (
    LiftCount,
    LiftRecord,
    LiftStatus,
    ModelValues,
    NewSnow,
    OpenStatus,
    ReportedValues,
    SnowDepth,
    SnowReport,
    SummitTemps,
    surface_of,
)
from hakuba_api.snow.models import ReportedDepth as ReportedDepthValue
from hakuba_api.snow.openmeteo import HourlySeries
from hakuba_api.snow.reported import RESORT_REPORT, ReportedDepth, ReportedSnow
from hakuba_api.snow.weathernews import WeathernewsFcst

# The model's half: pure snow maths over Open-Meteo hourly series (no I/O).


def _window(series: HourlySeries, start: datetime, end: datetime) -> list[int] | None:
    """Indices with start < t <= end, or None if the data doesn't cover the window."""
    indices = [i for i, t in enumerate(series.times) if start < t <= end]
    expected_hours = int((end - start) / timedelta(hours=1))
    return indices if len(indices) == expected_hours else None


def _sum(values: list[float | None], indices: list[int] | None) -> float | None:
    if indices is None:
        return None
    picked = [values[i] for i in indices]
    if any(v is None for v in picked):
        return None
    return round(sum(v for v in picked if v is not None), 1)


def _at(values: list[float | None], series: HourlySeries, now: datetime) -> float | None:
    return next((values[i] for i, t in enumerate(series.times) if t == now), None)


def _temp_now(series: HourlySeries, now: datetime) -> float | None:
    temp = _at(series.temperature_c, series, now)
    return None if temp is None else round(temp, 1)


def _depth_cm(series: HourlySeries, now: datetime) -> int | None:
    depth = _at(series.snow_depth_m, series, now)
    return None if depth is None else round(depth * 100)


def build_report(
    resort_id: str, base: HourlySeries, summit: HourlySeries, now: datetime
) -> SnowReport:
    now = now.astimezone(JST).replace(minute=0, second=0, microsecond=0)
    day = timedelta(hours=24)

    next_day = _window(summit, now, now + day)
    temps = (
        [summit.temperature_c[i] for i in next_day if summit.temperature_c[i] is not None]
        if next_day
        else []
    )

    return SnowReport(
        resort_id=resort_id,
        as_of=now,
        depth_cm=SnowDepth(
            base=_depth_cm(base, now), summit=_depth_cm(summit, now), source="model"
        ),
        new_snow_cm=NewSnow(
            past24h=_sum(summit.snowfall_cm, _window(summit, now - day, now)),
            past72h=_sum(summit.snowfall_cm, _window(summit, now - 3 * day, now)),
            next24h=_sum(summit.snowfall_cm, next_day),
            next72h=_sum(summit.snowfall_cm, _window(summit, now, now + 3 * day)),
        ),
        temp_c=SummitTemps(
            summit_min=min(temps) if temps else None,  # type: ignore[type-var]
            summit_max=max(temps) if temps else None,  # type: ignore[type-var]
            summit_now=_temp_now(summit, now),
            base_now=_temp_now(base, now),
        ),
    )


# The composed record: what is reported goes ahead of the model.

NO_DEPTH = "No depth data"


class ResortSnow(ApiModel):
    """The frozen contract is the first eight fields (never rename or remove them); the rest
    is additive and says where each quantity comes from. When the depth is reported,
    `reported_depth_cm` has it and base and summit are None: no page says which it is."""

    resort_id: str
    base_depth_cm: int | None
    summit_depth_cm: int | None
    new_snow_cm: float | None  # the resort's "today", else the model's past 24 h at the summit
    temperature_c: float | None  # forecast for the current hour, at `elevation_m`
    elevation_m: int | None  # elevation the temperature refers to; None = model terrain height
    source: str  # of the depth
    as_of: datetime  # of the depth
    depth_source: Literal["reported", "model"] | None
    reported_depth_cm: int | None
    reported_depth_at: str | None  # measuring point as published; None = not named
    new_snow_as_of: datetime
    new_snow_source: str
    temperature_source: str
    temperature_as_of: datetime
    lifts: LiftStatus | None = None
    # Format 2: every value with its source, asOf and fetchedAt, the two kinds apart. Off the
    # wire while format 1 is written. The fields above mix them (`new_snow_cm` falls back to the
    # model) and are kept until consumers have moved.
    reported: ReportedValues | None = Field(default=None, exclude_if=lambda v: v is None)
    model: ModelValues | None = Field(default=None, exclude_if=lambda v: v is None)


def headline_depth_cm(depth: SnowDepth) -> int | None:
    """The one depth to compare resorts by: the reported figure, else the model's summit."""
    return depth.reported if depth.source == "reported" else depth.summit


def headline_new_snow_cm(new: NewSnow) -> float | None:
    """The one new-snow figure: what the resort reports, else the model's past 24 h."""
    return new.past24h if new.reported is None else new.reported


def with_reported(report: SnowReport, reported: ReportedSnow | None, now: datetime) -> SnowReport:
    """The model's report with what is reported or forecast by Weathernews put ahead of it."""
    if reported is None:
        return report
    update: dict[str, object] = {}
    if reported.depth is not None:
        update["depth_cm"] = _reported_depth(reported.depth)
    if (new := reported.new_snow) is not None:
        update["new_snow_cm"] = report.new_snow_cm.model_copy(
            update={"reported": float(new.cm), "provider": new.provider, "as_of": new.as_of}
        )
    if (temps := _forecast_temps(reported.forecast, now)) is not None:
        update["temp_c"] = temps
    if (lifts := reported.lifts) is not None:
        at = lifts.as_of.astimezone(JST)
        midnight = at.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        cycle = CYCLES.get(report.resort_id)
        until = min(at + cycle, midnight) if cycle else None
        # Recheck cached readings at request time, not the half-hour fetch slot.
        if not at <= now < (until or midnight):
            update["lifts"] = None
        else:
            counts = Counter(name for name, _ in lifts.rows)
            records: list[LiftRecord] = []
            for name, word in lifts.rows:
                line = LINES.get((report.resort_id, name)) if counts[name] == 1 else None
                records.append(
                    LiftRecord(
                        name=name,
                        line_id=line,
                        reported_status=word,
                        # HOLD and STAND BY light no line: neither running nor closed
                        status=word
                        if until and line and (word == "OPEN" or word == "CLOSED")
                        else "UNKNOWN",
                        as_of=at,
                        source=RESORT_REPORT,
                    )
                )
            update["lifts"] = LiftStatus(
                open=lifts.open,
                total=lifts.total,
                as_of=lifts.as_of,
                source=RESORT_REPORT,
                records=records,
                valid_until=until,
            )
    update["surface_report"] = reported.surface
    update["surface"] = surface_of(reported.surface.text) if reported.surface else None
    update["reported_values"] = _reported_values(reported, now)
    return report.model_copy(update=update)


def _reported_values(r: ReportedSnow, now: datetime) -> ReportedValues:
    """What the contract calls reported."""
    if r.fetched_at is None:
        return ReportedValues()

    def read[T](
        data_class: str,
        value: T,
        as_of: datetime | None,
        source: ReportedSource = "hakubavalley",
    ) -> Reported[T]:
        reading = Reported(value=value, source=source, as_of=as_of, fetched_at=r.fetched_at)
        return servable(data_class, reading, now)

    values = ReportedValues()
    if (lifts := r.lifts) is not None:
        count = LiftCount(open=lifts.open, total=lifts.total)
        values.lifts = read("lifts", count, lifts.as_of)
        # None runs but one is on HOLD or STAND BY: neither word is true
        if lifts.open or lifts.closed:
            status = OpenStatus.OPEN if lifts.open else OpenStatus.CLOSED
            values.status = read("status", status, lifts.as_of)
    if r.new_snow is not None:
        # A 0 here is a number the resort published today; the parser reads a blank as no report
        values.new_snow = read("newSnow", r.new_snow.cm, r.new_snow.as_of)
    # No snow on the ground is believed only of a resort that says it is closed.
    depth = r.depth
    if depth and (depth.depth_cm > 0 or values.status.value is OpenStatus.CLOSED):
        if depth.provider == RESORT_REPORT:
            reading = read("reportedDepth", depth.depth_cm, depth.as_of)
        else:  # Weathernews prints no time; its `as_of` is only when we read it
            reading = read("reportedDepth", depth.depth_cm, None, "weathernews")
        values.reported_depth = ReportedDepthValue(**dict(reading), measurement_location=depth.at)
    return values


def _reported_depth(d: ReportedDepth) -> SnowDepth:
    return SnowDepth(
        base=None,
        summit=None,
        source="reported",
        reported=d.depth_cm,
        reported_at=d.at,
        provider=d.provider,
        as_of=d.as_of,
    )


def _forecast_temps(fcst: WeathernewsFcst | None, now: datetime) -> SummitTemps | None:
    """All of the temperatures from one provider, or None to keep all of the model's."""
    hour = now.replace(minute=0, second=0, microsecond=0)
    if fcst is None or hour not in fcst.summit_temps:
        return None
    day = [t for at, t in fcst.summit_temps.items() if hour < at <= hour + timedelta(hours=24)]
    return SummitTemps(
        summit_min=min(day, default=None),
        summit_max=max(day, default=None),
        summit_now=fcst.summit_temps[hour],
        base_now=fcst.base_temps.get(hour),
        source="Weathernews forecast",
        as_of=hour,
        summit_elevation_m=fcst.summit_elevation_m,
    )


def resort_snow(report: SnowReport, resort: Resort) -> ResortSnow:
    depth, temps = report.depth_cm, report.temp_c
    known = any(d is not None for d in (depth.reported, depth.summit, depth.base))
    elevation = temps.summit_elevation_m or resort.stats.top_elevation_m
    return ResortSnow(
        resort_id=report.resort_id,
        base_depth_cm=depth.base,
        summit_depth_cm=depth.summit,
        new_snow_cm=headline_new_snow_cm(report.new_snow_cm),
        temperature_c=temps.summit_now,
        elevation_m=elevation,
        source=depth.provider if known else NO_DEPTH,
        as_of=depth.as_of or report.as_of,
        depth_source=depth.source if known else None,
        reported_depth_cm=depth.reported,
        reported_depth_at=depth.reported_at,
        new_snow_as_of=report.new_snow_cm.as_of or report.as_of,
        new_snow_source=report.new_snow_cm.provider,
        temperature_source=temps.source,
        temperature_as_of=temps.as_of or report.as_of,
        lifts=report.lifts,
        reported=report.reported_values if contract.SNOW_FORMAT_WRITTEN >= 2 else None,
    )
