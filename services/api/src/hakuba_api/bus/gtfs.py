"""Export one season's reviewed timetables as a GTFS static feed (SPEC-bus-schedules v1.3).

GTFS is the format Google Maps and every trip planner read, and MobilityData's
gtfs-validator is the industry check for it. The feed is derived: the reviewed JSON under
data/bus/timetables/ stays the source of truth, and `--check` fails when the committed feed
no longer matches it.

    uv run python -m hakuba_api.bus.gtfs            # write data/bus/gtfs/<season>/
    uv run python -m hakuba_api.bus.gtfs --check    # CI: committed feed is up to date

Mapping:
- one GTFS route per timetable route_id (E2, V2 …), one service (calendar row) per file
- a printed time is a timepoint; a time filled from the offline estimates is timepoint=0
- ● board-only stops get drop_off_type=1, ▲ alight-only stops get pickup_type=1
- stops a trip skips, and blanks that the timetable says are not served, are left out
- a trip whose first or last served stop has no time at all is trimmed to its timed ends;
  if fewer than two stops remain it is left out and counted in the report
- route_color is our colour per line letter (bus/shapes.py); shapes.txt is each direction's
  Valhalla road path from data/bus/shapes/<season>.geojson, when that file exists
"""

import argparse
import csv
import io
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

from hakuba_api.bus import shapes as bus_shapes
from hakuba_api.bus.estimates import EstimateArtifact, digest
from hakuba_api.bus.models import BusStop, Direction, Timetable, Trip
from hakuba_api.data.paths import data_dir

AGENCY_ID = "hakuba-valley"
SOURCE_CREDIT = "Hakuba Valley Promotion Board"
SOURCE_URL = "https://www.hakubavalley.com/en/access_en/shuttlebus_en/"
FEED_PUBLISHER_URL = "https://github.com/r03922123/jp_ski_map"

Rows = list[dict[str, str]]


@dataclass
class Report:
    season: str
    timetables: int = 0
    trips_in_source: int = 0
    trips_exported: int = 0
    trips_trimmed: int = 0
    trips_dropped: list[str] = field(default_factory=list[str])
    stop_times_published: int = 0
    stop_times_estimated: int = 0
    stop_times_untimed: int = 0
    stops_unlocated: list[str] = field(default_factory=list[str])

    def as_dict(self) -> dict[str, object]:
        exported = self.trips_exported / self.trips_in_source if self.trips_in_source else 0.0
        return {
            "season": self.season,
            "timetables": self.timetables,
            "tripsInSource": self.trips_in_source,
            "tripsExported": self.trips_exported,
            "tripCoverage": round(exported, 3),
            "tripsTrimmed": self.trips_trimmed,
            "tripsDropped": sorted(self.trips_dropped),
            "stopTimes": {
                "published": self.stop_times_published,
                "estimated": self.stop_times_estimated,
                "untimed": self.stop_times_untimed,
            },
            "stopsUnlocated": sorted(self.stops_unlocated),
        }


@dataclass
class Feed:
    files: dict[str, Rows]
    report: Report


def _offsets(table: Timetable, path: Path) -> dict[str, dict[int, dict[int, int]]]:
    """The committed travel-time estimates, when they were made from this exact file."""
    artifact = data_dir() / "bus" / "estimates" / table.season / path.name
    if not (table.blank_times_are_served and artifact.is_file()):
        return {}
    estimates = EstimateArtifact.model_validate_json(artifact.read_bytes())
    stops_ok = estimates.stops_sha256 == digest(data_dir() / "bus_stops.json")
    if estimates.timetable_sha256 != digest(path) or not stops_ok:
        return {}
    return estimates.offsets


