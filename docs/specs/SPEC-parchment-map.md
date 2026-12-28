# Spec: parchment-map

> Module of [SPEC.md](SPEC.md). Depends on: snow-conditions, bus-schedules, share-cards. Status: in progress (2026-12-27).

`/parchment`: the valley as a 2D ink map on old paper, with the same live snow as the home page.

## What it promises

- **Live or nothing.** `apps/web/src/components/parchment/live.ts` asks the API on every visit with `no-store`, keeps
  nothing on the device, and refuses the copy the service worker hands out offline. When a refresh fails the old numbers go
  away and the page says so. The home page keeps its last answer for ten minutes, so the two can differ for that long.
- **Nothing is written down here.** Resorts, stops, lines and their order come from `/api/resorts`, `/api/bus/map` and
  `/api/bus/lines/{route_id}`. The label offsets are presentation only, and an unknown id gets the default one.
- **The home page's words.** The card uses its components (`HeroStat`, `LiftStatusBar`, `ResortStatus`, `SourceLabel`);
  `apps/web/tests/parchment.test.tsx` compares the two cards.
- **Footprints are a drawing**, and the page says so: they never stand for a bus's position. They stop in a hidden tab and
  aren't drawn with `prefers-reduced-motion`, on a day the line doesn't run, or while its stops are unknown.
- **Original or openly licensed only.** The page is fan-inspired and says it is unofficial. It uses no name, quote, logo,
  lettering or picture from any book or film. Fonts are in [DATA-LICENSES.md](../../DATA-LICENSES.md); everything else is
  drawn in code.

## Links

- `?open=1` skips the unfolding. `?resort=<id>` opens that resort's card. They combine.
- The way in is "Parchment map" on the foot of the layers panel. It is a whole page load, so no map or trip state crosses.

## Weight

At most 300 KB over the wire for what is this page's own: fonts (57 KB), its script and styles, and its API answers, of
which the bus map is about 100 KB.

## Checks

`apps/web/tests/parchment.test.tsx` and `apps/web/e2e/parchment.spec.ts`.
