"""Snow counted the way a skier's day runs (SPEC-snow-presentation). Pure; no I/O.

The ski day of the 23rd is the night before it, 16:00 on the 22nd to 06:00, and its daytime,
06:00 to 16:00. Night and day are summed apart, because snow that falls overnight is what you
ski in the morning.

One provider answers for a whole segment and is named on it: Weathernews when its forecast
covers every hour, else Open-Meteo. Weathernews starts at the current hour, so a segment
already under way is Open-Meteo's as a whole; its hours still to come are summed apart (`ahead`),
where both have a say. Values of the two are never added together. They can differ by half, so a
segment also gives what each of them says.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from math import asin, atan2, cos, degrees, radians, sin
from typing import Literal

from hakuba_api.common import JST, ApiModel
from hakuba_api.snow.openmeteo import HourlySeries
from hakuba_api.snow.weathernews import WeathernewsFcst

# Where the sun stands, for the table's light (SPEC-hakuba-table T3). Pure; no I/O.
#
# The low-precision solar formulas of the Astronomical Almanac (as in Reda & Andreas' and NOAA's
# notes): within about 0.01° between 1950 and 2050, far finer than light on a 30 m terrain
# needs. No refraction, and no mountains: the ridge hides a low sun that this calls up.

J2000 = datetime(2000, 1, 1, 12, tzinfo=UTC)


class Sun(ApiModel):
    azimuth_deg: float  # clockwise from north
    altitude_deg: float  # above a flat horizon; below 0 the sun is down


def sun_at(when: datetime, lat: float, lng: float) -> Sun:
    n = (when - J2000).total_seconds() / 86_400
    mean_longitude = 280.460 + 0.9856474 * n
    anomaly = radians(357.528 + 0.9856003 * n)
    ecliptic = radians(mean_longitude + 1.915 * sin(anomaly) + 0.020 * sin(2 * anomaly))
    obliquity = radians(23.439 - 0.0000004 * n)
    right_ascension = atan2(cos(obliquity) * sin(ecliptic), cos(ecliptic))
    declination = asin(sin(obliquity) * sin(ecliptic))
    sidereal = radians(280.46062 + 360.98564737 * n + lng)
    hour_angle = sidereal - right_ascension
    phi = radians(lat)
    altitude = asin(sin(phi) * sin(declination) + cos(phi) * cos(declination) * cos(hour_angle))
    azimuth = atan2(
        -sin(hour_angle) * cos(declination),
        cos(phi) * sin(declination) - sin(phi) * cos(declination) * cos(hour_angle),
    )
    return Sun(
        azimuth_deg=round(degrees(azimuth) % 360, 1), altitude_deg=round(degrees(altitude), 1)
    )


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


class SnowEstimate(ApiModel):
    """One provider's snowfall for every hour of a segment, or of what is ahead of it."""

    source: str
    snow_cm: float  # at the summit
    as_of: datetime


class SnowAhead(ApiModel):
    """The hours of a segment under way that are still to come, the current one included: the ones
    the hourly strip shows."""

    start: datetime
    estimates: list[SnowEstimate]  # as the segment's


class SkiDaySegment(ApiModel):
    start: datetime
    end: datetime
    snow_cm: float | None  # at the summit; None when an hour is missing, never 0
    summit_min_c: float | None
    summit_max_c: float | None
    source: str | None  # None when nothing covers the segment
    as_of: datetime | None  # when that source was read: a saved model run can be hours old
    # every provider that covers the segment, the one above first; empty when none does
    estimates: list[SnowEstimate]
    ahead: SnowAhead | None = None  # None before the segment begins and once it is over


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
    sun: Sun  # halfway through the hour, over the resort; computed, not a forecast


class ProfileHour(ApiModel):
    at: datetime
    freezing_m: float | None
    rain_likely: bool | None


class ProfileForecast(ApiModel):
    source: str
    as_of: datetime
    hours: list[ProfileHour]


class ResortSkiDays(ApiModel):
    profile_forecast: ProfileForecast | None = None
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
    freezing_m: dict[datetime, float] = field(default_factory=dict[datetime, float])
    rain_likely: dict[datetime, bool] = field(default_factory=dict[datetime, bool])
    weather: dict[datetime, int] = field(default_factory=dict[datetime, int])
    # degrees the wind comes from; Weathernews gives it, and we read it for the current hour only
    wind_from: dict[datetime, float] = field(default_factory=dict[datetime, float])


def from_weathernews(fcst: WeathernewsFcst, as_of: datetime) -> Hours:
    return Hours(
        source=WEATHERNEWS,
        as_of=as_of,
        snow_cm=fcst.summit_snow,
        summit_c=fcst.summit_temps,
        base_c=fcst.base_temps,
        wind_ms=fcst.summit_wind,
        weather=fcst.summit_weather,
        wind_from={as_of: fcst.wind_dir_deg} if fcst.wind_dir_deg is not None else {},
    )


# Open-Meteo WMO 4677 codes -> Weathernews-compatible code bands used by the UI
# (100 clear, 101 partly cloudy, 200 cloudy/fog, 300 rain/storm, 400 snow).
_WMO_WEATHER_CODE: dict[int, int] = {
    0: 100,
    1: 101,
    2: 101,
    3: 200,
    45: 200,
    48: 200,
    **dict.fromkeys((51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99), 300),
    **dict.fromkeys((71, 73, 75, 77, 85, 86), 400),
}


