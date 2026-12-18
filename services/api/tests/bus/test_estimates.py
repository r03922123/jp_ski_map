from hakuba_api.bus.estimates import estimate_offsets
from hakuba_api.bus.models import Trip


def test_accumulates_road_time_only_for_blank_served_positions() -> None:
    trip = Trip(n=1, times=["08:00", None, None, None, "08:20"], skips=[2])
    legs = {(0, 1): 240, (1, 3): 360, (3, 4): 120}
    assert estimate_offsets(trip, lambda a, b: legs[a, b]) == {1: 240, 3: 600}


def test_unreachable_leg_and_conflicting_printed_time_leave_blanks_unknown() -> None:
    trip = Trip(n=1, times=["08:00", None, "08:05", None])

    def seconds(_a: int, b: int) -> int | None:
        return None if b == 3 else 360

    assert estimate_offsets(trip, seconds) == {}


def test_monotonic_blank_estimation_skips_dash_stops() -> None:
    trip = Trip(n=1, times=["09:00", None, None, None, None], skips=[2])
    legs = {(0, 1): 180, (1, 3): 240, (3, 4): 300}
    offsets = estimate_offsets(trip, lambda a, b: legs[a, b])
    assert offsets == {1: 180, 3: 420, 4: 720}
    assert 2 not in offsets


def test_counts_from_the_latest_printed_time_not_the_first() -> None:
    # I2 2026-27 return: road time says 8 min to Happo, the timetable prints 15 min;
    # the stops after Happo start from 14:40, not from 14:33
    trip = Trip(n=1, times=["14:25", "14:40", None, None])
    legs = {(0, 1): 480, (1, 2): 480, (2, 3): 720}
    assert estimate_offsets(trip, lambda a, b: legs[a, b]) == {2: 1380, 3: 2100}


def test_stop_without_coordinates_is_routed_past_not_a_dead_end() -> None:
    # G4 2026-27: the 2nd stop has no coordinates; the bus still serves the rest
    trip = Trip(n=1, times=["08:00", None, None, None])
    legs = {(0, 2): 300, (2, 3): 120}
    offsets = estimate_offsets(trip, lambda a, b: legs[a, b], unlocated={1})
    assert offsets == {2: 300, 3: 420}


def test_no_estimates_when_the_first_printed_stop_has_no_coordinates() -> None:
    # the API and GTFS add offsets to the first printed time; counting from a later stop
    # would put every estimate early
    trip = Trip(n=1, times=["08:00", "08:10", None])
    assert estimate_offsets(trip, lambda a, b: 300, unlocated={0}) == {}
