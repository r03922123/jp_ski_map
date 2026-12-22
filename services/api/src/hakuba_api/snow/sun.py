"""Where the sun stands, for the table's light (SPEC-hakuba-table T3). Pure; no I/O.

The low-precision solar formulas of the Astronomical Almanac (as in Reda & Andreas' and NOAA's
notes): within about 0.01° between 1950 and 2050, far finer than light on a 30 m terrain
needs. No refraction, and no mountains: the ridge hides a low sun that this calls up.
"""

from datetime import UTC, datetime
from math import asin, atan2, cos, degrees, radians, sin

from hakuba_api.common.models import ApiModel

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
