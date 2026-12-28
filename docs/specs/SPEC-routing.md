# Spec: routing

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: — . Consumed by: bus-schedules, resort-ranking, web-app.

## Objective
Give walking routes and ETAs, plus a one-to-many time matrix, using a self-hosted Valhalla. Road routing (`bus`) exists only for the shuttle bus: its road path on the map, piloting along it, and the bus-stop locator's timetable check. *(2026-11-25: the `drive` mode was removed; `bus` replaced it with Valhalla's `bus` costing, which gave the same time, distance and shape as `auto` on 3 sampled shuttle trips.)* This is the "like Google Maps" routing layer.

## Infra
- `infra/docker-compose.yml` service `valhalla`: image `ghcr.io/valhalla/valhalla-scripted`, tile URL `https://download.geofabrik.de/asia/japan/chubu-latest.osm.pbf`, port 8002, tiles in `infra/valhalla/custom_files/` (gitignored).
- The API reads `VALHALLA_URL` (default `http://localhost:8002`).

## Interface
- `GET /api/route?mode=bus|walk&from=lat,lng&to=lat,lng` → `Route`; any other mode → 422
- `POST /api/matrix {mode, from:{lat,lng}, to:[{id,lat,lng}]}` → `[{id, durationS, distanceM} | {id, error}]`; at most 25 targets, else 422
```jsonc
// Route
{ "mode": "walk", "durationS": 612, "distanceM": 5400,
  "geometry": { "type": "LineString", "coordinates": [[137.85, 36.70], …] },   // GeoJSON [lng,lat]
  "steps": [{ "instruction": "Turn left onto …", "distanceM": 300, "durationS": 40 }],
  "isEstimate": true }
```
- Python: `routing.route(mode, a, b) -> Route`, `routing.matrix(mode, origin, targets) -> list[MatrixCell]`.
- Valhalla costing: `bus`→`bus`, `walk`→`pedestrian`. The encoded polyline (precision 6) is decoded server-side to GeoJSON.

## Acceptance Criteria
- [ ] Bus road path from JR Hakuba Station to the Happo-One Nakiyama access point: an ETA between 4 and 15 min and a route on real roads.
- [ ] Walk from the Happo Bus Terminal to the Happo-One Nakiyama access point: a pedestrian route with an ETA under 20 min.
- [ ] Matrix from one origin to all access points returns in < 500 ms locally.
- [ ] No route found (point in a forest, or off the graph) → 404 `{error:"no_route"}`. Valhalla down → 503.
- [ ] Coordinate-order conversion has unit tests (`{lat,lng}` ↔ `[lng,lat]`).

## Boundaries
- Ask first: switching to a hosted routing API (ORS/Mapbox/Google), or adding traffic data.
- Never: commit tiles.

## Notes
- ETAs come from typical road speeds, with no live traffic. Winter road conditions are not modeled, so the UI shows "ETA ~". **Decision (2026-10-28): show the raw Valhalla ETA with no winter multiplier.** For walks this ends once the range below is served (owner, 2026-12-27).

## v1.1 — Google-Maps-style routes (approved scope 2026-10-30)
Goal: the route experience reads like Google Maps directions. This section is the backend half; the UI is in [SPEC-web-app.md](SPEC-web-app.md#v11).

**Interface changes (additive, backwards compatible):**
- New `GET /api/routes?mode&from&to&alternates=0..2` → `RouteSet { primary: Route, alternates: Route[] }`. The existing `/api/route` stays as it is.
- `lang=en|ja` (default `en`) on `/api/route`, `/api/routes` and the body of `/api/route/path` picks the language of the turn instructions, the stop arrivals ("Arrive at stop N" / 「経由地Nに到着」, which the web app parses) and the "via" summary.
  Valhalla `alternates: n` (checked locally: JR Hakuba→Iwatake gives a primary of 17.5 min/7.6 km and an alternate of 18.8 min/9.6 km). Alternates that are more than 1.5× the primary's duration are dropped (Google doesn't offer absurd detours either).
- `Step` gains:
  - `maneuver`: a stable enum mapped from the Valhalla maneuver `type`: `depart, arrive, straight, slight-left, left, sharp-left, slight-right, right, sharp-right, uturn, roundabout, merge, ramp-left, ramp-right, keep-left, keep-right, ferry`.
  - `streetNames: string[]` (from Valhalla `street_names`, possibly empty).
  - `shapeRange: [begin, end]` (indices into `geometry.coordinates`, so the UI can highlight one step on the map).
