# Spec: bus-schedules

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: resort-catalog, routing. Consumed by: web-app (🚌 Bus tab).

## Objective
Answer the question "From my hotel, which shuttle bus do I take, when does it leave, and when do I reach each resort?" The data comes from the official Hakuba Valley shuttle page. It is turned into validated, versioned JSON with **no paid API**.

## Source facts (observed 2026-10-28)
- Page: https://www.hakubavalley.com/en/access_en/shuttlebus_en/
- The HTML lists, for each resort, the lines that serve it (e.g. Happo-One → V, H, E), plus the fare (Adult ¥800, Child ¥400, free with a HV pass) and the operating periods.
- Timetables are **JPG images per line** (`E, F, G1-6, G7-10, H, I, L, N, O, R, T, V1, V2, VN`) plus a full-season PDF (Illustrator). Each image is a two-language grid: stops are rows, trips are columns, `—` means the trip doesn't stop there, and there are separate "heading south / north" blocks.
- One line has **several periods per season** (e.g. V1 = 13–23 Dec, V2 = 16–29 Mar).

**Finding (2026-10-30):** the page shows only the *latest* image per line. For Line V2 (Cortina ↔ Goryu) that is the Mar 16–29 revision; the main-season V2 timetable (Dec 13–Mar 15, 28 trips a day, four operating periods marked ●/★ and a 22-1/22-2 variant) exists only in the season poster PDF `2025-2026-Shuttle-Bus-Timetable.pdf`. It was transcribed from the PDF into `line-v-v2-p{1,2,3}.json` (the ★ columns were cross-checked against the reviewed Mar 16–29 file). **Rule:** when a line's image carries a period that doesn't start at the season start, check the PDF for the earlier periods.

## Ingestion pipeline
1. **Detect** (`python -m hakuba_api.bus.check_sources`): fetch the page, collect the timetable/PDF asset URLs, download them to `data/bus/raw/<season>/`, and compute sha256. Compare with `data/bus/sources.json`. Print the NEW / CHANGED / REMOVED assets and exit with code 1 if anything changed. Also refresh the line↔resort mapping from the HTML.
2. **Transcribe** (manual step, in a Claude Code session, no API calls from code): for each new or changed image, write `data/bus/timetables/<season>/<line>-<period>.json` following the schema below. Use the stop names exactly as printed (EN).
3. **Validate** (`python -m hakuba_api.validate`):
   - every stop name resolves via `catalog.stop_by_alias`
   - within each trip, times never decrease down the stop order (equal minutes are allowed: E2 prints 8:00 at two consecutive stops)
   - trip columns in a direction block keep the same stop order
   - `validFrom ≤ validTo`; periods of the same line don't overlap
   - each timetable's `source.file` names an asset in `sources.json`, which holds that asset's sha256
4. **Review**: a human compares the image with `git diff` and commits. Unvalidated or unreviewed files are never served (`reviewed: true` is required).

## Transcription findings (2026-10-29)
- Lines F and G publish **only the first stop's departure** ("wait at each bus stop based on the scheduled departure time"; "the order of stops may vary"). Their other stops are `null`.
- Sub-routes (E1–E4, G1–G10, …) are separate `routeId`s under one `lineId`; the overlap check is per `routeId`.
- 118 printed stop names map to 98 physical stops (`data/bus_stops.json`). 32 have checked coordinates (resort access points, OSM bus stops, the lodging snapshot, or Photon matched by Japanese name); 66 are `coord: null` / `coordSource: "unresolved"` rather than guessed.

## Stop location preprocessing (decided 2026-10-29)
`python -m hakuba_api.bus.locate_stops [--write]`. Evidence is researched by hand (web search by Japanese stop name) and committed in `data/bus/stop_evidence.json`: a street address plus source URL, or an OSM point. The script:
1. geocodes addresses with GSI (国土地理院) and accepts only lot-number (番地) matches;
2. rejects GSI points returned for several different lots (GSI uses one representative point for many rural lots);
3. requires each GSI point to be within 1 km of a trusted stop (resort access point, OSM bus stop, lodging snapshot) on one of its routes;
4. checks every timed leg: Valhalla's bus-road time (`bus` costing) must be ≤ scheduled gap × 1.5 + 3 min. Untimed pickup neighbours must be ≤ 8 km apart, except on the final leg to the resort.
Stops that fail stay `coord: null` with the reason in `coordSource`.

