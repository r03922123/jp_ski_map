# Spec: hakuba-table

> Module of [SPEC.md](SPEC.md). Depends on: web-app, snow-presentation, ski-runs, bus-schedules. Status: in progress
> (Phase 3, 2026-12-22).

The whole valley as one model on a table: a bounded block of terrain the skier walks around while planning. Only the
look and the camera change; every number still comes from the API and stays on a solid card.

Since 2026-12-29 the table can also show one resort's block elsewhere in Japan: [SPEC-japan-resorts](SPEC-japan-resorts.md), "In 3D".
The tickets below are about the valley's block.

## Tickets

| Ticket | What | Done when |
|---|---|---|
| T1 terrain | Terrarium PMTiles of the Hakuba bbox (137.70–137.98 E, 36.55–36.84 N), z8–12, with baked hillshade and ambient occlusion | Size measured and in the PR; the files are in the offline pack; the offline spec draws them |
| T2 table | `setTerrain` 1.5×, sky and fog, pitch about 60°, cut block edges, dark margin, soft shadow; 2.5 s entry, fly to a resort, back to the panorama | Reduced motion, a repeat visit or a low frame rate skips the moves or shows the flat hillshade; nothing redraws when idle |
| T3 projections | New-snow heat, lift status light, bus pulses, sunlight at a chosen hour; one at a time, 300 ms fade | Each reads an existing contract and works out no number of its own |
| T4 modes | Three stages: the valley on the table, one resort close up on it (a region), and Field (flat, big buttons, offline, one hand), which only "Go here" or a route opens | The stage is in the URL and a link reopens it; the user can switch by hand; every resort is in frame |
| T5 acceptance | Visual baselines (3 views, 390 px, offline terrain), the frame-rate fallback tested, the original 9 e2e pass in Field | All green |
| T6 light | Side light with real shadows, a glowing cut, reflection, haze, shafts, dust; an entry that builds the model; light that answers the pointer (owner, 2026-12-22) | It moves while the terrain is not drawn again; rests when left alone; stands still with reduced motion; gives way on a slow device before the table does |
| T7 now | The table shows this hour: real sun, this hour's wind and snowfall, running lifts, in one slim line; the panels fold away for it (owner, 2026-12-23) | The key light stands where the API's sun is; nothing is drawn from a missing or old report; every number has its source one tap away; one tap brings the panels back |
| T8 hologram | The table looks like a projected survey: woven green and ice ground, a height scan, a compass, the sun's path, depth columns, projectors in the rim (owner, 2026-12-23) | Every new shape is a real quantity or listed as decoration; 60 frames a second in the open on the Mac; under a projection only its own colours are on the ground |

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
- **Fingerprint** (2026-12-27): `pipeline/terrain.fingerprint.json` names the source files, the decoded heights and both
  files' hashes. The build stops if a height in the block is missing, not a number or outside −50 to 3,200 m, or if the
  result differs from the fingerprint (`--accept` records a wanted change). A test repeats this on the committed files,
  and the deploy script compares their hashes before it uploads.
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
- Ten resort labels don't fit on a phone's half map at their places: their beams grow and they slide apart, up to the
  trip's bar and beside the guide's button. A label left without room is hidden, not laid over another; the list has
  all ten. At 390 × 844 all ten show ([issue 312](https://github.com/r03922123/jp_ski_map/issues/312), R12).
- **Lost graphics** (issue 312, U5): when the system takes the map's WebGL context away and gives it back, `MapView`
  makes a new map where the old one stood. MapLibre 6.16 restores its style by itself, but its terrain goes on with
  textures of the lost context: smeared ground until a reload. Each loss and return is counted on the device
  (`hakuba:context-losses` in localStorage, and a console warning); nothing is sent, so a rate over all visitors is
  not known. More `lost` than `restored` is a map that stayed black.
- The home panel steps back for the table: its low state on a phone, a small card with "Show all of today" from 768 px.
- **3D or not**: `hakuba:table-look` in localStorage. `full` and `flat` are the person's choice (the layers panel's
  "3D"); `slow` is the frame guard's, and lasts one day. The guard times the frames of the map's own moves, a
  second at a time. A second with no frame under 200 ms, or a whole move that slow on average, flattens the table to
  the shaded 2D map at once. A typical frame over 50 ms does so the second time in a row: on an iPhone 12 a resort
  loads as the flight lands and stalls that second, and the next one is on time (measured 2026-12-29). That stall can
  be a few pauses of 143 to 466 ms, so a typical frame over 200 ms is not enough to call a device hopeless.
- After one slow sample the map keeps drawing for a second sample even if the camera stops before the light changes.
  A drag or leaving the page interrupts the check.
- The entry plays once per browser. Reduced motion never plays it and jumps instead of flying.

## T3: the projections

Picked in the layers panel, on the table only. The number on each resort's label becomes the projected one.

| Projection | Reads | Draws |
|---|---|---|
| New snow | `newSnowCm` of `/api/snow/resorts`: the resort's report, else a model's estimate marked "est." | A glow over each resort's own runs, five steps, brighter with more snow; the dimmest grey when there is no number |
| Lifts | Hakuba snow report, lifts.records | Match resort and line ID. Running glows, stopped dims, unknown stays neutral. The server sets validUntil only for verified cycles. Both maps expire cached states at that deadline or JST midnight. Labels retain the reported fraction. |
| Shuttles | `/api/bus/map`, `/api/bus/runs` | A light with its line's name where the timetable puts each bus now. Nobody publishes real positions, and the card says these are not GPS, how many are on the table, or when the next sets out. Until the day's runs are known, lights along the roads that say only which way the lines go. Off while the map flies by itself: measuring the roads for each frame made an iPhone drop the table (2026-12-29) |
| Sunlight | `sun` in each hour of `/api/snow/ski-days` | Slopes lit from the sun's direction, the ridges' shadows over the valley (T7), and a button that plays 24 hours. A clear sky is assumed, and a slow device draws no shadows of the ridges; the card says both |

- On a phone the table turns side-on (−74°) while a projection is up, because up the valley the slopes are under the
  labels, and back when it is closed.
- The sun's position is worked out by the API (`services/api/src/hakuba_api/snow/ski_day.py`), so the page draws a contract
  value. It covers the 24 hours the forecast has.
- MapLibre keeps what it drew onto the terrain until a tile, the zoom or the set of visible layers changes: a paint
  change alone shows nothing. `apps/web/src/components/map/ProjectionLayers.tsx` flips the style's empty `table-redraw` layer for the length of a
  fade.

## T4: the modes

- (Changed in T9: the bare link has no start.) A start without a destination is a trip too, so someone with "My hotel" saved, which is the start on every visit,
  opens on the field map with the resorts ranked from there. The table is one tap away.
- `?view=table|field` is written only when it was picked by hand; without it a plan is on the table and a trip on the
  field map. The next change between the two forgets the pick.
- **Back to the whole valley** (physical tests, 2026-12-23): the Table button and removing the destination both show the
  whole valley, closing any card, on the flat look too. Before, the button kept the route's zoom, and a removed
  destination left its start alone on the field map. The start stays; the next destination opens the field map again.
- **When the table gives way to the flat map** (production, 2026-12-29; a slow device, or the 3D button) with nothing picked
  and the camera not moved by hand, the flat map is framed anew, as a reload shows it. Before, it kept the room the table
  leaves for its panels: "ホテル" was then asked from 9 km south of the village on a phone.
- A resort's card, however it was opened, takes the table to that resort's **region** (the owner, 2026-12-22). "Go
  here" is the choice that opens the field map. Navigation is always on the field map.
- A region (`lib/region.ts`) is worked out from the data, never set per resort: the extent of the resort's own runs and
  lifts with their heights, seen facing the way its runs climb, no closer than zoom 14.7 because the heights are 30 m
  apart. Its lines are wider and carry their names, the others' step back, and hotels are left to the field map.
- `?area=<resort id>` is the region in the link, and opens its card too. Closing the card keeps the region; "Whole
  valley" or the browser's Back leaves it. A run's card in it frames the run, a dropped pin is centred, until closed.
- A picked run or lift is framed like a region, by its heights, seen the way you were looking and no closer than zoom
  16. Its resort's other lines fade to 45% and the rest to 20%, and its card is the table's dark glass.
- Reduced motion jumps there, and the frame guard times that flight like any other. On the flat look a region is the
  same frame from above, with the same link and way back. Someone with "My hotel" gets regions on the table as well.

## T5: the checks

- `apps/web/e2e/table.spec.ts` (behaviour, on the Mac's GPU), `apps/web/e2e/table-slow.spec.ts` (the guard, with WebGL
  drawn on the CPU) and `apps/web/e2e/table-look.spec.ts` (baselines).
- `apps/web/e2e/table-context.spec.ts` and `apps/web/e2e/table-phone.spec.ts` lose the context with
  `WEBGL_lose_context`, on a desktop and an emulated iPhone, and compare the ground before and after. They run in CI,
  drawn on the CPU: a real GPU's reset and Safari are not covered.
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
- **What is decoration**: the shafts, the dust and the lamp of the room. The side light has been the hour's sun since T7;
  under the snow, lift and shuttle projections it dims, so that their colours still match the legend. Dust rises.
  White snow falls only under the new-snow projection, over resorts with a number, more of it with more snow.
- **It answers.** A warm lamp follows the mouse or a pressed finger and brings out finer contours; a tap, or picking a
  resort, sends a ring of light over the ground; a resort's beam brightens under its label.
- **Close up** on a resort the shade, haze and beams step back, because the names of runs lie under them.
- **Entry**: it waits for the map's first rest, so it never slows the entry flight, and then builds the model.
- **Battery and slow devices**: 30 frames a second on a still map, with the map's own frames on a moving one, at rest after
  30 s without a touch. Late frames first cost it most of its pixels, haze, shafts and reflection, then all of it
  (`apps/web/src/lib/table-light/pace.ts`); the frame guard of T2 judges anew after each step, and
  has the map draw for about a second if the flight is over by then. The browser only queues what is drawn, so a slow
  device looks quick until the page stops for many seconds: one frame at a time is therefore watched with a WebGL fence.
  Over 100 ms (an M1 needed at most 68), nothing more is drawn until the queue is empty, and the wait counts as a late
  frame. The redraws of the ground during a projection's fade wait in the same way. Reduced motion gets one still picture. If a map redraw arrives while the graphics are behind, the light catches up even without another touch and then sleeps. Without WebGL2 or the file the table stands as in T2.
- Tests: `apps/web/tests/table-light.test.ts` (arithmetic), `apps/web/tests/table-light-guard.test.ts` (light pacing
  with the frame guard), `apps/web/e2e/table-light.spec.ts` (behaviour), and the baselines of T5.

## T7: now

What the table should feel like: a window on the valley this hour, with nothing in front of it.

**The hour, on the model** (`apps/web/src/lib/table-light/now.ts` turns the API's numbers into light)

| Shows | Reads | Draws |
|---|---|---|
| Sun | `sun` of `/api/snow/ski-days`, which is for the middle of each hour: a curve through three hours, on 23 December at most 0.3° (height) and 0.5° (direction) off the almanac | The key light and the ridges' shadows, from its true direction and height; its colour is what the air leaves of white light (Rayleigh scattering over Kasten and Young's air mass), so redder when low; cold and dim below the horizon. Without this hour in the data, T6's lamp |
| Sky | `weatherCode` of `/api/weather` | The larger the share of resorts with a cloudy, wet or snowy hour, the softer the shadows and the thicker the haze |
| Snow, rain | the same, for each resort | Flakes or drops over that resort only, drifting with its wind |
| Wind | `windSpeedMs`, `windDirDeg` | Ribbons of air over the ground, faster with speed, 300 times as fast as real. At the resorts the wind is the forecast's; between them it is worked out (below). Calm air has none |
| Open | `isOpen` | A closed resort's beam is out |

- **The wind between the resorts** (`apps/web/src/lib/table-light/wind.ts`): the forecasts are spread by distance, then
  corrected as little as possible so that no air is made or lost over the ground (a mass-consistent model, the kind
  the US Forest Service's WindNinja runs). So it speeds up over ridges and turns towards passes. It knows no heat, no
  eddies and no time: a picture of the forecast, not a second forecast. The card says it is worked out.
- **Shadows** are marched on the graphics card from the height file (`SHADOW` in `shaders.ts`) each time the sun
  moves 0.12°, so an hour picked by hand sweeps them over the valley. When the model has been built the light goes
  from sunrise to now; with reduced motion it stands at now.
- **Weather is a forecast for this hour**, not a measurement: that is what the API has (`fcst_v2` of Weathernews), and
  the card says so. Lift counts are reported. A weather answer older than 90 minutes draws no weather at all.
- The observed rain radar the API also names is not drawn: its tiles are another company's pictures.
- A projection still shows one thing: under snow, lifts, shuttles and sunlight there is no wind, sky or weather.
- "Weather" is a fifth projection: each label shows its summit's temperature, and the card the range of wind.

**The line** (`apps/web/src/components/TableNow.tsx`): the clock, the sky and the sun's height, then three buttons with the
valley's temperature and wind, its lifts running and its most new snow. Each opens its projection, whose card has the
source and time. A number whose oldest part is over 90 minutes old is dimmed, as on the labels.

**The panels fold away** (`data-immersed` on `main`), so that the model has the whole screen:

- Pressing the table's button, or moving the model by hand, folds the header, the sheet and the guide's button away. A
  finger's tap on bare ground does the same (a mouse click there still drops a pin). No tap brings them back.
- What stays: the map's buttons in dark glass, the line, and "Search · Today", which brings both panels back.
  Escape does too.
- ~~Opening the app does not fold them.~~ Since T9 it opens folded. Nothing folds by itself after a while, because
  that would take the page from someone reading it.
- The button frames the valley anew in the larger room. A hand's own move is never followed by one of the camera's.
- With the screen to itself the model is framed larger: the hills to the east may run out of it, the resorts may not.
  T10 says how.
- A folded panel is out of the tab order, and focus that was in it goes to "Search · Today".
- On a phone the line shows only while the panels are folded: beside the home sheet there is no room for it.
- Any other work (a search result other than a resort, a trip, the saved list, the flat map) unfolds them. (T9: closing a trip folds them again.)
- Data is asked for again every ten minutes while the page is in view.

Tests: `apps/web/tests/table-now.test.ts`, `apps/web/tests/table-wind.test.ts`,
`apps/web/tests/TableNow.test.tsx`, `apps/web/e2e/table-now.spec.ts`.

## T8: the hologram

The owner's reference is a film's holographic command table. We take its techniques, not its pictures, words or names:
everything is drawn by our own shaders from the valley's data (`apps/web/src/lib/table-light/print.ts`, `shaders.ts`).

| On the table | What it says | Reads |
|---|---|---|
| Ground | Forest green below the snow line, ice above it, woven of lines that keep their distance on the screen | The height file |
| The scan: violet, blue, green, yellow | Height, 500 to 3000 m. Its front runs over the valley in 11 s when the model stands, and again every 26 s | The height file; the post at the table's north-east corner is its scale, as tall as the heights it names |
| Ring above | A compass: true bearings, a tick every 10°, figures every 30°, north the brightest | Nothing: it turns with the table |
| Amber line and disc | The sun's way over the next 24 hours, a mark for each hour, and where it is now | `hours[].sun` of `/api/snow/ski-days` |
| Column beside a resort | Its reported depth, a block for each 10 cm; dimmed over 90 minutes old; none without a report | The number on its label |
| Print on the glass | What the model is made from and how much taller it is drawn | T1, T2 |

- **Decoration**: the light running round the ring, the projectors' lenses and beams in the rim, the drift of the lines.
- **Colour**: cyan and ice for the table and its words. Amber is for the sun and the picked resort alone.
- **Labels** have no frame: the name and number stand in the air, on just enough dark to be read over snow.
- **Night**: the ground keeps only its own faint glow, and the light on it is T7's cold lamp; a low sun reddens it.
- **Projections come first**: under any but "Weather" and "Sunlight" the scan and its scale go, and the
  ground steps back. Under every projection the columns go, because the label's number is then another one.
- **Close up**, and round each resort in the whole view, the ground's colour steps back, so that the runs can be read.
- Reduced motion has the scan standing half way. A slow device loses all of it with the light (T6).
- Dropped: a plane to slice the model with (we have no data from under the ground), and point clouds.

Tests: `apps/web/tests/table-print.test.ts` and the baselines of T5.

## T9: the table first

The owner, 2026-12-23: the app opens on the table with no panel at all, and not at `?mode=walk`.

**Opening**
- `/` is the table alone: the model, the map's buttons, the line and "Search · Today". The first paint has no panel
  either, so none flashes by. The same for everyone, also with "My hotel" saved.
- The address stays `/`. `mode` is written only once there is a start, a destination or a stop, or for Bus. An old
  `?mode=walk` opens the table and becomes `/`. A trip's link opens on its trip, as before.
- "My hotel" is the start of a trip, not of a visit: it is filled in when a destination is chosen with no start. Where
  the user is comes first, if that is in the valley and they came by the resort's page. A start filled in like this
  goes with the trip: Back, or closing the trip, is the table alone again. A trip to "My hotel" itself doesn't start there.
- "Set as My hotel" is a button on a place's card, a pin's and a resort's (on a phone, on its full page). "Plan route"
  fills it in too. With none saved From stays empty, and "Use my location" stands under it: no start is made up.
- A device with the flat map (its owner's choice, or too slow for 3D) has no table to show alone, and keeps the panels.

**What the panel is for.** It answers two questions, so each thing in it has to change one of the answers.

| Question | Kept | Dropped, and why |
|---|---|---|
| When does the bus go? | The next one, and "All buses" for the board | The two after it (on the board); the chips "Next bus", "Food nearby", "Ski today" and "My hotel" (each a second way to something already on the screen) |
| Where to ski today? | Depth as on the resort's label, new snow, lifts running, the ride | The sort and filters: all ten resorts take the Hakuba Valley pass, five of ten don't say whether they have night skiing, and nobody walks to most of them. The three-day bars and walking time are on the resort's page and in a trip |

- Deepest first. A closed resort, or one with no lift running, is last and says so: on a day with no new snow the old
  order was in truth "nearest", with a closed resort second. The Walk tab of a trip keeps the ranking and its filters.
- Picking a resort, in the list or through search, folds the panel away, so that it is seen on the table and not under a list.
- Over the table the panels are its own dark glass (`data-glass` on `main`), by the tokens they are drawn with.
- When the panel comes, the model is framed for the room it leaves. A phone's half sheet hides the button for north
  (the ring is a compass) and the resorts' labels (the list has them all, with the same numbers).
- The language is on the foot of the layers panel while the table's glass is on (T11).

Tests: `apps/web/e2e/table-first.spec.ts`, `apps/web/tests/SnowToday.test.tsx`, `apps/web/tests/MapShell.test.tsx`,
`apps/web/tests/use-trip.test.ts`, `apps/web/tests/url-state.test.ts`.

## T10: edge to edge

The owner, 2026-12-23: the table fills the screen completely, past the bounds of a web app.

**Done** means that at every shape of window below, with the panels folded, the mountains run from the left edge to
the right, no label lies over another, a button or the line, and none is cut off. (A desktop window dragged very low
and wide, such as 1600 × 500, may show the table at its left.)

| Window | How the model stands (`apps/web/src/lib/table.ts`) |
|---|---|
| Upright phone or tablet | Seen up the valley (5°), so that the ten resorts climb the screen one above the other and the Alps are its left side. Height to spare is sky: under the model there would be bare table |
| Desktop, tablet on its side | From the east (−72°), the resorts from edge to edge |
| Phone on its side: under 480 px high, however wide | Further round (−84°, or −76° under 320 px), which takes the model's cut south edge out of the frame. The line is one row at the bottom edge |

- A phone on its side is told by its **height**. The new iPhones are 844 to 956 px wide there, which `md` (768 px) takes
  for a desk: until T10 their labels lay over one another and the line over the model.
- **Safe areas.** The model runs on under the camera island. Buttons, the line and the resorts' names do not.
- **Home screen.** Opened from there the app has the whole display: the sky is under the clock, the table under the home
  indicator. A Safari tab cannot draw under Safari's own bars (measured on iOS 27.3), so there they are the room's black.
- **The light comes back.** Loading, or turning the phone, makes any device late for a moment, and the light then left
  for good. Now frames in the 0.6 s after a turn don't count, and when the light has given way it looks up to three
  times, 4 s apart, whether frames are on time again. If they are it returns once per projection. Changing the projection starts a fresh bounded check when the light has given way. A slow device stays without it.
- **Labels** no longer fade behind a ridge: a name half gone reads as a fault. A small upright phone keeps more sky
  for them.

Dropped: a button for the browser's full screen (an iPhone has none for a page), and drawing under Safari's bars by
scrolling the page (its bars take their colour from the page and show no drawing).

Tests: `apps/web/e2e/full-bleed.spec.ts`, `apps/web/tests/table.test.ts`.

## T11: the layers sheet

The owner, 2026-12-26: build the first proposal of the Outmap study. With bus lines on, the layers pop-up pushed the
language button below its own fold: at 390 × 664 none of it showed.

| Window | The layers panel |
|---|---|
| Upright phone (under 768 px wide, from 480 px high) | A sheet on the bottom edge. It stops short of the strip it was opened from, and the model stays in view above it |
| Any other | A pop-up beside the button, as before |

- Three groups: **On the table** (the projections, on the table only), **On the map** (bus lines, lift lines, cams) and
  **Map look** (3D, Alpine, Relief, Sport).
- Only the groups scroll. **Close** and the language are on a foot that does not, at every width
  (SPEC-web-app v1.39, 4).
- The button carries the number of layers that are on: bus lines, cams and a projection. Lift lines are on from the
  start and are not counted; with them off and nothing else on, the button has a dot.
- A projection closes the panel, for its legend card. A switch leaves it open. Escape, Back, a tap on the map and a
  search close it, and Escape closes it before a card or the folded panels.
- The colours stay T8's cyan and ice (the owner, 2026-12-26).

Not done: moving the button strip itself to the lower right while the panels are folded. It is a separate decision.

Tests: `apps/web/e2e/layers-sheet.spec.ts`.

## T12: the snow to come, and one press between layers

Reviewed on the owner's iPhone, 2026-12-29: the table showed only the past 24 hours, ten labels had to be compared by
eye, and one layer had to be closed to open another.

- **Layer tabs** on the legend card: a press changes the layer, and the card stays. Close is beside them. The tabs
  and the days are the last rows: the card grows upward, and on the iPhone a day moved from under the finger.
- **Coming days** for new snow: the past 24 hours, or one of up to three ski days whose daytime isn't over. A day is its
  night and its daytime added **within one forecast**; the lowest and highest forecast are then the range
  (`apps/web/src/lib/snow-ahead.ts`). Labels show the range, and the colour is its middle.
  Where the forecasts agree or only one is left, the number is marked "est.", as a model's snow is elsewhere.
- **Today** is its daytime alone, and the note says so, once its night is over, and before that when more forecasts cover that than the
  whole day. Weathernews keeps no hours that are over: on 2026-12-29 the whole day left one forecast, 6 cm for a resort
  Weathernews gave 21 cm in the daytime. The evening before, the day stays whole: tonight's snow matters most.
  Of a night or daytime under way only the hours still to come count, as on a resort's card, and the note says from when.
- **The same forecasts for every resort.** Only sources that cover all resorts are used; if none does, the one that covers
  most. A resort with one forecast fewer would otherwise rank by who forecast it.
- **The three with the most**, each a press from its card. The past 24 hours rank reports alone once there is one, so an
  estimate never beats a report. Coming days rank by the middle of the range. Under 1 cm nothing is ranked.

Tests: `apps/web/tests/snow-ahead.test.ts`, `apps/web/tests/ProjectionLegend.test.tsx`,
`apps/web/e2e/four-maps-phone.spec.ts`.