def wmo_to_weather_code(code: int) -> int | None:
    """Map an Open-Meteo WMO weather code to the UI's weather code bands; unknown -> None."""
    return _WMO_WEATHER_CODE.get(code)


def from_open_meteo(base: HourlySeries, summit: HourlySeries, as_of: datetime) -> Hours:
    def known(times: list[datetime], values: list[float | None]) -> dict[datetime, float]:
        return {t: v for t, v in zip(times, values, strict=True) if v is not None}

    snow = known(summit.times, summit.snowfall_cm)
    # Freezing height is instantaneous. Rain and showers are amounts for the preceding hour.
    rain = known(base.times, base.rain) if base.rain is not None else {}
    showers = known(base.times, base.showers) if base.showers is not None else {}
    base_c = known(base.times, base.temperature_c)

    def frozen(t: datetime) -> bool:
        """Below 0 degrees from one end of the hour to the other: the model counts snow showers
        among its showers."""
        ends = [base_c[x] for x in (t - HOUR, t) if x in base_c]
        return len(ends) == 2 and max(ends) < FREEZING_C

    weather: dict[datetime, int] = {}
    if summit.weather_code is not None:
        for t, code in zip(summit.times, summit.weather_code, strict=True):
            if code is not None and (mapped := wmo_to_weather_code(code)) is not None:
                weather[t] = mapped

    return Hours(
        source=OPEN_METEO,
        freezing_m=known(base.times, base.freezing_level_height)
        if base.freezing_level_height is not None
        else {},
        rain_likely={
            t - HOUR: (rain.get(t, 0) > 0 or showers.get(t, 0) > 0) and not frozen(t)
            for t in rain.keys() | showers.keys()
            if (t in rain and t in showers) or rain.get(t, 0) > 0 or showers.get(t, 0) > 0
        },
        as_of=as_of,
        # its snowfall at t fell in the hour that ends at t
        snow_cm={t - HOUR: v for t, v in snow.items()},
        summit_c=known(summit.times, summit.temperature_c),
        base_c=base_c,
        wind_ms=known(summit.times, summit.wind_speed_ms)
        if summit.wind_speed_ms is not None
        else {},
        wind_from=known(summit.times, summit.wind_direction_deg)
        if summit.wind_direction_deg is not None
        else {},
        weather=weather,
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


def _estimates(providers: list[Hours], hours: list[datetime]) -> list[SnowEstimate]:
    return [
        SnowEstimate(
            source=p.source, snow_cm=round(sum(p.snow_cm[h] for h in hours), 1), as_of=p.as_of
        )
        for p in providers
        if all(h in p.snow_cm for h in hours)
    ]


def _segment(
    providers: list[Hours], start: datetime, end: datetime, now: datetime
) -> SkiDaySegment:
    hours = _hours(start, end)
    p = _covering(providers, hours, lambda p: p.snow_cm)
    estimates = _estimates(providers, hours)
    temps = [p.summit_c[h] for h in hours if h in p.summit_c] if p else []
    return SkiDaySegment(
        start=start,
        end=end,
        snow_cm=estimates[0].snow_cm if estimates else None,
        summit_min_c=round(min(temps), 1) if temps else None,
        summit_max_c=round(max(temps), 1) if temps else None,
        source=p.source if p else None,
        as_of=p.as_of if p else None,
        estimates=estimates,
        ahead=SnowAhead(start=now, estimates=_estimates(providers, _hours(now, end)))
        if start < now < end
        else None,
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
        overnight=_segment(providers, eve, dawn, now),
        daytime=_segment(providers, dawn, dusk, now),
        wind_max_ms=wind,
        flags=flags,
    )


def build_ski_days(
    resort_id: str,
    providers: list[Hours],
    now: datetime,
    sun_over: tuple[float, float] = VALLEY,
) -> ResortSkiDays:
    """`providers` in order of preference."""
    hour = now.astimezone(JST).replace(minute=0, second=0, microsecond=0)
    first = ski_day_of(now)
    strip = next((p for p in providers if hour in p.summit_c), None)
    model = next((p for p in providers if p.source == OPEN_METEO), None)
    return ResortSkiDays(
        profile_forecast=ProfileForecast(
            source=model.source,
            as_of=model.as_of,
            hours=[
                ProfileHour(
                    at=h, freezing_m=model.freezing_m.get(h), rain_likely=model.rain_likely.get(h)
                )
                for h in _hours(hour, hour + HOUR * STRIP_HOURS)
            ],
        )
        if model and (model.freezing_m or model.rain_likely)
        else None,
        resort_id=resort_id,
        days=[_ski_day(providers, first + timedelta(days=i), hour) for i in range(DAYS)],
        hours=[
            HourForecast(
                at=h,
                temp_c=strip.summit_c.get(h),
                snow_cm=strip.snow_cm.get(h),
                wind_ms=strip.wind_ms.get(h),
                weather_code=strip.weather.get(h),
                sun=sun_at(h + HOUR / 2, *sun_over),
            )
            for h in _hours(hour, hour + HOUR * STRIP_HOURS)
        ]
        if strip
        else [],
        hours_source=strip.source if strip else None,
        hours_as_of=strip.as_of if strip else None,
    )
