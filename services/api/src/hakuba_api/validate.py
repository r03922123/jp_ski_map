"""Validate every data file: `python -m hakuba_api.validate` (exit 1 on errors)."""

import sys
from collections import Counter, defaultdict
from collections.abc import Callable

from pydantic import ValidationError

from hakuba_api.bus.models import (
    BusStop,
    Direction,
    SourcesManifest,
    Timetable,
    in_bus_area,
    load_stops,
    load_timetables,
)
from hakuba_api.bus.service_map import build, coverage_gaps, errors_in, load_exceptions, service_of
from hakuba_api.catalog import Resort, load_resorts
from hakuba_api.common import Coord, data_dir, in_hakuba
from hakuba_api.japan.catalog import (
    JAPAN_BBOX,
    JapanResort,
    load_japan_lines,
    load_japan_resorts,
)
from hakuba_api.places.lodging import (
    AliasesFile,
    Place,
    ReadingsFile,
    load_aliases_file,
    load_lodging,
    load_osm_lodging,
    load_overture_lodging,
    load_readings_file,
)
from hakuba_api.places.refresh_overture import _same_place  # pyright: ignore[reportPrivateUsage]
from hakuba_api.routing import walk_cost
from hakuba_api.skiruns.models import LineString, SkiLines
from hakuba_api.skiruns.router import load_ski_lines


def validate_resorts(resorts: list[Resort]) -> list[str]:
    """Cross-record rules Pydantic can't express. Returns human-readable errors."""
    errors: list[str] = []

    for resort_id, n in Counter(r.id for r in resorts).items():
        if n > 1:
            errors.append(f"duplicate resort id: {resort_id}")
    for point_id, n in Counter(a.id for r in resorts for a in r.access_points).items():
        if n > 1:
            errors.append(f"duplicate access point id: {point_id}")
    if errors:
        return errors

    for r in resorts:
        for lang in ("en", "ja"):
            if not getattr(r.name, lang).strip():
                errors.append(f"{r.id}: name.{lang} is empty")
        if not r.access_points:
            errors.append(f"{r.id}: no access points")
        for a in r.access_points:
            if not in_hakuba(a.coord):
                errors.append(f"{r.id}/{a.id}: coord outside Hakuba bbox")
        pct = r.stats.terrain_pct
        if pct is not None:
            total = pct.beginner + pct.intermediate + pct.advanced
            if total != 100:
                errors.append(f"{r.id}: terrainPct sums to {total}, expected 100")
    return errors


# Checks for the lodging snapshots (OSM + Overture), run by `hakuba_api.validate`.


def validate_lodging(osm: list[Place], overture: list[Place]) -> list[str]:
    errors: list[str] = []
    ids = Counter(p.id for p in [*osm, *overture])
    errors += [f"lodging: duplicate id {pid}" for pid, n in ids.items() if n > 1]
    for p in [*osm, *overture]:
        if not p.name.strip():
            errors.append(f"lodging: {p.id} has no name")
        if not in_hakuba(p.coord):
            errors.append(f"lodging: {p.id} is outside the Hakuba bbox")
    for p in overture:
        if twin := next((o for o in osm if _same_place(p, o)), None):
            errors.append(f"lodging: {p.id} duplicates {twin.id} ({p.name})")
    return errors


def validate_extras(
    lodging: list[Place], readings: ReadingsFile, aliases: AliasesFile
) -> list[str]:
    """Readings and aliases must name a lodging we hold; an alias needs the https page it
    came from, and one name is listed once per lodging (SPEC-place-search v1.5)."""
    errors: list[str] = []
    ids = {p.id for p in lodging}
    for r in readings.readings:
        if r.id not in ids:
            errors.append(f"lodging readings: unknown id {r.id}")
        if not r.romaji or not all(f.strip() for f in r.romaji):
            errors.append(f"lodging readings: {r.id} has an empty romaji form")
    seen: set[tuple[str, str]] = set()
    for a in aliases.aliases:
        if a.id not in ids:
            errors.append(f"lodging aliases: unknown id {a.id}")
        if not a.alias.strip():
            errors.append(f"lodging aliases: {a.id} has an empty alias")
        if not a.source.startswith("https://"):
            errors.append(f"lodging aliases: {a.id} '{a.alias}' needs an https source")
        key = (a.id, a.alias.casefold())
        if key in seen:
            errors.append(f"lodging aliases: {a.id} lists '{a.alias}' twice")
        seen.add(key)
    return errors


