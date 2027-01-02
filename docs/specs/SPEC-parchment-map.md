# Spec: parchment-map

> Module of [SPEC.md](SPEC.md). Depends on: snow-conditions, bus-schedules, share-cards. Status: in progress (v1.5, 2026-12-29).

`/parchment`: the valley as a 2D ink map on old paper, with the same live snow as the home page.

## What it promises

- **Live or nothing.** `apps/web/src/components/parchment/live.ts` asks the API on every visit with `no-store`, keeps
  nothing on the device, and refuses the copy the service worker hands out offline. When a refresh fails the old numbers go
  away and the page says so. The home page keeps its last answer for ten minutes, so the two can differ for that long.
- **Nothing is written down here.** Resorts, stops, lines and their order come from `/api/resorts`, `/api/bus/map` and
  `/api/bus/lines/{route_id}`. The ink of the ground, lifts, runs and paths is open data made at build time (below), and
  holds nothing that changes with the day.
- **The home page's words.** The card uses its components (`HeroStat`, `LiftStatusBar`, `ResortStatus`, `SourceLabel`);
  `apps/web/tests/parchment.test.tsx` compares the two cards.
- **Footprints are a drawing** of a bear's paws, after the app's bear, and the page says so: they never stand for a bus's position. They stop in a hidden tab and
  aren't drawn with `prefers-reduced-motion`, on a day the line doesn't run, or while its stops are unknown.
- **A dot is a bus, by the timetable** (v1.4). Each bus on the road is a dot where the timetable puts it, as on the 3D
  table; the line above the map says so, and says when the next one sets out while none is. It is not tracked. The line's name
  is on it from the area level, or while a line is chosen: over the whole valley, 21 names at 08:30 hid the map.
- **The numbers are explained above the map** (v1.4): what they are, and what a pale one is. A tooltip needs a mouse, and
  on the map itself a key hid Lake Nakatsuna's name.
- **Original or openly licensed only.** The page is fan-inspired and says it is unofficial. It uses no name, quote, logo,
  lettering or picture from any book or film. Fonts are in [DATA-LICENSES.md](../../DATA-LICENSES.md); everything else is
  drawn in code.

- **Ink means a report.** Lifts and runs are darkest where most new snow was reported today. A resort without a report, with
  only a model's estimate, or whose answer failed, stays pale and broken, and the key says that this doesn't mean no snow.
  `snow-ink.ts` asks the same `headlineNewSnow` as the card, and every number stays in plain type with its source and time.
- **Dark enough to read.** Shuttle lines, and the runs of a resort without a report, keep at least 3:1 against all three paper
  colours. Only the other lines, while one is chosen, go below it. `apps/web/tests/parchment-ink.test.tsx` measures it.
- **What it can't tell, it says**: which lifts are open, whether one may ski between two resorts today, winter routes, and
  whatever OpenStreetMap lacks.

## What is drawn

`python -m hakuba_pipeline.parchment build` (in `pipeline/`) makes the files in `apps/web/src/components/parchment/ink/` from
what is in the repo, without the network. `fetch` renews `data/parchment_osm.json`; run it only when the map data should
change. `pipeline/tests/test_parchment.py` rebuilds the files and compares them.

| Layer | From | From level |
|---|---|---|
| Lifts and runs, each its own line | `data/ski_lines.json` (OpenSkiMap) | valley; stations from area, names from resort |
| Hachures: closer and heavier where steeper, always downhill | Copernicus GLO-30, the app's own terrain file | valley; a finer set near the ski areas from area |
| Peaks, lakes, rivers, railway | OpenStreetMap | the main ones from valley, the rest from area |
| Huts, trailheads, railway stations, summer trails with both ends named | OpenStreetMap | trails from valley, names from area |
| Where the runs of two resorts meet | points the two resorts' runs share in `data/ski_lines.json` | area |
| Walks between neighbouring bases, with their length | `data/bus/footpaths.json`, routed on OpenStreetMap | area; names from resort |
| Shuttle stops and lines | the API, live | valley; names from resort |

Nothing is joined up by hand. A path that can't be shown from the data is left out: the trailhead 大谷原登山口 is only a
point, as no mapped path in the snapshot connects it.

## A shuttle trip

Two selects, From and To, hold the ten resorts. With both chosen the page asks `/api/bus/journeys` from now in Hakuba, and shows
the first journey: each ride, the change stop and the wait. Choosing a trip puts a chosen line away, and the reverse.

- **On the map** each ride has its own dash, ink and line name, and the change stop has the wait. `labels.ts` places both after
  the resorts' names, so they cover none. All of it is there at once.
- **A ride keeps to its road.** `trip.ts` takes the shape of the ride's `directionId` (`south` is not `south-via-jr`) and cuts it
  between the two stops, by the line's own order of stops: a road passes some places twice. Without a shape or that order the
  ride is only in words, which say so. Stops are never joined by a straight line.
- **In words**, English and Japanese: each ride's line, stops, times, fare and source, the walks and the wait. They are called
  timetable times, and a `road-estimate` an estimate. A walk between stops is a range, so its slow end is taken: the shorter wait.
- **Fares are per ride, never a sum.** The operator allows a change within an hour of payment, for fares paid online only, and
  "free with a pass" has conditions. The words say both and link to the operator's page.