- `POST /api/route/path {mode, points: [{lat,lng}, …]}` → `Route` along ordered via-points (Valhalla `through` locations for the middle points). It is used by the bus ride leg. There are at most 25 points.
- `Route.summary: string`: the 1–2 longest named roads, e.g. "via Route 31 and Hakuba Sanroku Rd". This is the "via …" line Google shows under each option.

**Acceptance:**
- [ ] Alternates: the recorded fixture with 1 alternate → `RouteSet.alternates` has length 1. An alternate > 1.5× the primary is dropped.
- [ ] Maneuver mapping: a unit table covers every Valhalla type 0–39, and unknown types fall back to `straight`.
- [ ] `shapeRange` of consecutive steps tiles the geometry (end of step i == begin of step i+1).
- [ ] `/api/route/path` with 4 points returns one Route whose geometry passes within 50 m of every point.

## Walking time with slope (2026-12-27)

Built for the walks between shuttle stops, which a change of bus needs ([SPEC-bus-schedules](SPEC-bus-schedules.md),
"Journeys with changes"). `/api/bus/journeys` serves it; the other endpoints still use Valhalla's own time.

- **Pace:** `data/walk_pace.json` gives seconds per km for each slope, fast and slow. Between rows it is a straight line,
  beyond ±30% it stays level. Correct a number there and rebuild. The numbers are first choices, not measured in Hakuba.
- **A walk is a range, never one number.** The slow end plans a change of bus.
- **Both directions are stored,** each with its own route: up takes longer than down.
- **Heights** come from Copernicus GLO-30, every 30 m along Valhalla's walking route, with a running mean over five
  samples. The source sees roofs and trees as ground, and the mean takes most of that out.
- **Build:** `python -m hakuba_pipeline.footpaths` writes `data/bus/footpaths.json`: every pair of stops up to 1.5 km
  apart on foot. The file names the stops, pace table, route tiles and elevation files it was made from.
  `make validate-data` fails if a stop or the table changed since, and a test if the tiles did.

## Journeys, door to door (2026-12-27)

`GET /api/bus/journeys?from=&to=&at=&name=&toName=&freeOnly=` answers with every journey no other beats, changes included, and the
walk without a bus. It is the base layer: exact values, no rounding, no words. **How wide a range looks on screen is the
app's choice, made outside it.** The app shows
the ones that change buses (SPEC-web-app v1.41).

- **Every number says what it is.** `kind` is `scheduled` or `walk-estimate`, and `source` says where it is from:

| Number | `kind` | `source` |
|---|---|---|
| A bus's time | `scheduled` | `timetable`, or `road-estimate` where the timetable prints none for that stop |
| A walk between buses | `walk-estimate` | `slope`: `data/bus/footpaths.json` |
| A walk from or to the address | `walk-estimate` | `flat`: its length at the level pace, so a climb takes longer |
| No walk: the stop is the place | `walk-estimate` | `same-place` |
| Leaving home, reaching the door | `walk-estimate` | `earliest` and `latest`, from a bus's time and the walk |

- A walk from or to the address also has `durationS`, the route's own time. **It is the one to show**, so a walk reads the
  same here as on the map. Between buses it is null: only the range is known.
- A ride names its line (`routeId`) and its `directionId`, as in `/api/bus/lines/{route_id}`. A trip's number is not enough:
  V2 goes south two ways, and its northbound trips use the same numbers.
- A trip leaves as late as it can for the same arrival, changes and walking. The search alone takes the first bus out:
  08:10 from Cortina, for an 11:20 that the 10:10 also catches.
- `freeOnly=true` leaves out the paid line, before the search.
- The slow end of each walk plans the trip, so a slow walker catches every bus in it.
- No bus is said the way the other bus queries say it: `NO_DATA` or `SERVICE_ENDED`, with an empty list.
- A direct bus whose arrival time nobody knows isn't in it. `/api/bus/to-place` still lists that one.

**Outside the area the shuttles serve, nothing is routed.** The area is the valley and Omachi. Every routing answer, buses
included, is then a 404 `{"error": "no_route", "code": "OUT_OF_SCOPE"}`. Before, a place such as Nagano Station was moved
14 km to the edge of the map and got a walk and buses from there.
