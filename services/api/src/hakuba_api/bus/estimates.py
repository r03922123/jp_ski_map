"""Offline travel-time offsets for blanks in a reviewed, fixed-order trip."""

import hashlib
from collections.abc import Callable, Collection
from itertools import pairwise
from pathlib import Path

from hakuba_api.bus.models import Trip
from hakuba_api.common.models import ApiModel


def _seconds(time: str) -> int:
    hours, minutes = map(int, time.split(":"))
    return hours * 3600 + minutes * 60


def estimate_offsets(
    trip: Trip,
    leg_seconds: Callable[[int, int], int | None],
    unlocated: Collection[int] = (),
) -> dict[int, int]:
    """Seconds from the first served stop's printed departure, keyed by stop position.

    Stops in `unlocated` have no coordinates: the road time is measured past them, and
    they get no estimate (the GTFS export leaves them out anyway).
    """
    served = [i for i in range(len(trip.times)) if i not in trip.skips and i not in unlocated]
    first = trip.times[served[0]] if served else None
    # callers add offsets to the trip's first printed time, so count from that stop or not at all
    if first is None or first != next((t for t in trip.times if t is not None), None):
        return {}

    start = _seconds(first)
    elapsed = 0
    previous_printed = start
    offsets: dict[int, int] = {}
    pending: dict[int, int] = {}
    final_blank = max((i for i in served if trip.times[i] is None), default=served[0])
    for a, b in pairwise(served):
        if a >= final_blank and not pending:
            break
        duration = leg_seconds(a, b)
        if duration is None or duration < 0:
            later = next((time for time in trip.times[b:] if time is not None), None)
            if later is not None:
                pending = {i: s for i, s in pending.items() if start + s <= _seconds(later)}
            break
        elapsed += duration
        printed = trip.times[b]
        if printed is None:
            if previous_printed <= start + elapsed < 24 * 3600:
                pending[b] = elapsed
            continue
        previous_printed = _seconds(printed)
        offsets.update((i, s) for i, s in pending.items() if start + s <= previous_printed)
        pending.clear()
        # the bus is at b at its printed time: later stops count from there
        elapsed = previous_printed - start
    return offsets | pending


class EstimateArtifact(ApiModel):
    timetable_sha256: str
    stops_sha256: str
    tiles_sha256: str
    offsets: dict[str, dict[int, dict[int, int]]]


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def build_estimate_artifact(
    timetable_path: Path,
    stops_path: Path,
    tiles_path: Path,
    fixed_directions: set[str],
) -> EstimateArtifact:
    """Compute Valhalla bus-road offsets for blank served cells of fixed-order directions."""
    from functools import cache

    from pydantic import TypeAdapter

    from hakuba_api.bus.models import BusStop, Timetable
    from hakuba_api.routing.client import NoRouteError, ValhallaClient

    timetable = Timetable.model_validate_json(timetable_path.read_bytes())
    directions = {d.id for d in timetable.directions if not d.variable_stop_order}
    if not (
        timetable.reviewed and timetable.blank_times_are_served and fixed_directions <= directions
    ):
        raise ValueError("use a reviewed timetable and directions verified to have a fixed order")

    raw_stops = TypeAdapter(list[BusStop]).validate_json(stops_path.read_bytes())
    stops = {alias: s for s in raw_stops for alias in s.aliases}
    routing = ValhallaClient("", tiles=str(tiles_path.resolve()))

    @cache
    def duration(origin: str, destination: str) -> int | None:
        a, b = stops[origin].coord, stops[destination].coord
        if a is None or b is None:
            return None
        if a == b:
            return 0
        try:
            return routing.route("bus", a, b).duration_s
        except NoRouteError:
            return None

    def trip_offsets(names: list[str], trip: Trip) -> dict[int, int]:
        unlocated = {i for i, name in enumerate(names) if stops[name].coord is None}
        return estimate_offsets(trip, lambda a, b: duration(names[a], names[b]), unlocated)

    return EstimateArtifact(
        timetable_sha256=digest(timetable_path),
        stops_sha256=digest(stops_path),
        tiles_sha256=digest(tiles_path),
        offsets={
            d.id: {trip.n: trip_offsets(d.stops, trip) for trip in d.trips}
            for d in timetable.directions
            if d.id in fixed_directions
        },
    )


def main() -> None:
    """Generate candidates for review from a local Valhalla tile archive."""
    import argparse

    from hakuba_api.data.paths import data_dir

    parser = argparse.ArgumentParser(description=main.__doc__)
    parser.add_argument("timetable", type=Path)
    parser.add_argument("tiles", type=Path)
    parser.add_argument("--fixed-order-direction", action="append", required=True)
    args = parser.parse_args()

    try:
        artifact = build_estimate_artifact(
            args.timetable,
            data_dir() / "bus_stops.json",
            args.tiles,
            set(args.fixed_order_direction),
        )
    except ValueError as e:
        parser.error(str(e))
    print(artifact.model_dump_json(by_alias=True, indent=2))


if __name__ == "__main__":
    main()