def _seconds(hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return (h * 60 + m) * 60


def _hms(seconds: int) -> str:
    return f"{seconds // 3600:02d}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}"


def _served(table: Timetable, trip: Trip, position: int) -> bool:
    if position in trip.skips:
        return False
    if trip.times[position] is not None or table.blank_times_are_served:
        return True
    # one printed time: the blanks are "not published", not "doesn't stop" (spec v1.2)
    return sum(t is not None for t in trip.times) == 1


def _stop_times(
    table: Timetable,
    d: Direction,
    trip: Trip,
    offsets: dict[int, int],
    ids: list[str],
    located: set[str],
) -> list[tuple[int, str, int | None, bool]]:
    """(position, stop_id, seconds or None, is_published) for each stop the trip serves."""
    anchor = next((t for t in trip.times if t is not None), None)
    rows: list[tuple[int, str, int | None, bool]] = []
    for k, stop_id in enumerate(ids):
        if not _served(table, trip, k) or stop_id not in located:
            continue
        printed = trip.times[k]
        if printed is not None:
            rows.append((k, stop_id, _seconds(printed), True))
        elif anchor is not None and k in offsets and not d.variable_stop_order:
            rows.append((k, stop_id, _seconds(anchor) + offsets[k], False))
        else:
            rows.append((k, stop_id, None, False))
    timed = [i for i, r in enumerate(rows) if r[2] is not None]
    if not timed:
        return []
    return rows[timed[0] : timed[-1] + 1]


def build(season: str) -> Feed:
    stops: dict[str, BusStop] = {
        s.id: s for s in (BusStop.model_validate(x) for x in json.loads(_read("bus_stops.json")))
    }
    alias = {a: s.id for s in stops.values() for a in s.aliases}
    located = {s.id for s in stops.values() if s.coord is not None}
    report = Report(season=season)

    folder = data_dir() / "bus" / "timetables" / season
    tables = [
        (p, Timetable.model_validate_json(p.read_bytes())) for p in sorted(folder.glob("*.json"))
    ]
    tables = [(p, t) for p, t in tables if t.reviewed and not t.discontinued]
    report.timetables = len(tables)

    collection = bus_shapes.load(season)
    geometry = {
        f["properties"]["shapeId"]: f["geometry"]["coordinates"]
        for f in (collection or {}).get("features", [])
    }
    shape_rows: Rows = []
    used_shapes: set[str] = set()
    routes: dict[str, dict[str, str]] = {}
    calendar: Rows = []
    trips: Rows = []
    stop_times: Rows = []
    used: set[str] = set()
    for path, t in tables:
        service_id = path.stem
        calendar.append(
            {
                "service_id": service_id,
                **{
                    day: "1"
                    for day in (
                        "monday",
                        "tuesday",
                        "wednesday",
                        "thursday",
                        "friday",
                        "saturday",
                        "sunday",
                    )
                },
                "start_date": t.valid_from.strftime("%Y%m%d"),
                "end_date": t.valid_to.strftime("%Y%m%d"),
            }
        )
        routes.setdefault(
            t.route_id,
            {
                "route_id": t.route_id,
                "agency_id": AGENCY_ID,
                "route_short_name": t.route_id.upper(),
                "route_long_name": t.name.en,
                "route_type": "3",
                "route_color": bus_shapes.line_color(t.line_id),
                "route_text_color": bus_shapes.TEXT_COLOR,
            },
        )
        offsets = _offsets(t, path)
        for direction_index, d in enumerate(t.directions):
            ids = [alias[s] for s in d.stops]
            report.stops_unlocated += [
                i for i in ids if i not in located and i not in report.stops_unlocated
            ]
            for trip in d.trips:
                report.trips_in_source += 1
                trip_id = f"{service_id}-{d.id}-{trip.n}"
                rows = _stop_times(t, d, trip, offsets.get(d.id, {}).get(trip.n, {}), ids, located)
                served = [k for k in range(len(ids)) if _served(t, trip, k) and ids[k] in located]
                if len(rows) < 2:
                    report.trips_dropped.append(trip_id)
                    continue
                if len(rows) < len(served):
                    report.trips_trimmed += 1
                report.trips_exported += 1
                sid = bus_shapes.shape_id(service_id, d.id)
                if sid in geometry and sid not in used_shapes:
                    used_shapes.add(sid)
                    shape_rows += [
                        {
                            "shape_id": sid,
                            "shape_pt_lat": f"{lat:.5f}",
                            "shape_pt_lon": f"{lng:.5f}",
                            "shape_pt_sequence": str(n),
                        }
                        for n, (lng, lat) in enumerate(geometry[sid])
                    ]
                trips.append(
                    {
                        "route_id": t.route_id,
                        "service_id": service_id,
                        "trip_id": trip_id,
                        "trip_headsign": stops[rows[-1][1]].name.en,
                        "trip_short_name": f"{t.route_id.upper()} #{trip.n}",
                        "direction_id": str(direction_index % 2),
                        "shape_id": sid if sid in geometry else "",
                    }
                )
                for seq, (k, stop_id, secs, published) in enumerate(rows, start=1):
                    used.add(stop_id)
                    if published:
                        report.stop_times_published += 1
                    elif secs is not None:
                        report.stop_times_estimated += 1
                    else:
                        report.stop_times_untimed += 1
                    hms = _hms(secs) if secs is not None else ""
                    first, last = seq == 1, seq == len(rows)
                    stop_times.append(
                        {
                            "trip_id": trip_id,
                            "arrival_time": hms,
                            "departure_time": hms,
                            "stop_id": stop_id,
                            "stop_sequence": str(seq),
                            # nobody boards at the last stop or gets off at the first
                            "pickup_type": "1" if k in d.alight_only or last else "0",
                            "drop_off_type": "1" if k in d.board_only or first else "0",
                            "timepoint": "1" if published else "0",
                        }
                    )

    stop_rows = [
        {
            "stop_id": s.id,
            "stop_name": s.name.en,
            "stop_lat": f"{s.coord.lat:.6f}",
            "stop_lon": f"{s.coord.lng:.6f}",
            "tts_stop_name": s.name.ja or "",
        }
        for s in sorted(stops.values(), key=lambda s: s.id)
        if s.id in used and s.coord is not None
    ]
    start = min(t.valid_from for _, t in tables)
    end = max(t.valid_to for _, t in tables)
    files: dict[str, Rows] = {
        "agency.txt": [
            {
                "agency_id": AGENCY_ID,
                "agency_name": "Hakuba Valley Shuttle Bus",
                "agency_url": SOURCE_URL,
                "agency_timezone": "Asia/Tokyo",
                "agency_lang": "en",
            }
        ],
        "stops.txt": stop_rows,
        "routes.txt": [routes[k] for k in sorted(routes)],
        "trips.txt": trips,
        "stop_times.txt": stop_times,
        "calendar.txt": calendar,
        "shapes.txt": shape_rows,
        "feed_info.txt": [
            {
                "feed_publisher_name": "jp_ski_map (unofficial)",
                "feed_publisher_url": FEED_PUBLISHER_URL,
                "feed_lang": "en",
                "feed_start_date": start.strftime("%Y%m%d"),
                "feed_end_date": end.strftime("%Y%m%d"),
                "feed_version": season,
                "feed_contact_url": f"{FEED_PUBLISHER_URL}/issues",
            }
        ],
        "attributions.txt": [
            {
                "attribution_id": "source",
                "organization_name": SOURCE_CREDIT,
                "is_producer": "0",
                "is_operator": "1",
                "is_authority": "1",
                "attribution_url": SOURCE_URL,
            }
        ],
    }
    return Feed(files=files, report=report)


def _read(name: str) -> bytes:
    return (data_dir() / name).read_bytes()


def render(rows: Rows) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue()


def _season_now() -> str:
    folder = data_dir() / "bus" / "timetables"
    return max(p.name for p in folder.iterdir() if p.is_dir())


def outputs(feed: Feed) -> dict[Path, str]:
    out = data_dir() / "bus" / "gtfs" / feed.report.season
    files = {out / name: render(rows) for name, rows in feed.files.items() if rows}
    files[out.parent / f"{feed.report.season}.report.json"] = (
        json.dumps(feed.report.as_dict(), indent=2, ensure_ascii=False) + "\n"
    )
    return files


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--season", default=None, help="e.g. 2026-27 (default: newest)")
    parser.add_argument("--check", action="store_true", help="fail if the committed feed is stale")
    args = parser.parse_args(argv)
    feed = build(args.season or _season_now())
    stale: list[str] = []
    for path, text in outputs(feed).items():
        if args.check:
            if not path.is_file() or path.read_text() != text:
                stale.append(str(path.relative_to(data_dir())))
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    if stale:
        print("GTFS feed is stale; run python -m hakuba_api.bus.gtfs:", *stale, sep="\n  ")
        return 1
    print(json.dumps(feed.report.as_dict(), indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
