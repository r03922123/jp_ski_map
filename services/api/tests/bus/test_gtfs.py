# pyright: basic
# pandas has no complete stubs, so strict mode reports every DataFrame call as unknown.
"""Acceptance gates for the exported GTFS feed (SPEC-bus-schedules v1.3).

1. The committed feed matches the reviewed timetables (no drift).
2. Pandera schemas: ids are known, times rise along every trip, dates sit in the season.
3. Golden checks: departures read off the official map (gelandemap, 2026-12-18) are in it.
MobilityData's gtfs-validator runs on the same files in CI (ERROR count must be 0).
"""

import io
from datetime import date

import pandas as pd
import pandera.pandas as pa
import pytest

from hakuba_api.bus.gtfs import build, main, render

SEASON = "2026-27"
FEED = build(SEASON)


def frame(name: str) -> pd.DataFrame:
    return pd.read_csv(io.StringIO(render(FEED.files[name])), dtype=str, keep_default_na=False)


HHMMSS = r"^\d{2}:[0-5]\d:[0-5]\d$"


def test_committed_feed_matches_the_reviewed_timetables() -> None:
    assert main(["--season", SEASON, "--check"]) == 0


def test_stops_are_located_between_omachi_and_otari() -> None:
    schema = pa.DataFrameSchema(
        {
            "stop_id": pa.Column(str, unique=True),
            "stop_name": pa.Column(str, pa.Check.str_length(min_value=1)),
            "stop_lat": pa.Column(float, pa.Check.in_range(36.45, 36.9), coerce=True),
            "stop_lon": pa.Column(float, pa.Check.in_range(137.7, 138.0), coerce=True),
        }
    )
    schema.validate(frame("stops.txt"))


def test_stop_times_point_at_known_trips_and_stops() -> None:
    stops = set(frame("stops.txt")["stop_id"])
    trips = set(frame("trips.txt")["trip_id"])
    schema = pa.DataFrameSchema(
        {
            "trip_id": pa.Column(str, pa.Check.isin(trips)),
            "stop_id": pa.Column(str, pa.Check.isin(stops)),
            "arrival_time": pa.Column(str, pa.Check.str_matches(HHMMSS)),
            "pickup_type": pa.Column(str, pa.Check.isin(["0", "1"])),
            "drop_off_type": pa.Column(str, pa.Check.isin(["0", "1"])),
        }
    )
    schema.validate(frame("stop_times.txt"))


def _seconds(hms: str) -> int:
    h, m, s = map(int, hms.split(":"))
    return h * 3600 + m * 60 + s


def test_times_never_go_backwards_along_a_trip() -> None:
    times = frame("stop_times.txt")
    times["seconds"] = [_seconds(t) for t in times["arrival_time"]]
    backwards = times.groupby("trip_id")["seconds"].diff() < 0
    assert list(times.loc[backwards, "trip_id"]) == []


def test_every_service_runs_inside_the_season() -> None:
    schema = pa.DataFrameSchema(
        {
            "start_date": pa.Column(str, pa.Check.str_matches(r"^20\d{6}$")),
            "end_date": pa.Column(str, pa.Check.str_matches(r"^20\d{6}$")),
        },
        checks=pa.Check(lambda df: df["start_date"] <= df["end_date"]),
    )
    calendar = schema.validate(frame("calendar.txt"))
    first, last = date(2026, 11, 1), date(2027, 5, 31)
    for column in ("start_date", "end_date"):
        for value in calendar[column]:
            assert first <= date(int(value[:4]), int(value[4:6]), int(value[6:])) <= last


def test_a_stop_is_never_both_closed_to_boarding_and_to_getting_off() -> None:
    times = frame("stop_times.txt")
    inner = times.groupby("trip_id").cumcount() > 0
    closed = (times["pickup_type"] == "1") & (times["drop_off_type"] == "1") & inner
    assert not closed.any()


def test_the_source_is_credited() -> None:
    (attribution,) = FEED.files["attributions.txt"]
    assert attribution["organization_name"] == "Hakuba Valley Promotion Board"


def departures(route: str, stop: str) -> list[str]:
    trips = frame("trips.txt")
    times = frame("stop_times.txt").merge(trips, on="trip_id")
    picked = times[(times["route_id"] == route) & (times["stop_id"] == stop)]
    return sorted(set(picked.loc[picked["pickup_type"] == "0", "departure_time"]))


# Read off the official map's bus guide on 2026-12-18 (Hotel Hakuba -> Iwatake, Jan 12).
GOLDEN = [
    ("e2", "stop-hotel-hakuba", ["08:14:00", "09:14:00", "10:14:00"]),
    ("e3", "stop-hotel-hakuba", ["08:18:00", "09:18:00", "10:18:00"]),
    ("t3", "stop-hakuba-tokyu-hotel", ["08:15:00", "09:45:00"]),
]


@pytest.mark.parametrize(("route", "stop", "expected"), GOLDEN)
def test_departures_match_the_official_map(route: str, stop: str, expected: list[str]) -> None:
    assert departures(route, stop) == expected


def test_report_counts_what_could_not_be_exported() -> None:
    report = FEED.report
    assert report.trips_exported + len(report.trips_dropped) == report.trips_in_source