**Operator My Maps (decided 2026-10-29, see [the study](https://github.com/r03922123/jp_ski_map/blob/f2d6a83/docs/ideas/bus-stop-locations.md)).** The shuttle page embeds, next to every timetable image, a Google My Maps layer of that line's stops authored by Hakuba Valley (13 layers; lazy `<iframe data-src>`). `check_sources` discovers them with the timetable they belong to, saves their KML exports and tracks their sha256 in `data/bus/sources.json` (`myMaps`), so a moved stop is detected like a changed timetable. (First found via the PDF's QR codes, which only cover 10 lines; the page is the complete source.) `python -m hakuba_api.bus.import_mymaps [--write]` matches their KML placemarks to stops (EN/JA names plus a hand-checked table), refuses to import if they disagree with already-verified stops (median 48 m), merges a stop's pins by median, out-voting a minority of misplaced pins (two-thirds majority within 100 m; e.g. G1-6 reuses the Alpine Chalets pin for La Vigne) and skipping stops with no majority, then adds the rest to the evidence file, after which `locate_stops` runs the usual checks. These are the operator's own pins, not Google basemap or place data. Result 2026-10-30: **98/98 stops located**, median 2 m from independently verified stops. Whether the pins may be reused is still unresolved, so [ADR-0002](../adr/0002-data-files-odbl.md) names them as a licence exception and [DATA-LICENSES.md](../../DATA-LICENSES.md) covers the stops that still use them as one group: those whose `coordSource` starts with `operator My Maps pin`.

**Your hotel is the stop.** `/api/bus/options?name=<searched place>`: a stop whose English or Japanese name is the same property (generic place words ignored; type words like Hotel/Lodge may be dropped only when one side's are a subset of the other's) counts as walk 0, even without coordinates. 10 of the 146 snapshot hotels match, with no lookalikes.

## Untimed routes (decided 2026-10-29)
Lines F/G (and N's return) publish only first-stop departures. The bus query lists them as **"Departs <first stop> HH:MM → <resort> (stop times not published)"** when the user's walkable stop is on the route, ranked after fully timed options.

## Timetable schema
```jsonc
{ "lineId": "line-v", "routeId": "v2", "season": "2025-26", "kind": "day",
  "name": { "en": "Cortina ↔ Hakuba GORYU", "ja": "コルチナ ↔ 白馬五竜" },
  "validFrom": "2026-03-16", "validTo": "2026-03-29", "serviceDays": "daily",
  "fare": { "adultJpy": 800, "childJpy": 400, "hvPassFree": true },
  "source": { "file": "TimetableV2.jpg" },   // must be an asset in sources.json
  "reviewed": true,
  "directions": [
    { "id": "south", "stops": ["Hakuba Cortina Snow Resort", "Satomi", "…"],
      "trips": [ { "n": 1, "times": [null, null, null, "07:48", "…"] } ] } ] }
```

## Query
`GET /api/bus/options?from=lat,lng&at=<ISO datetime>` → `BusOption[]` grouped by resort
1. Candidate stops = stops whose Valhalla **walking** time from the origin is ≤ 20 min (matrix call; fall back to the 3 nearest reachable stops by walking time if there are none).
2. Active timetables = periods where `validFrom ≤ date ≤ validTo`.
3. For each candidate stop and each trip departing at or after `at + walkS`, list the later stops on the same trip whose stop `servesResortId` is set. That gives the arrival per resort.
4. Per resort, keep the 3 earliest arrivals, sorted by arrival. Each item has `walkS, boardStopId, lineId, departsAt, arrivesAt, rideS, waitS`.
   `freeOnly=true` (here and on `/to-place`) drops the paid line V at step 2, before this cap, so three V buses can't hide a later free one (the Bus panel's "Free shuttles only" box).
5. **Night bus (Line VN)** is transcribed too, but it is marked `"kind": "night"` and is never used for resort options. It is served separately via `GET /api/bus/night?from=lat,lng&at=…` (nearest stop → next departures, decided 2026-10-28).
6. v1 = **direct trips only, no transfers.** If there are no active periods → `{ "status": "no_service", "nextServiceDate": … }`.

## Acceptance Criteria
- [ ] `check_sources` detects a changed image (fixture with a modified hash) and exits with code 1. On a no-change run it exits with code 0.
- [ ] All lines in the current season are transcribed, validated and reviewed, including the V2 image already seen (Cortina 9:00 → Goryu Escal Plaza 10:23 southbound).
- [ ] Validator unit tests: unknown stop, non-increasing times, and overlapping periods each fail with a clear message.
- [ ] Query unit test (fixture V2, 2026-03-20 08:00, origin at the Happo Bus Terminal): the first option to Hakuba47 is trip 1 southbound, departing 08:11 and arriving 08:39. The next one is trip 2, departing 09:48 and arriving 10:16.
- [ ] Out-of-season date → `no_service`, which the UI shows clearly.

## Boundaries
- Always: link the original timetable image in the UI ("Source: Hakuba Valley"), and show "timetable may change without notice; buses can be full".
- Never: call the Claude API or any paid OCR from code, except extractor A in SPEC-pipeline (ADR-0007). Never serve `reviewed: false` data (until SPEC-pipeline P7 replaces it with verification).
- Ask first: adding a local OCR/vision model (e.g. PaddleOCR) as a draft generator. It is a possible later addition.

## Open Questions
- Transfers (e.g. Line H → Line V): see "Journeys with changes".
- Is the full-season PDF a better single source than the per-line JPGs? It has fonts, so it may have extractable text. Check this during the first transcription.

## v1.1 — Season-agnostic schedules and "expected" times (approved scope 2026-10-30)
> **2026-12-27: no projection in the bus queries.** Options, to-place and night answer only from a published timetable that
> runs on the date ([SPEC-api-contract](SPEC-api-contract.md), "Service map"). The rule below now applies to the stop and line pages only.

**Problem:** the data is in `2025-26/`, and today (2026-10-30) every query says `no_service`. The UI also mentions seasons and years the user doesn't care about.

**Projection rule (pure function `effective_timetables(day, timetables)`), decided per route after the 2026-10-30 adversarial review:**
1. For each route, if a reviewed timetable has `validFrom ≤ day ≤ validTo` → use it (published).
2. Otherwise take that route's latest transcribed season and shift its periods forward by whole years (never backwards; Feb 29 → Feb 28) until one covers `day` → use it (projected). A route whose latest season is more than one season behind the newest reviewed season is treated as dropped and is not projected.
3. `basis` is `"published"` only when nothing was projected; `"expected"` as soon as any line is a projection (while the new season is being transcribed line by line, the rest keeps coming from last season).
4. Nothing usable → `no_service`. `nextServiceDate` is the next published start, else the next projected one, and `basis` says which. Projection wins over `awaiting_review`: an unreviewed file never blocks serving last season's times.
- `BusResult` and `NightResult` (the night endpoint now returns `{basis, basedOnSeason, newerSourcePending, departures}`) carry:
  - `basis: "published" | "expected"`
  - `basedOnSeason: string | null` (e.g. `"2025-26"`; for the source link and tooltip only, never in headline text)
  - `newerSourcePending: boolean`: the operator's page names a season newer than the latest **reviewed** one, and we are projecting. It is false whenever the requested day is fully published.
- `Timetable.season` is validated as `YYYY-YY` with consecutive years, so seasons sort chronologically as strings.
- Times stay plain clock times. A projected `departsAt`/`arrivesAt` is built on the requested date, just like a published one.
- Known trade-offs: a projection carries last season's mid-season revisions (e.g. the V1→V2 split in March) as if they repeat; projected start dates ignore weekday drift (Sat Dec 13 → Sun Dec 13), which the "Expected" caveat covers.

**UI copy (no years anywhere in the panel):**
- `published`: "Scheduled times" plus the standing "may change without notice; buses can be full".
- `expected` without a newer source: an **"Expected"** badge plus "Based on last season's timetable. The operator hasn't published this season's yet, so check before you go."
- `expected` with `newerSourcePending`: the badge plus "Based on last season's timetable. A newer timetable is out and will be added soon, so check before you go." (one notice, never two contradicting ones).
- `no_service`: "No shuttle service on this date — next from Dec 13." (no year) plus, when that date is projected, "That date is expected from last season's timetable."
- `ok` with no departures left: "No more departures after this time today."

**Regular refresh of the operator page:**
- The scheduled GitHub watch was removed on 2026-12-20, after all 2026-27 timetables were transcribed and the operator page dropped its season links. Run `check_sources` by hand before each season instead.
- `check_sources` already detects new/changed/removed timetable images and the 13 stop-map KMLs. It now also prints `NEW SEASON <S>` when the page's season PDF is newer than the transcribed season, and the issue title then becomes "New shuttle season <S> published".
- The watch's issue body was a checklist for a Claude Code session (no API budget): the changed files with links, `transcribe → validate → review → check_sources --accept → import_mymaps → locate_stops`.
- `data.validate` checks that the manifest season is ≥ the latest transcribed season.
- This needs the repo pushed to GitHub. Until then the same check runs locally with `uv run … check_sources`.

**Acceptance:**
- [ ] Projection unit tests: 2026-03-20 → published (2025-26). 2027-01-15 → expected, built from the 2025-26 periods shifted +1 year. 2026-07-01 → `no_service` with `nextServiceDate` 2026-12-13 (the earliest line, projected). Feb 29 handling.
- [ ] A query on 2027-01-15 08:00 at the Happo Bus Terminal returns the same trip times as 2026-01-15, with `basis = "expected"`.
- [ ] With one 2026-27 line reviewed, 2027-01-15 still serves every other line from 2025-26 (`expected`); a line absent for two seasons is not projected.
- [ ] Unreviewed 2026-27 files: still projected from 2025-26 and `newerSourcePending` is true. Night bus carries the same fields.
- [ ] `check_sources` against a page fixture naming `2026-2027-Shuttle-Bus-Timetable.pdf` prints `NEW SEASON 2026-27` and exits with code 1.
- [ ] The workflow YAML has both crons, and `actionlint` (if available) is clean.
- [ ] No 4-digit year is rendered in the bus panel (component test greps the rendered text).

## v1.1 — Bus journey on the map
- `BusOption` gains `rideStops: [{stopId, name, coord|null, time|null}]`: board stop → … → alight stop, in trip order.
- The UI draws a Google-transit-style journey:
  - a dotted walk to the board stop;
  - a ride leg in the line colour (`POST /api/route/path`, mode `bus` through the located ride stops);
  - small stop dots;
  - the resort marker.
- The panel timeline: `🚶 4 min → 🚏 Happo Bus Terminal 08:11 → 🚌 Line V · 5 stops · 28 min → ⛷ Hakuba47 08:39`.
- The ride-leg geometry is approximate: buses take the roads Valhalla picks between the stops, so the map label says "approximate bus path".

## v1.2: Direct shuttles to a place (way back to the lodging, approved 2026-11-09)
**Objective.** From a resort: "which shuttle takes me back to my lodging, and how far do I walk from the stop?" Measured on the real timetables (752 pairs of a resort and a non-resort stop more than 1.4 km from it, 20 Jan, 15:30, walks estimated in a straight line): 552 have only timed trips, 104 a mix of timed and first-stop-only trips, 4 only first-stop-only trips, 92 no direct trip left.

**API.** `GET /api/bus/to-place?from=lat,lng&to=lat,lng&at=&name=&toName=` → `PlaceBusResult`: `status`, `nextServiceDate`, `basis`, `basedOnSeason`, `newerSourcePending` (same meaning and same season rules as `/options`) and `options: BusOption[]`. `BusOption.resortId` becomes nullable (null here), and it gains `walkToPlaceS` and `doorArrivesAt` (null when untimed).

**Walks.** Both ends use the `/options` rule: stops within 20 min on foot, else the 3 nearest. `toName` makes a stop that *is* the lodging walk 0, like `name` does for the start.

**A `null` time means two things.** A trip is *first-stop-only* when exactly one of its times is published (F, G, N's return): there, `null` means "not published". On every other trip (V2, O, I3, L), `null` means the bus does not go there: V2 north trip 7 skips JR Hakuba.
- **Board** only at a stop with a published time, and only if you can walk there before it leaves.
- **Get off** at a later stop on the same trip, other than the boarding stop. On a timed trip that stop must have a published time; on a first-stop-only trip any later stop counts, unless the trip's `skips` lists it.
- Direct trips only, `kind: day` only.
- `rideStops` leaves out the stops a timed trip skips, so the map and the stop count match the bus. A first-stop-only trip keeps all its stops except those in `skips`.

**Choosing the stop (one row per trip).** Timed trip: the stop that gets you to the door soonest (alighting time + walk), then the shorter walk to the place, then the shorter walk to the boarding stop. First-stop-only trip: the shortest walk from the stop.

**Order.** Up to 5 rows, by departure from the boarding stop, then door arrival (timed before first-stop-only), then total walk. Departure is the one time both kinds of trip have; the outbound rule (timed first, three rows) would push an earlier F/G bus off the list in 71 of the 104 mixed pairs above.

**One row per departure of first-stop-only buses.** Several G routes leave the same stop at the same minute, each to different hotels, and could fill every row and hide later timed buses (from Goryu Escal to JR Hakuba at 14:30, all five rows left at 15:00). So first-stop-only trips keep one row per boarding stop and departure minute: the shortest walk from the stop. Timed trips are never thinned, because their different arrivals are a real choice.

**First-stop-only rows.** "Departs <first stop> HH:MM · stop times not published", with `arrivesAt` and `doorArrivesAt` null. We never estimate an arrival. The operator also says the order of stops may vary, so the row names the stop and the walk and says so. (Since v1.4 this applies only to directions marked `variableStopOrder`; fixed-order ones get road-time estimates, marked ≈.)

**Known gaps.**
- N's outward trip publishes no arrival at Norikura, so it is not offered as a way to reach a lodging there; V2 covers that area.
- H3 outward trip 1 prints 9:53 at Sakka Slope, out of sequence, so the file stores `null` and that bus isn't offered to Sakka; the next one is.

**Boarding rules.** A direction may carry, as indexes into `stops` (a loop lists some stops twice):
- `boardOnly`, `alightOnly`: the stop can only be used that way (H1/H2's ▲ stops, Gurutto's ●/▲ stops).
- `restricted: [{stop, onlyWith}]`: a ride using `stop` must have `onlyWith` at its other end (E2's starred Courtyard and Oak Forest are only for Iwatake travellers).

A trip may carry `skips`: indexes where it prints "—" although it is first-stop-only (F6 outward trip 3).

On the free shuttles, `/to-place` boards only at a stop that serves a resort, because the poster limits them to trips between a resort and your lodging ("basically", printed under "Free shuttle bus to the ski resort"). Paid line V has no such limit, so V1's 17:30 from the Happo Bus Terminal, which serves no resort, is offered.

The poster's legend says ● is alighting and ▲ boarding. Read that way nobody could board Gurutto at its first stops or leave at its last, and H's ▲ marks sit only at the ends of the loops, so we treat ● as boarding and ▲ as alighting.

**Acceptance** (on the real files):
- [ ] E2: Iwatake → Courtyard is offered; Happo Nakiyama → Courtyard is not.
- [ ] H1: boarding at the final Mount (08:25) is not offered; getting off there is.
- [ ] Gurutto: Iwatake → Omachi Onsenkyo Ent. is offered; Iwatake → Escal Plaza is not.
- [ ] F6: a ride to Keyakino-ki on outward trip 3 is not offered, and the stop isn't in the ride.
- [ ] A free-shuttle row can't board at a stop that serves no resort; a line V row can.
- [ ] The validator rejects an out-of-range index, and a stop that is both `boardOnly` and `alightOnly`.

**Acceptance** (pure function, V2 Mar 16–29 + G4, 2026-03-20 14:30, walk 2 min to `stop-goryu-escal-plaza`, 5 min from `stop-happo-bus-terminal`):
- [ ] Five rows in order: V2 14:37 → 15:10 (door 15:15); G4 15:00, untimed, door null; G4 16:00, untimed; V2 16:07 → 16:40 (door 16:45); G4 17:10, untimed.
- [ ] With only `stop-jr-hakuba` near the place, V2 north trip 7 is not offered and trip 8 is.
- [ ] A first-stop-only trip can't be boarded at a later stop.
- [ ] A stop can't be both boarding and alighting; a loop line works; one row per trip; at most 5.
- [ ] First-stop-only buses leaving one stop at the same minute share one row, the shortest walk from the stop, chosen before the cut to five; timed buses and other boarding stops keep their rows.
- [ ] Out of season and unreviewed answers match `/options`.

**Out of scope:** transfers, and changing the `/options` query, which still treats every `null` as "not published" and ignores the boarding rules.

## v1.x Draft transcription with a local VLM (experiment, approved 2026-11-11)

The owner approved a local vision-language model as a draft generator, replacing the "ask first" above for this experiment only. Code and results: `ml/timetable_vlm/README.md`.

- **Goal:** draft a route's `directions` (stops, trips, times) from one poster crop, so a human reviews a draft instead of typing from scratch. Fare, dates and boarding rules stay manual.
- **Data:** the 37 route tables of the 2026–27 PDF; the 2025–26 posters are out of date and not used. Labels are the printed tables, read from the PDF's text layer (`ml/timetable_vlm/src/timetable_vlm/printed.py`); against a blind transcription they beat the app records as labels (`ml/timetable_vlm/label_comparison.json`). The split is by line, not by image: test lines E, N, R, T are never seen in training (no real crop, no synthetic render), line I is validation, and the rest train (`ml/timetable_vlm/printed_manifest.json`).
- **Metric:** per test route: parsed JSON, cell accuracy of times (direction × trip × stop, by position, over all label cells), and stop-name accuracy, both against the printed label. Malformed output scores 0 and is counted. Mapping a draft onto app stops and checking it with `validate_bus` is the next step, outside this metric.
- **Boundaries:** draft only, written to a gitignored folder, never served and never `reviewed: true`. Local models only (MLX on the Mac); never the Claude API or paid OCR. Raw posters, crops, renders and weights stay gitignored because the posters are third-party.


## 2026–27 PDF import and road-time estimates

The reviewed 2026–27 records preserve a printed time, an empty served cell, and a
dash as separate states. Dashes go in `skips`. The new records set
`blankTimesAreServed` after review. The older snapshots retain their original
interpretation. A trip's boarding restrictions still apply to served stops.

Use the official timetable for times, restrictions and date marks, and its companion
map to check names and routes. Some dashes are vector strokes in the PDF, so compare
the rendered cells with the extracted grid. Keep the PDFs' hashes in the source manifest.
For local $0 PDF drafting and consensus verification, run `python -m timetable_vlm.cli`
from `ml/timetable_vlm` (cropping on `Bus Stop/バス停` + contiguous vector grid lines,
ignoring continuous shuttle `HAS`, and gating `PaddleOCR-VL-4bit` vs `Qwen3-VL-4B-Instruct-4bit`
with an HTML diff report).

To precompute a fixed-order direction, run
`python -m hakuba_api.bus.estimates TIMETABLE_JSON VALHALLA_TILES --fixed-order-direction ID`
from the API environment. Save the JSON output under `data/bus/estimates/<season>/`
using the timetable filename. The loader checks the three input hashes before use.
Estimates use cumulative bus-road travel time and do not include dwell or live traffic.

## v1.3: Own stop first, GTFS export, lines per stop (approved 2026-12-18)

The operator published a stop-by-line chart, a line-by-stop chart and a digital map
(SUPERゲレンデMAP, live bus positions). Checking our answers against that map found one bug
and two gaps.

**Own stop first.** With the hotel's name given, the hotel's own stop counts as 0 min walk,
but options were ranked by arrival alone, so a paid bus a 15-minute walk away that arrives
5 minutes sooner pushed the free shuttle from the hotel door out of the 3 options per
resort. Now the best walk-0 option leads its resort's list; the rest stay earliest first.
Regression test: Hotel Hakuba → Iwatake and Happo-One gives E2 at 08:14, Tokyu Hotel →
Tsugaike gives T3 at 08:15 (2026-12-27 07:30), as the official map does.

**GTFS export.** `python -m hakuba_api.bus.gtfs [--season] [--check]` writes the reviewed
timetables of a season to `data/bus/gtfs/<season>/` as GTFS static files, the format
transit apps and MobilityData's validator read, plus `<season>.report.json` with the
coverage. One calendar service per timetable period (all lines run daily); ● board-only is
`drop_off_type=1`, ▲ alight-only is `pickup_type=1`; `timepoint=1` only for printed times.
A trip keeps its timed ends: a blank inner stop is served but untimed, so it is left out,
and a trip with fewer than 2 timed stops is dropped and counted in the report. Credit:
`attributions.txt` names the Hakuba Valley Promotion Board.

Acceptance gates, all in CI: MobilityData `gtfs-validator` 7.1.0 reports no ERROR
(job `gtfs`, jar pinned by SHA-256); Pandera schemas (known ids, times never go backwards
along a trip, dates inside the season, no stop closed both ways); the committed feed equals
a fresh export (`--check`); departures read off the official map are in the feed.

2026-27 at merge: 267 of 374 trips (71%), 2186 printed stop times, 0 estimated (v1.4: 374
of 374, see below). Of the 107
dropped trips, 106 are the first-stop-only lines F1–F6 and G1–G9: their road-time estimates
no longer match `bus_stops.json` (stale hashes), so they come back when the estimates are
regenerated with Valhalla tiles. The other is the first N1 return trip, which prints only
its first time.

**Lines per stop.** `GET /api/bus/stops/{stopId}/lines?at=` lists every line at a stop with
its direction, rule (board and alight, board only, drop-off only), next 3 times, last time,
service period and fare; `GET /api/bus/lines/{routeId}?at=` lists a line's stops in order
with first and last printed times. Both use the same day's timetables as `/options`. The
MCP tools `stop_lines` and `line_stops` wrap them; Ask Maps keeps its 5 evaluated tools
until an eval run includes the new ones. On the web, the chosen trip's boarding step opens
"All lines at this stop" and links to the official map for live positions; we do not use
that map's data feed (it publishes no terms).

Verified 2026-12-19 against the [Hotel Hakuba stop sheet](https://www.hakubavalley.com/cms/wp-content/uploads/2026/12/shuttlebus-21.pdf).
It lists F3 to Hakuba47 and G1 to Goryu. Keep the stops and the road-estimate labels.
The earlier interactive map result did not offer F3.

## v1.4: Road-time estimates for F/G (2026-12-19)

F1–F6 and G1–G9 print only their first stop's time. Their reviewed directions have a fixed
stop order, so `python -m hakuba_api.bus.estimates` fills each blank with cumulative Valhalla
bus-road time from the local tiles (`infra/valhalla/hakuba-tiles.sha256`). Two rules changed:

- **Re-anchor at every printed time.** Time after a printed stop counts from that printed
  time, not from the first one, so a road-time underestimate before it doesn't carry over.
  (I2 return printed Happo 14:40 but was estimated at Tsugaike 14:44 via Iwatake; now 14:53.)
- **Route past a stop without coordinates.** Such a stop gets no estimate, but the legs on
  either side are joined instead of ending the trip there (G4's Rakuten STAY VILLA).

An estimate is never shown as a printed time. GTFS: `timepoint=0`. API: `departureTimeSource`
or `arrivalTimeSource` is `estimated`. Web: the time gets a "≈" and the journey says
"estimated from road time". MCP `next_buses`: `estimated` lists `departs` and/or `arrives`.
Estimates are cumulative road time with no dwell or traffic, and the API only uses them when
`VALHALLA_TILES` is set and all three input hashes match (production has the tiles).

Regenerate all of a season after `bus_stops.json` or a timetable changes; a stale hash
silently drops the estimates (that is how F/G fell out of the v1.3 feed).

2026-27: 374 of 374 trips exported, 2293 printed and 667 estimated stop times, 0 untimed;
gtfs-validator 7.1.0 reports no notices.

## v1.5: Bus lines on the map (2026-12-19)

**Why.** The official map draws every line in its own colour and opens a stop's lines on a tap. Ours
only drew the one ride of a planned trip.

**What.**
- `python -m hakuba_api.bus.shapes <tiles.tar>` routes each direction of each reviewed timetable through
  its located stops with Valhalla (`ValhallaClient.path`, bus costing) and writes
  `data/bus/shapes/<season>.geojson`: one LineString per direction (`shapeId` = `<line file>-<direction>`)
  with the line's colour from `LINE_COLORS`, close to the official map's.
- The GTFS export uses it: `routes.txt` gains `route_color` and `route_text_color`, `trips.txt` gains
  `shape_id`, and `shapes.txt` is new. gtfs-validator 7.1.0 (`-c jp`): 0 errors; one warning,
  `stop_has_too_many_matches_for_shape` (2), where a loop passes the same stop twice.
- `GET /api/bus/runs?at=` returns the day's runs of the services the trip planner uses, each with its shape in
  `/api/bus/map` and, for every timed stop, the second of the day and the place along that shape (0 to 1). `printed` is
  false for an estimated time. `start` names the stop of the first time: not the line's first stop when that one has no
  coordinates, so a reader must say it with the time. A run is cut where its road would need more than 80 km/h: the shape goes by every stop of
  the line, and a run that leaves one out takes a road that is not drawn. The 3D table reads it (SPEC-hakuba-table T3).
- `GET /api/bus/map` returns those lines plus every located stop the season's reviewed timetables
  serve, as one FeatureCollection, cached for an hour. `deploy-vercel.sh` ships `data/bus/shapes`.
- Web: a "Bus lines" toggle draws them (`BusLinesLayer`, under the hotel pins). A tap on a stop opens
  `BusStopCard`: each line in its map colour, where it goes, the next times from now, the days it runs,
  the fare, and the credit to the Hakuba Valley Promotion Board with a link to its live map. Like every
  map card it is a bottom sheet on a phone and a card on a wide screen.

**Checks.** `tests/bus/test_shapes.py` (shapes, colours, every GTFS `shape_id` has a shape, the
endpoint), `tests/BusLinesLayer.test.ts`, and a phone-viewport screenshot of a tapped stop.

**Not covered.** The paths are Valhalla's guess at the road between stops, not the operator's own
route; a stop without coordinates is skipped, so a line can cut a corner there.

## Source watch at closeout (2026-12-19)

The operator now links route PNGs and individual stop PDFs without a season PDF.
`check_sources` blocks comparison and `--accept` (exit 2) for this layout.
The scheduled watch fails explicitly until the source can be verified. An unreadable upstream also exits 2
and fails the job. Keep the reviewed manifest until a person verifies the season and
the new source mapping. An upload date alone cannot establish service dates.

## Journeys with changes (2026-12-27)

`services/api/src/hakuba_api/bus/raptor.py`: RAPTOR over the timetables above, written here rather than taken from a library. `/api/bus/journeys`
serves it. Walks between stops come from `data/bus/footpaths.json`, at their slow end ([SPEC-routing](SPEC-routing.md)).

- Round k finds what k rides reach, up to 4. Three changes are kept, and flagged `manyChanges`.
- The answer is every journey that no other beats on arrival, number of changes and total walking together. They stand
  side by side, soonest first; nothing is weighed into one score.
- The boarding rules are those of the direct search: skipped stops, board-only and alight-only stops, reserved pairs. A
  free shuttle must start or end at a resort.
- A change takes 3 minutes besides any walk. That is a first choice, not measured. Two walks are never joined between
  buses.
- A stop whose time is neither printed nor estimated is not used. The direct search still lists those buses.
- The caller passes the day's tables, so the service map decides first, as for every bus query.

The tests hold it against two oracles. One tries every possible journey, on random networks and on the real timetables
with one change. The other is the direct search behind `/api/bus/*`, which knows no changes, so it can check direct
rides only.

## Ride fares (2026-12-29, issue #312)

Options to a resort or place, night departures and each journey ride carry the active timetable's
`adultJpy` and `freeWithPass` as on the lines endpoint. A zero price means a free service.
