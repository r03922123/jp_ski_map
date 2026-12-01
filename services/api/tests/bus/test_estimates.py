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