def in_japan(c: Coord) -> bool:
    b = JAPAN_BBOX
    return b["south"] <= c.lat <= b["north"] and b["west"] <= c.lng <= b["east"]


def validate_ski_lines(
    lines: SkiLines, resort_ids: list[str], inside: Callable[[Coord], bool] = in_hakuba
) -> list[str]:
    """Rules Pydantic can't express (it already checks the difficulty and lift-type enums)."""
    errors = _line_errors(lines, resort_ids, inside)
    with_lift = {f.properties.resort_id for f in lines.features if f.properties.kind == "lift"}
    errors += [f"ski_lines.json: {r} has no lift" for r in resort_ids if r not in with_lift]
    return errors


def validate_japan(resorts: list[JapanResort], lines: dict[str, SkiLines]) -> list[str]:
    """The nationwide catalogue and its lines by prefecture (SPEC-japan-resorts). A resort may
    have no lift: many small hills aren't mapped yet."""
    errors: list[str] = []
    for what, values in (
        ("id", [r.id for r in resorts]),
        ("OpenSkiMap id", [r.openskimap_id for r in resorts]),
        ("spot", [s.id for r in resorts for s in r.spots]),
    ):
        errors += [f"japan: duplicate {what} {v}" for v, n in Counter(values).items() if n > 1]
    if shared := {r.id for r in resorts} & {r.id for r in load_resorts()}:
        errors.append(f"japan: ids of Hakuba resorts: {sorted(shared)}")
    mapped = Counter(
        (f.properties.resort_id, f.properties.kind) for ls in lines.values() for f in ls.features
    )
    for r in resorts:
        if not r.name.en.strip() or not r.name.ja.strip():
            errors.append(f"japan: {r.id} lacks a name")
        if not in_japan(r.coord):
            errors.append(f"japan: {r.id} is outside Japan")
        low, high = r.base_elevation_m, r.top_elevation_m
        if low is not None and high is not None and low > high:
            errors.append(f"japan: {r.id} has its base above its top")
        if (r.runs, sum(r.lifts.values())) != (mapped[r.id, "run"], mapped[r.id, "lift"]):
            errors.append(f"japan: {r.id} counts other runs or lifts than its lines hold")
        if not r.spots and not r.runs and not r.lifts:
            errors.append(f"japan: {r.id} is only a pin: no spot, run or lift")
    for code, ls in lines.items():
        here = [r.id for r in resorts if r.prefecture.code == code]
        errors += [f"{code}: {e}" for e in _line_errors(ls, here, in_japan)]
    return errors


