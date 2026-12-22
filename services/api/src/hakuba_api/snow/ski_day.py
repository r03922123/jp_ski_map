"""Snow counted the way a skier's day runs (SPEC-snow-presentation). Pure; no I/O.

The ski day of the 23rd is the night before it, 16:00 on the 22nd to 06:00, and its daytime,
06:00 to 16:00. Night and day are summed apart, because snow that falls overnight is what you
ski in the morning.

One provider answers for a whole segment and is named on it: Weathernews when its forecast
covers every hour, else Open-Meteo. Weathernews starts at the current hour, so a segment
already under way is Open-Meteo's. Values of the two are never added together.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Literal

from hakuba_api.common.models import ApiModel
from hakuba_api.snow.compute import JST, HourlySeries
from hakuba_api.snow.sun import Sun, sun_at
from hakuba_api.snow.weathernews import WeathernewsFcst

HOUR = timedelta(hours=1)
EVENING, MORNING = 16, 6  # the night is from one to the other
DAYS = 3
STRIP_HOURS = 24

# 強風 in JMA's scale starts at a mean wind of 15 m/s; lifts stop at about this
STRONG_WIND_MS = 15.0
FREEZING_C = 0.0

WEATHERNEWS = "Weathernews forecast"
# one place for all ten resorts: across the valley the sun's angle differs by under 0.2 degrees
VALLEY = (36.70, 137.86)

OPEN_METEO = "Open-Meteo model estimate"

Flag = Literal["strong_wind", "night_freeze", "day_thaw"]


class SkiDaySegment(ApiModel):
    start: datetime
    end: datetime
    snow_cm: float | None  # at the summit; None when an hour is missing, never 0
    summit_min_c: float | None
    summit_max_c: float | None
    source: str | None  # None when nothing covers the segment
    as_of: datetime | None  # when that source was read: a saved model run can be hours old


class SkiDay(ApiModel):
    date: date
    overnight: SkiDaySegment
    daytime: SkiDaySegment
    wind_max_ms: float | None  # summit, daytime hours still ahead; None = no forecast
    flags: list[Flag]


class HourForecast(ApiModel):
    at: datetime
    temp_c: float | None
    snow_cm: float | None  # in the hour that starts at `at`
    wind_ms: float | None
    weather_code: int | None  # Weathernews'
    sun: Sun  # halfway through the hour, over the valley; computed, not a forecast


class ResortSkiDays(ApiModel):
    resort_id: str
    days: list[SkiDay]  # the current ski day first
    hours: list[HourForecast]  # summit, from the current hour
    hours_source: str | None
    hours_as_of: datetime | None


@dataclass(frozen=True)
class Hours:
    """One provider's hours, each keyed by the time it starts."""

    source: str
    as_of: datetime  # the hour it was read in
    snow_cm: dict[datetime, float] = field(default_factory=dict[datetime, float])
    summit_c: dict[datetime, float] = field(default_factory=dict[datetime, float])
    base_c: dict[datetime, float] = field(default_factory=dict[datetime, float])
    wind_ms: dict[datetime, float] = field(default_factory=dict[datetime, float])
    weather: dict[datetime, int] = field(default_factory=dict[datetime, int])


def from_weathernews(fcst: WeathernewsFcst, as_of: datetime) -> Hours:
    return Hours(
        source=WEATHERNEWS,
        as_of=as_of,
        snow_cm=fcst.summit_snow,
        summit_c=fcst.summit_temps,
        base_c=fcst.base_temps,
        wind_ms=fcst.summit_wind,
        weather=fcst.summit_weather,
    )


def from_open_meteo(base: HourlySeries, summit: HourlySeries, as_of: datetime) -> Hours:
    def known(times: list[datetime], values: list[float | None]) -> dict[datetime, float]:
        return {t: v for t, v in zip(times, values, strict=True) if v is not None}

    snow = known(summit.times, summit.snowfall_cm)
    return Hours(
        source=OPEN_METEO,
        as_of=as_of,
        # its snowfall at t fell in the hour that ends at t
        snow_cm={t - HOUR: v for t, v in snow.items()},
        summit_c=known(summit.times, summit.temperature_c),
        base_c=known(base.times, base.temperature_c),
    )


