# Spec: hakuba-table

> Module of [SPEC.md](SPEC.md). Depends on: web-app, snow-presentation, ski-runs, bus-schedules. Status: in progress
> (Phase 3, 2026-12-22).

The whole valley as one model on a table: a bounded block of terrain the skier walks around while planning. Only the
look and the camera change; every number still comes from the API and stays on a solid card.

## Tickets

| Ticket | What | Done when |
|---|---|---|
| T1 terrain | Terrarium PMTiles of the Hakuba bbox (137.70–137.98 E, 36.55–36.84 N), z8–12, with baked hillshade and ambient occlusion | Size measured and in the PR; the files are in the offline pack; the offline spec draws them |
| T2 table | `setTerrain` 1.5×, sky and fog, pitch about 60°, cut block edges, dark margin, soft shadow; 2.5 s entry, fly to a resort, back to the panorama | Reduced motion, a repeat visit or a low frame rate skips the moves or shows the flat hillshade; nothing redraws when idle |
| T3 projections | New-snow heat, lift status light, bus pulses, sunlight at a chosen hour; one at a time, 300 ms fade | Each reads an existing contract and works out no number of its own |
| T4 modes | Three stages: the valley on the table, one resort close up on it (a region), and Field (flat, big buttons, offline, one hand), which only "Go here" or a route opens | The stage is in the URL and a link reopens it; the user can switch by hand; every resort is in frame |
| T5 acceptance | Visual baselines (3 views, 390 px, offline terrain), the frame-rate fallback tested, the original 9 e2e pass in Field | All green |
| T6 light | Side light with real shadows, a glowing cut, reflection, haze, shafts, dust; an entry that builds the model; light that answers the pointer (owner, 2026-12-22) | It moves while the terrain is not drawn again; rests when left alone; stands still with reduced motion; gives way on a slow device before the table does |

## T1: the terrain files

