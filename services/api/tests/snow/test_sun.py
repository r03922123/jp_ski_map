"""Where the sun stands over the valley (SPEC-hakuba-table T3), against almanac facts."""

from datetime import datetime

import pytest

from hakuba_api.snow.compute import JST
from hakuba_api.snow.sun import sun_at

LAT, LNG = 36.70, 137.86


def at(month: int, day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2027, month, day, hour, minute, tzinfo=JST)


# Noon comes 11 minutes before 12:00 here, as 137.86°E is east of Japan's 135°E, give or take
# the equation of time (-7 min in March, +2 in December). Then the sun is due south, at
# 90° - latitude + declination.
@pytest.mark.parametrize(
    ("noon", "altitude"),
    [
        (at(12, 22, 11, 47), 90 - LAT - 23.44),
        (at(3, 21, 11, 56), 90 - LAT + 0.0),
        (at(6, 21, 11, 50), 90 - LAT + 23.44),
    ],
)
def test_at_noon_it_stands_due_south_at_the_season_s_height(
    noon: datetime, altitude: float
) -> None:
    sun = sun_at(noon, LAT, LNG)
    assert sun.altitude_deg == pytest.approx(altitude, abs=0.4)
    assert sun.azimuth_deg == pytest.approx(180, abs=1)


def test_midwinter_sunrise_is_in_the_south_east_just_before_seven() -> None:
    sun = sun_at(at(12, 22, 6, 56), LAT, LNG)
    assert sun.altitude_deg == pytest.approx(-0.6, abs=0.8)
    # cos(azimuth) = sin(declination) / cos(latitude) on a flat horizon
    assert sun.azimuth_deg == pytest.approx(119.7, abs=1.5)


def test_it_moves_from_east_to_west_and_sets() -> None:
    day = [sun_at(at(1, 20, h), LAT, LNG) for h in range(8, 17)]
    azimuths = [s.azimuth_deg for s in day]
    assert azimuths == sorted(azimuths)
    assert azimuths[0] < 180 < azimuths[-1]
    assert sun_at(at(1, 20, 0), LAT, LNG).altitude_deg < -60