- **No trip says why**: an error (also without a network), a timetable awaiting review, no service that day, none left, or none
  between the two. With none left the next service day is
  one press away, from 08:00. The old trip goes as soon as another is asked for. A first bus that has left is said so.
- **On a phone it is a trip or a resort's card**, since the card would cover the trip: opening the one closes the other. An
  address with both shows the trip, which takes two choices to get back and the card one tap. On a wide screen both stay.
- **Footprints** walk the whole trip twice with a longer pause at a change, then are gone. If a ride can't be drawn there are none.

A road that leaves the sheet, as V1's does south of Jigatake, is cut at the sheet's edge.

## Moving about

The sheet is to scale with north up. Three levels (whole valley, area, resort) decide what is drawn and named; `labels.ts`
places names so that none lies on another and leaves out what has no room. Drag, pinch, wheel, the buttons and the keys all
work. On a phone the valley fills the frame, and a tap on a resort goes to it, above its card.

## Links

- `?open=1` skips the unfolding. `?resort=<id>` opens that resort's card. `?from=<id>&to=<id>` shows the trip
  between two resorts. They combine, and an unknown id is ignored. A page opened on a resort and a trip
  shows the resort first, on a phone only the trip.
- The buttons that open the map are a plain form to `?open=1` until the page's script is there, so an early press isn't lost.
- The way in is "Parchment map" on the foot of the layers panel. It is a whole page load, so no map or trip state crosses.

## Every resort in Japan (v1.5)

`/parchment?resort=jp:<id>` draws one resort outside the valley on a sheet of its own (`ResortSheet.tsx`); its card on the map
links there, and the sheet links to its 3D table and to the valley's sheet. What the page promises above holds here too.

- **The sheet is the resort's block** ([SPEC-japan-resorts](SPEC-japan-resorts.md), "In 3D"), as wide as the paper, always at the closest level.
- **The slopes are inked in the browser** from the block's heights, by the same rules as the valley's (`hachures.ts` follows
  `pipeline/src/hakuba_pipeline/parchment.py`), with a finer set near the runs once zoomed in. Nothing is stored for them.
- **Ink is the depth here.** Nobody reports new snow for these resorts, so a resort is darker the deeper its least covered
  area is, up to 200 cm. No report, or an old one, is pale and broken. The key says so.
- **Peaks, huts, lakes, rivers, streams, railway and paths** are OpenStreetMap's, out of the vector tiles the home page's map shows
  (`land.ts`, `lib/vector-tile.ts`). The browser asks OpenFreeMap for the zoom-14 tiles under its sheet: some 20 to 30, about 200 KB,
  for nine resorts in ten, and 99, 750 KB, for the widest. They come after the sheet, and one that fails is said, not left as a hole. They are
  not collected ahead: OpenFreeMap's robots.txt asks automated collectors to leave the tiles alone. A path is any mapped one, not a chosen trail as
  in the valley, and is drawn with the streams once zoomed in.
- **The report beside it** has the depth, new snow as an estimate, the summit's temperature, the snow of the coming ski day, that
  lifts running aren't published, and a link to share.
- **Not on it:** roads, buses and trips. The page says so.
- A name in two languages is shown in the reader's. A neighbouring resort's label leads to its own sheet.
- An id we don't have is told so, with the way to the valley's sheet.

## Weight

At most 350 KB over the wire (gzip) for what is this page's own, on opening. Measured 2026-12-28 on a production build: about
320 KB: the bus map 101, the hachures 82, the fonts 57, the lifts, runs and paths 33, and the rest is script, styles and the
other API answers. The limit was 300 KB before the ground was drawn; the hachures are what goes over it. The finer ones (45 KB)
come only with the area level.
The shuttle trip added 5 KB of script, so about 325 KB (2026-12-28). A trip itself is some 3 KB, asked for only once both ends
are chosen.

## Checks

`apps/web/tests/resort-sheet.test.tsx` and `apps/web/e2e/japan.spec.ts` (a resort's own sheet),
`apps/web/tests/parchment.test.tsx`, `apps/web/tests/parchment-ink.test.tsx`, `apps/web/tests/parchment-trip.test.tsx` (the
trip, with fixed API answers), `apps/web/e2e/parchment.spec.ts` (desktop), `apps/web/e2e/parchment-phone.spec.ts` (an emulated
iPhone, 390 × 844, in CI's own iPhone check) and `pipeline/tests/test_parchment.py`.

### Keeping resort labels on the sheet (issue #312 R-B)

During movement and at rest, keep the rendered resort name and depth at least six pixels
inside the sheet horizontally. Use the actual label width, which varies by language, font
and report. The point itself stays at its projected position.

## Experimental night atlas

`/indie` opens the same sheet directly with a dark limestone wash over the existing
GLO-30 hachures. Cyan traces shuttle lines and timetable dots. Violet marks lifts
with unknown status. Reported running lifts have a green halo and stopped lifts
use a dashed peach line. The schedule dots never imply GPS tracking. The same
freshness, attribution, keyboard navigation and reduced-motion rules apply.
The palette is scoped to this route. See the [desktop](../screenshots/indie-1440.jpg)
and [phone](../screenshots/indie-390.jpg) views using the fixed-day test fixture.