def _line_errors(
    lines: SkiLines, resort_ids: list[str], inside: Callable[[Coord], bool]
) -> list[str]:
    errors: list[str] = []
    for line_id, n in Counter(f.properties.id for f in lines.features).items():
        if n > 1:
            errors.append(f"ski_lines.json: duplicate id {line_id}")
    for f in lines.features:
        p = f.properties
        g = f.geometry
        if isinstance(g, LineString):
            rings = [g.coordinates]
            if len(g.coordinates) < 2:
                errors.append(f"ski_lines.json: {p.id} has fewer than 2 points")
        else:
            rings = g.coordinates
            if not rings or any(len(r) < 4 or r[0] != r[-1] for r in rings):
                errors.append(
                    f"ski_lines.json: {p.id} has a ring that is not closed with >= 4 points"
                )
        if not all(inside(Coord(lat=lat, lng=lng)) for ring in rings for lng, lat in ring):
            errors.append(f"ski_lines.json: {p.id} leaves its region")
        if p.resort_id not in resort_ids:
            errors.append(f"ski_lines.json: {p.id} has unknown resortId {p.resort_id}")
        low, high = p.min_elevation_m, p.max_elevation_m
        if low is not None and high is not None and low > high:
            errors.append(f"ski_lines.json: {p.id} has minElevationM above maxElevationM")
        if p.kind == "run" and p.duration_s is not None:
            errors.append(f"ski_lines.json: {p.id} is a run with a ride time")
        if p.duration_s is not None and p.duration_s <= 0:
            errors.append(f"ski_lines.json: {p.id} has a ride time of 0 s or less")
        if p.profile is not None and len(p.profile.heights_m) < 2:
            errors.append(f"ski_lines.json: {p.id} has a profile with fewer than 2 heights")
        if p.profile is not None and p.profile.resolution_m <= 0:
            errors.append(f"ski_lines.json: {p.id} has a profile spacing of 0 m or less")
        if p.profile is not None and (p.kind == "lift" or f.geometry.type == "Polygon"):
            errors.append(f"ski_lines.json: {p.id} has a profile but is not a run line")
    return errors


# Timetable checks that catch transcription mistakes (see SPEC-bus-schedules.md).


def _validate_stops(stops: list[BusStop], resort_ids: set[str]) -> list[str]:
    errors: list[str] = []
    owner: dict[str, str] = {}
    for s in stops:
        for alias in s.aliases:
            if alias in owner:
                errors.append(f"alias '{alias}' belongs to {owner[alias]} and {s.id}")
            owner[alias] = s.id
        if s.serves_resort_id and s.serves_resort_id not in resort_ids:
            errors.append(f"{s.id}: unknown resort {s.serves_resort_id}")
        if s.coord and not in_bus_area(s.coord):
            errors.append(f"{s.id}: coord outside the bus area")
    return errors


def _validate_boarding_rules(where: str, d: Direction) -> list[str]:
    in_range = range(len(d.stops))
    named = [("boardOnly", i) for i in d.board_only] + [("alightOnly", i) for i in d.alight_only]
    named += [("restricted", i) for r in d.restricted for i in (r.stop, r.only_with)]
    errors = [f"{where}: {name} index {i} is not a stop" for name, i in named if i not in in_range]
    errors += [
        f"{where}: stop {i} is both boardOnly and alightOnly"
        for i in sorted(set(d.board_only) & set(d.alight_only))
    ]
    for trip in d.trips:
        for i in trip.skips:
            if i not in range(len(trip.times)):
                errors.append(f"{where} trip {trip.n}: skips index {i} is not a stop")
            elif trip.times[i] is not None:
                errors.append(f"{where} trip {trip.n}: skips stop {i}, which has a printed time")
    return errors


def _validate_timetable(t: Timetable, aliases: set[str], source_files: set[str]) -> list[str]:
    errors: list[str] = []
    if t.valid_from > t.valid_to:
        errors.append(f"{t.route_id}: validFrom after validTo")
    if t.source.file not in source_files:
        errors.append(f"{t.route_id}: source {t.source.file} not in sources.json")
    for d in t.directions:
        where = f"{t.route_id}/{d.id}"
        errors += [f"{where}: unknown stop '{s}'" for s in d.stops if s not in aliases]
        errors += _validate_boarding_rules(where, d)
        for trip in d.trips:
            if len(trip.times) != len(d.stops):
                errors.append(
                    f"{where} trip {trip.n}: {len(trip.times)} times for {len(d.stops)} stops"
                )
                continue
            if all(x is None for x in trip.times):
                errors.append(f"{where} trip {trip.n}: no times")
            last = None
            for stop, time in zip(d.stops, trip.times, strict=True):
                if time is None:
                    continue
                # equal is fine: neighbouring stops are often printed with the same minute
                if last is not None and time < last:
                    errors.append(
                        f"{where} trip {trip.n}: {time} at '{stop}' is earlier than {last}"
                    )
                last = time
    return errors