def ski_day_of(now: datetime) -> date:
    """From 16:00 the next day's ski day has begun."""
    jst = now.astimezone(JST)
    return jst.date() + timedelta(days=1 if jst.hour >= EVENING else 0)


def _hours(start: datetime, end: datetime) -> list[datetime]:
    return [start + HOUR * i for i in range(int((end - start) / HOUR))]


def _covering(
    providers: list[Hours],
    hours: list[datetime],
    values: Callable[[Hours], dict[datetime, float]],
) -> Hours | None:
    return next((p for p in providers if all(h in values(p) for h in hours)), None)


def _segment(providers: list[Hours], start: datetime, end: datetime) -> SkiDaySegment:
    hours = _hours(start, end)
    p = _covering(providers, hours, lambda p: p.snow_cm)
    temps = [p.summit_c[h] for h in hours if h in p.summit_c] if p else []
    return SkiDaySegment(
        start=start,
        end=end,
        snow_cm=round(sum(p.snow_cm[h] for h in hours), 1) if p else None,
        summit_min_c=round(min(temps), 1) if temps else None,
        summit_max_c=round(max(temps), 1) if temps else None,
        source=p.source if p else None,
        as_of=p.as_of if p else None,
    )


def _base_temps(providers: list[Hours], start: datetime, end: datetime) -> list[float]:
    hours = _hours(start, end)
    p = _covering(providers, hours, lambda p: p.base_c)
    return [p.base_c[h] for h in hours] if p else []


def _ski_day(providers: list[Hours], day: date, now: datetime) -> SkiDay:
    def at(d: date, hour: int) -> datetime:
        return datetime.combine(d, time(hour), tzinfo=JST)

    eve, dawn, dusk = at(day - timedelta(days=1), EVENING), at(day, MORNING), at(day, EVENING)
    day_before = _base_temps(providers, at(day - timedelta(days=1), MORNING), eve)
    night = _base_temps(providers, eve, dawn)
    daytime = _base_temps(providers, dawn, dusk)
    winds = [
        p.wind_ms[h] for p in providers for h in _hours(dawn, dusk) if h >= now and h in p.wind_ms
    ]
    wind = max(winds, default=None)

    flags: list[Flag] = []
    if wind is not None and wind >= STRONG_WIND_MS:
        flags.append("strong_wind")
    # thawed at the foot by day, then frozen: a hard surface in the morning
    if day_before and night and max(day_before) > FREEZING_C >= min(night):
        flags.append("night_freeze")
    if daytime and max(daytime) > FREEZING_C:
        flags.append("day_thaw")
    return SkiDay(
        date=day,
        overnight=_segment(providers, eve, dawn),
        daytime=_segment(providers, dawn, dusk),
        wind_max_ms=wind,
        flags=flags,
    )


def build_ski_days(resort_id: str, providers: list[Hours], now: datetime) -> ResortSkiDays:
    """`providers` in order of preference."""
    hour = now.astimezone(JST).replace(minute=0, second=0, microsecond=0)
    first = ski_day_of(now)
    strip = next((p for p in providers if hour in p.summit_c), None)
    return ResortSkiDays(
        resort_id=resort_id,
        days=[_ski_day(providers, first + timedelta(days=i), hour) for i in range(DAYS)],
        hours=[
            HourForecast(
                at=h,
                temp_c=strip.summit_c.get(h),
                snow_cm=strip.snow_cm.get(h),
                wind_ms=strip.wind_ms.get(h),
                weather_code=strip.weather.get(h),
                sun=sun_at(h + HOUR / 2, *VALLEY),
            )
            for h in _hours(hour, hour + HOUR * STRIP_HOURS)
        ]
        if strip
        else [],
        hours_source=strip.source if strip else None,
        hours_as_of=strip.as_of if strip else None,
    )