Source: Copernicus DEM GLO-30, 30 m (owner, 2026-12-22, [PR 246](https://github.com/r03922123/jp_ski_map/pull/246)).
Its licence allows changing and sharing with a fixed notice: `DATA-LICENSES.md`, "Terrain". GSI's 5 m data would need
approval under Survey Act article 30 and is not used; no file made from it enters the repo.

`python -m hakuba_pipeline.terrain` (pipeline/, 80 s) turns two GeoTIFFs into two PMTiles files in
`apps/web/public/map/`. Nothing was installed: Pillow reads the GeoTIFF, numpy does the rest, and
`apps/web/src/lib/pmtiles.ts` reads the files.

| File | Zooms | Size | What |
|---|---|---|---|
| `hakuba-dem-v1.pmtiles` | 8–12 | 1.21 MB | Heights to 0.25 m, zero outside the block, which makes the cut |
| `hakuba-shade-v1.pmtiles` | 8–12 around the valley, 13–14 on the block | 5.55 MB | The shaded ground: three lights and ambient occlusion |

- **6.8 MB, all of it in the offline pack** (it was 2.9 MB of Terrain Tiles). `public/sw.js` keeps the whole files (a file that ends before its
  header says is not kept) and
  cuts out the bytes the map asks for.
- **Heights stop at zoom 12**, not 15 as first planned: at Hakuba that is 30.6 m a pixel, the source's own detail.
  Zoom 13, 14 and 15 would add about 2.9, 7.1 and 21.9 MB (12 sampled tiles each) of the same data enlarged, which
  the map does by itself.
- A browser keeps the files for good, so a rebuild needs a new version number in their names.
- The elevation profile on a resort's page still reads Terrain Tiles (SRTM), so its heights can differ a little from
  the model's.

## T2: the table

- The block's edges, shadow and dark top are layers of `apps/web/public/map/style.json`, hidden until
  `apps/web/src/lib/use-table-stage.ts` shows them. Heights are zero outside the block, so the terrain itself makes
  the cut wall.
- The camera is `apps/web/src/lib/table.ts` (`panorama`): it fits the valley, tilt and heights included, into the part
  of the map the panels leave clear. In `apps/web/src/lib/map-camera.ts` it is the lowest-ranked wish, so a card, a
  search or a route always wins.
- The look is a hologram table in a dark room: a lit glass top with ticks and a warm edge, the block cut out of it,
  contours every 200 m, no roads or place names. Only the resorts carry labels, on beams, in solid dark plates.
- It stands at 60°, seen from the south-east (bearing −74°) on a wide screen and up the valley (−16°) on a phone. The
  owner chose both on 2026-12-22.
- The light around the frame and the block is made of rings in solid colours, not blurred lines or faint layers: a
  blurred line stops where its map tile ends, and layers under about 1% opacity round to nothing.
- Ten resort labels don't fit on a phone's half map at their places: their beams grow and they slide apart.
- The home panel steps back for the table: its low state on a phone, a small card with "Show all of today" from 768 px.
- **3D or not**: `hakuba:table-look` in localStorage. `full` and `flat` are the person's choice (the layers panel's
  "3D"); `slow` is the frame guard's, and lasts seven days. The guard times the frames of each camera move: a typical
  frame over 50 ms, or a whole move that slow, flattens the table to the shaded 2D map.
- The entry plays once per browser. Reduced motion never plays it and jumps instead of flying.

## T3: the projections

Picked in the layers panel, on the table only. The number on each resort's label becomes the projected one.

| Projection | Reads | Draws |
|---|---|---|
| New snow | `newSnowCm` of `/api/snow/resorts`, a model's estimate and labelled so | A glow over each resort's own runs, five steps, brighter with more snow; the dimmest grey when there is no number |
| Lifts | `lifts {open, total}` of the same | Each resort's lift lines lit green, amber or out; only a running resort glows. Resorts publish how many run, not which, so all of one resort's lines share a light |
| Shuttles | `/api/bus/map` | Lights along the roads. They are not bus positions, which nobody publishes, and the card says so |
| Sunlight | `sun` in each hour of `/api/snow/ski-days` | Slopes lit from the sun's direction. A clear sky is assumed, and peaks throw no shadow on other slopes; the card says both |

- On a phone the table turns side-on (−74°) while a projection is up, because up the valley the slopes are under the
  labels, and back when it is closed.
- The sun's position is worked out by the API (`services/api/src/hakuba_api/snow/sun.py`), so the page draws a contract
  value. It covers the 24 hours the forecast has.
- MapLibre keeps what it drew onto the terrain until a tile, the zoom or the set of visible layers changes: a paint
  change alone shows nothing. `apps/web/src/components/map/ProjectionLayers.tsx` flips the style's empty `table-redraw` layer for the length of a
  fade.

## T4: the modes

- A start without a destination is a trip too, so someone with "My hotel" saved, which is the start on every visit,
  opens on the field map with the resorts ranked from there. The table is one tap away.
- `?view=table|field` is written only when it was picked by hand; without it a plan is on the table and a trip on the
  field map. The next change between the two forgets the pick.
- A resort's card, however it was opened, takes the table to that resort's **region** (the owner, 2026-12-22). "Go
  here" is the choice that opens the field map. Navigation is always on the field map.
- A region (`lib/region.ts`) is worked out from the data, never set per resort: the extent of the resort's own runs and
  lifts with their heights, seen facing the way its runs climb, no closer than zoom 14.7 because the heights are 30 m
  apart. Its lines are wider and carry their names, the others' step back, and hotels are left to the field map.
- `?area=<resort id>` is the region in the link, and opens its card too. Closing the card keeps the region; "Whole
  valley" or the browser's Back leaves it. A run's card in it frames the run, a dropped pin is centred, until closed.
- Reduced motion jumps there, and the frame guard times that flight like any other. On the flat look a region is the
  same frame from above, with the same link and way back. Someone with "My hotel" gets regions on the table as well.

## T5: the checks

- `apps/web/e2e/table.spec.ts` (behaviour, on the Mac's GPU), `apps/web/e2e/table-slow.spec.ts` (the guard, with WebGL
  drawn on the CPU) and `apps/web/e2e/table-look.spec.ts` (baselines).
- The rest of the suite runs on the flat map, which is what the field map is. `E2E_TABLE=1` runs it on the 3D table.

## T6: the light

What the table should feel like: a precious model in a dark projection room, with a low warm lamp over the Alps, cold
light behind the ridge, and dust in the beam.

- `apps/web/src/components/map/TableLight.tsx` draws it with WebGL2 on a canvas of its own, over the map and under the
  labels and cards. A MapLibre layer would redraw the whole terrain for every frame of dust. An empty custom layer
  only passes MapLibre's camera on. No package was added.
- The scene (`apps/web/src/lib/table-light/scene.ts`, `apps/web/src/lib/table-light/shaders.ts`) has the block's own
  heights, zoom 11 of the T1 file (`apps/web/src/lib/table-light/heights.ts`), so mountains throw shadows and hide
  what is behind them.
- **It is decoration.** The side light is no real sun: under the sunlight projection it goes out, so that only the
  API's sun shows, and under the others it dims, so that their colours still match the legend. Dust is amber and rises.
  White snow falls only under the new-snow projection, over resorts with a number, more of it with more snow.
- **It answers.** A warm lamp follows the mouse or a pressed finger and brings out finer contours; a tap, or picking a
  resort, sends a ring of light over the ground; a resort's beam brightens under its label.
- **Close up** on a resort the shade, haze and beams step back, because the names of runs lie under them.
- **Entry**: it waits for the map's first rest, so it never slows the entry flight, and then builds the model.
- **Battery and slow devices**: 30 frames a second on a still map, with the map's own frames on a moving one, at rest after
  30 s without a touch. Late frames first cost it most of its pixels, haze, shafts and reflection, then all of it
  (`apps/web/src/lib/table-light/pace.ts`); the frame guard of T2 judges anew after each step, and
  has the map draw for about a second if the flight is over by then. Reduced motion gets one still picture. Without WebGL2 or the file the table stands as in T2.
- Tests: `apps/web/tests/table-light.test.ts` (arithmetic), `apps/web/e2e/table-light.spec.ts` (behaviour), and the
  baselines of T5.
