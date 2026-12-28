# Spec: parchment-map

> Module of [SPEC.md](SPEC.md). Depends on: snow-conditions, bus-schedules, share-cards. Status: in progress (v1.2, 2026-12-28).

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
- **Footprints are a drawing**, and the page says so: they never stand for a bus's position. They stop in a hidden tab and
  aren't drawn with `prefers-reduced-motion`, on a day the line doesn't run, or while its stops are unknown.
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

## Moving about

The sheet is to scale with north up. Three levels (whole valley, area, resort) decide what is drawn and named; `labels.ts`
places names so that none lies on another and leaves out what has no room. Drag, pinch, wheel, the buttons and the keys all
work. On a phone the valley fills the frame, and a tap on a resort goes to it, above its card.

## Links

- `?open=1` skips the unfolding. `?resort=<id>` opens that resort's card. They combine.
- The buttons that open the map are a plain form to `?open=1` until the page's script is there, so an early press isn't lost.
- The way in is "Parchment map" on the foot of the layers panel. It is a whole page load, so no map or trip state crosses.

## Weight

At most 350 KB over the wire (gzip) for what is this page's own, on opening. Measured 2026-12-28 on a production build: about
320 KB: the bus map 101, the hachures 82, the fonts 57, the lifts, runs and paths 33, and the rest is script, styles and the
other API answers. The limit was 300 KB before the ground was drawn; the hachures are what goes over it. The finer ones (45 KB)
come only with the area level.

## Checks

`apps/web/tests/parchment.test.tsx`, `apps/web/tests/parchment-ink.test.tsx`, `apps/web/e2e/parchment.spec.ts` (desktop),
`apps/web/e2e/parchment-phone.spec.ts` (an emulated iPhone, 390 × 844, in CI's own iPhone check) and
`pipeline/tests/test_parchment.py`.