def _validate_periods(tables: list[Timetable]) -> list[str]:
    by_route: dict[str, list[Timetable]] = defaultdict(list)
    for t in tables:
        by_route[t.route_id].append(t)
    errors: list[str] = []
    for route, items in by_route.items():
        items.sort(key=lambda t: t.valid_from)
        for a, b in zip(items, items[1:], strict=False):
            if b.valid_from <= a.valid_to:
                errors.append(
                    f"{route}: periods overlap ({a.valid_from}..{a.valid_to}, "
                    f"{b.valid_from}..{b.valid_to})"
                )
    return errors


def validate_bus(
    stops: list[BusStop],
    timetables: list[Timetable],
    source_files: set[str],
    resort_ids: set[str],
) -> list[str]:
    aliases = {a for s in stops for a in s.aliases}
    errors = _validate_stops(stops, resort_ids)
    for t in timetables:
        errors += _validate_timetable(t, aliases, source_files)
    return errors + _validate_periods(timetables)


def validate_seasons(manifest_season: str, transcribed: list[str]) -> list[str]:
    """The sources manifest must name the latest transcribed season (or a newer one)."""
    latest = max(transcribed, default=None)
    if latest is not None and manifest_season < latest:
        return [
            f"bus/sources.json season {manifest_season} is older than transcribed season "
            f"{latest}; run check_sources --accept"
        ]
    return []


def validate_services(timetables: list[Timetable]) -> list[str]:
    """The service map of the reviewed timetables; a gap in a route's days is only printed."""
    services = [service_of(t) for t in timetables if t.reviewed]
    exceptions = load_exceptions()
    built = build(services, exceptions)
    for gap in coverage_gaps(built, services):
        print(f"WARNING service map: {gap}", file=sys.stderr)
    return [f"service map: {e}" for e in errors_in(built, services, exceptions)]


def validate_repository() -> list[str]:
    manifest_path = data_dir() / "bus" / "sources.json"
    manifest = SourcesManifest.model_validate_json(manifest_path.read_text())
    timetables = load_timetables()
    return (
        validate_bus(
            load_stops(),
            timetables,
            {a.file for a in manifest.assets},
            {r.id for r in load_resorts()},
        )
        + validate_seasons(
            max([manifest.season, *(asset.season for asset in manifest.assets if asset.season)]),
            [t.season for t in timetables],
        )
        + validate_services(timetables)
        + walk_cost.errors_in(walk_cost.load_footpaths(), load_stops(), walk_cost.pace_digest())
    )


def collect_errors() -> list[str]:
    try:
        resorts = load_resorts()
    except ValidationError as e:
        return [f"resorts.json: {e}"]
    try:
        bus_errors = validate_repository()
    except ValidationError as e:
        bus_errors = [f"bus data: {e}"]
    try:
        lodging_errors = validate_lodging(load_osm_lodging(), load_overture_lodging())
    except ValidationError as e:
        lodging_errors = [f"lodging snapshots: {e}"]
    try:
        lodging_errors += validate_extras(load_lodging(), load_readings_file(), load_aliases_file())
    except ValidationError as e:
        lodging_errors.append(f"lodging readings/aliases: {e}")
    try:
        ski_errors = validate_ski_lines(load_ski_lines(), [r.id for r in resorts])
    except (ValidationError, FileNotFoundError) as e:
        ski_errors = [f"ski_lines.json: {e}"]
    try:
        japan = load_japan_resorts()
        codes = sorted(p.stem for p in (data_dir() / "japan_ski_lines").glob("*.json"))
        japan_errors = validate_japan(japan, {c: load_japan_lines(c) for c in codes})
    except (ValidationError, FileNotFoundError) as e:
        japan_errors = [f"japan_resorts.json: {e}"]
    errors = validate_resorts(resorts) + bus_errors + lodging_errors
    return errors + ski_errors + japan_errors


def main() -> int:
    errors = collect_errors()
    for error in errors:
        print(f"ERROR {error}", file=sys.stderr)
    print("data OK" if not errors else f"{len(errors)} error(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
