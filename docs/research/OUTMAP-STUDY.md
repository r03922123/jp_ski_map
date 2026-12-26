# Outmap study: what to adopt

Research and proposal only, 2026-12-26. Nothing in the app changes with this document. The owner picks from the
[mapping table](#2-mapping-table) and the [top 5](#3-top-5-proposals) what becomes a build round.

## In short

- Of 62 Outmap patterns, **3 Adopt, 17 Adapt, 42 Skip**. 14 of the 42 skips are things we already have.
- The five to build, in order: a **layers sheet** (it also fixes the hidden language button), a **"Saved for offline"
  page**, **sun on the runs**, a **spot card**, and **steep and flat stretches on the runs**.
- None of the five needs new terrain data. Only the spot card's optional weather needs a new upstream request.
- Outmap is built for touring off the lifts. Most of what makes it strong there (avalanche layers, route drawing,
  recording, satellite imagery) does not serve someone choosing a resort and a bus.

**Three things in the brief that differ from what was found**

1. **The table is not amber today.** The brief calls it a "warm amber hologram". On `main` it is cyan and ice, and
   [SPEC-hakuba-table T8](../specs/SPEC-hakuba-table.md) keeps amber "for the sun and the picked resort alone". The
   proposals follow the spec. If amber is the new decision, the spec needs changing first.
2. **We already have webcams.** `data/resorts.json` links cameras for nine of the ten resorts (none for Jigatake), with a
   map layer and a card. What is missing is where each camera stands: all of a resort's cameras share one pin.
3. **A Hakuba avalanche bulletin exists**, from the Japan Avalanche Network, and
   [Outmap lists Hakuba][avalanche] among its regions. It stays out of scope here, for the reason in [section 5](#5-what-we-deliberately-do-not-take).

## How this was checked

- **Read:** both store listings, Outmap's feature pages, Academy tutorials and help centre, and BEYOND's comparison.
  `www.outmap.com`, the address in the brief, is a parked hosting page. The real site is
  [outmap.pro](https://outmap.pro/) and the help centre is [help.outmap.pro](https://help.outmap.pro/).
- **Not used:** the app itself. Outmap Web asks for a login, and no account was made. So everything here is what Outmap
  *says or pictures*. How it feels, its motion, its empty states and its errors are unknown.
- **BEYOND is a competitor** and says so. It is cited only where Outmap's own pages are silent.
- **Marks:** `Pro` means behind the paywall. `†` means **listing-only, behaviour unverified**: a paid feature, or one
  that a page names without describing.
- **Our side:** `main` at `50f8c86` on a local dev server, in Chromium emulating a phone. Not a physical phone.

## 1. Feature inventory

### Terrain and layers

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| T1 | 3D terrain | The topographic map or satellite imagery stands up in 3D, free, on phone and web | [3D maps][3d] |
| T2 | Slope angle | Ground coloured in steps from 10° to over 60°, with a scale card on the map | [Slope angle][slope] |
| T3 | Aspect | Each direction a slope faces has a colour; a compass in the corner is the legend | [Aspect][aspect] |
| T4 | Avalanche risk | Slope angle regrouped into a few bands, red for 34° to 45°; its page says it knows only steepness | [Avalanche risk][risk] |
| T5 | Flat areas | Low-angle ground lit in one bright colour, everything else left as it was | [Flat areas][flat] |
| T6 | Elevation bands | The map coloured by height, with a scale at the bottom left | [Elevation bands][bands] |
| T7 | Sun and shade at a chosen time `Pro †` | A date within a month of today and a slider over the day, its daylight hours marked | [Terrain shade][shade] |
| T8 | Hours of sun in a day `Pro †` | A layer estimating how much sun each slope gets in a day | [Aspect map][aspectmap] |
| T9 | Custom terrain filter `Pro †` | Height, steepness and direction set together; only ground matching all three is lit | [Custom terrain][custom] |
| T10 | Basemap choice | Terrain, satellite, or one that changes to satellite when tilted or zoomed in | [Basemaps][basemaps] |
| T11 | Satellite and winter imagery `Pro †` | Five sources; the winter one is in beta and covers Japan | [Satellite][sat] |
| T12 | Contours over imagery | A switch that draws height lines over satellite pictures | [Basemaps][basemaps] |
| T13 | ATES terrain ratings | Simple, challenging or complex, where rated: Canada and the central Pyrenees | [Ski app page][ski] |

### Camera and navigation

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| C1 | 3D button and tilt | One button tilts the map; two fingers tilt, twist and pinch | [Map controls][controls] |
| C2 | North button | A compass that turns the map back to north; a setting can lock north in 2D | [Map controls][controls], [Settings][settings] |
| C3 | Locate, then heading | One tap centres on you; a double tap turns the map the way the phone points | [Map controls][controls] |
| C4 | Fly Over | The camera follows a route through the terrain, free `†` | [Ski app page][ski] |
| C5 | Orbit Around | The camera circles a route or a point, free `†` | [Ski app page][ski] |

### Pointer and measurement

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| P1 | Pointer | A ring fixed at the screen's centre; a bar at the bottom gives the height under it, and the climb and distance from you | [Ski app page][ski], [App Store][apple] screenshots |
| P2 | "To you" line | A place's panel opens with its height, then height difference, distance and bearing from you | [Scout an objective][scout] |
| P3 | Sun and moon times | Sunrise, sunset, first and last light, moon, for any place | [Scout an objective][scout] |
| P4 | Point-to-point distance | Hold on the map, start a route, read the distance to a second point | [Help 92][h92] |
| P5 | Plot an area | Tap corners; side lengths, area and perimeter update as you draw | [Plot an area][area] |

### Routes

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| R1 | Route drawing | Lines snap to trails or go straight, with undo; climb, drop, steepness and distance update live | [Scout an objective][scout] |
| R2 | Route profile and stats | Height profile above a row of climb, drop, slope and distance | [App Store][apple] screenshots |
| R3 | Travel time with a pace | Total time split into moving and breaks; slower, standard or faster | [Route breakdown][route] |
| R4 | Route aspect diagram | A small compass filled in the directions the route's slopes face | [Route breakdown][route] |
| R5 | Run steepness on tap | Tapping a resort run shows how steep it is along its length | [Ski layer][skilayer] |
| R6 | GPX, KML and GeoJSON | Import and export; Outmap's pages disagree on whether single files are free | [App Store][apple], [3D maps][3d] |
| R7 | Track recording | Records in the background, with time, speed and climb | [Google Play][play] |
| R8 | Touring routes | From OpenStreetMap, Skitourenguru and the community | [Google Play][play] |
| R9 | Waypoints | A named pin with an icon, a colour, photos, notes and a list | [Waypoints][waypoint] |

### Explore and content

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| E1 | Activity choice | A top-right button picks which activities the map shows, with a count on it | [Ski layer][skilayer] |
| E2 | Resort runs and lifts | Every lift and run on the same terrain | [Ski layer][skilayer] |
| E3 | Explore surface `†` | Nearby routes, photos, weather and forecast shortcuts in one place | [Google Play][play] |
| E4 | Webcams on the map `†` | Named as new this season; not described further | [App Store][apple] |
| E5 | Community reports | Shared routes and photos, and dated condition reports pinned where they apply | [Community map][community] |
| E6 | Heatmaps | Where people have recorded activity | [Google Play][play] |
| E7 | Guidebooks | Curated route collections that open on the map | [Ski app page][ski] |
| E8 | AI place descriptions `Pro †` | A written overview of a marked place, labelled as AI | [Scout an objective][scout] |
| E9 | Share by link | A route or place sent as a link | [Google Play][play] |
| E10 | Library, sync and shared lists | An account keeps everything on all devices; lists can be shared with view or add rights | [Shared lists][lists] |
| E11 | Closures and road status | Canada only: Whistler, Rogers Pass, British Columbia and Alberta roads | [App Store][apple] |

### Weather and snow

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| W1 | Weather for any point | Now, the next 36 hours by hour, and up to 16 days, for the exact spot; the source is named | [Scout an objective][scout] |
| W2 | Freezing level against the spot | A chart of the freezing level with a line at the place's own height | [Scout an objective][scout] |
| W3 | Snow and rain totals layer `†` | Recent and forecast totals drawn on the map | [BEYOND][beyond] only |
| W4 | Avalanche forecast | Regions coloured by danger; tap one for its bulletin | [Avalanche map][avalanche] |

### Offline

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| O1 | Download by box `Pro †` | Move the map under a square, then name and save it | [Offline maps][offline] |
| O2 | Download along a route `Pro †` | A strip of 500 m, 1 km or 2 km each side | [Offline maps][offline] |
| O3 | Choose what to save `Pro †` | Map type and terrain layers, each choice with an estimated size | [Offline maps][offline] |
| O4 | Offline tab `Pro †` | Each saved map with size and last update; rename, delete, check, resume | [Offline maps][offline] |
| O5 | Saved or live, said plainly | The tutorial says the map and layers are kept, while weather and forecasts need a connection | [Offline maps][offline] |
| O6 | Safe updates `Pro †` | Files are checked before use; the old map stays until the new one is ready | [Offline blog][offlineblog] |

### Panels and mobile UX

| # | Pattern | How Outmap presents it | Source |
|---|---|---|---|
| M1 | Layers menu in tabs | Named groups such as Terrain, Overlays and Offline, instead of one long list | [Slope angle][slope], [3D maps][3d], [Offline maps][offline] |
| M2 | Count of active layers | A small number on the tab says how many terrain layers are on | [Slope angle][slope] |
| M3 | Legend on the map | Turning a layer on puts its scale on the map, with an info button | [Avalanche risk][risk] |
| M4 | Opacity slider | One slider fades the terrain layers | [Slope angle][slope] |
| M5 | Place panel from the bottom | Slides up with name and key numbers first; drag for more; actions in a row at its foot | [Scout an objective][scout], [App Store][apple] screenshots |
| M6 | Map buttons low on the right | 3D, locate, layers and plus are stacked in the lower right; only the compass is at the top | [App Store][apple] screenshots |
| M7 | Bottom tab bar | Map, library, explore, navigation and profile | [App Store][apple] screenshots |
| M8 | Plus button | One button to add a waypoint, plot an area or download a map | [Waypoints][waypoint], [Help 57][h57] |
| M9 | Preferences | Units, coordinate format, keep the screen awake, pin clustering | [Settings][settings] |

## 2. Mapping table

**Adopt** takes the pattern as it is. **Adapt** says what changes. **Skip** marked *Have it* means we already do this.

| # | Outmap pattern | Our surface | Verdict | Why, and what changes |
|---|---|---|---|---|
| T1 | 3D terrain | Global and regional Table | Skip | *Have it.* The Table is the first screen |
| T2 | Slope angle | Regional Table, run card | **Adapt** | Colour **the runs only**, from the height profiles we ship. Colouring open ground would read as advice on where to go off-piste ([proposal 5](#5-steep-and-flat-stretches-on-the-runs)) |
| T3 | Aspect | Run card | **Adapt** | A phrase on the card ("faces north-east"), no layer. A skier wants to know about sun, which T7 answers directly |
| T4 | Avalanche risk | – | Skip | Out of scope; steepness alone is easily taken for a safety rating |
| T5 | Flat areas | Regional Table, run card | **Adapt** | Flat stretches **on runs**, where a snowboarder has to unstrap; not flat ground for camps (proposal 5) |
| T6 | Elevation bands | Global Table | Skip | *Have it.* The height scan with its scale, and contours every 200 m |
| T7 | Sun at a chosen time | Regional Table, resort card | **Adapt** | We have the Sunlight projection for 24 hours. Change: turn the picture into an answer for each resort and run ([proposal 3](#3-sun-on-the-runs)) |
| T8 | Hours of sun | Resort card, Today list | **Adapt** | "Last sun on the runs" as one time for each resort, not a heat layer (proposal 3) |
| T9 | Custom filter | – | Skip | A touring tool: resort skiers choose runs, not ground |
| T10 | Basemap choice | Layers panel | Skip | *Have it.* Three map looks; imagery is T11 |
| T11 | Satellite and winter imagery | – | Skip | We have no licensed imagery. It would need a paid source such as Maxar or Mapbox, and a far larger offline pack |
| T12 | Contours over imagery | Global Table | Skip | *Have it.* Contours are on the Table; there is no imagery to draw them over |
| T13 | ATES ratings | – | Skip | Out of scope, and Outmap lists none for Japan |
| C1 | 3D button and tilt | Table and Field | Skip | *Have it.* Table/Field button and the same gestures |
| C2 | North button | Table and Field | Skip | *Have it.* A compass button, and the ring of true bearings on the Table |
| C3 | Locate, then heading | Field | **Adapt** | Field only: a second tap turns the map to face your way, for finding the stop. Needs iPhone's motion permission, so it must be asked for on that tap |
| C4 | Fly Over | Regional Table | **Adapt** | One picked **run**, top to bottom, once, on request; stops at a touch; reduced motion shows the still frame. Not for bus or walking routes, which are flat |
| C5 | Orbit Around | – | Skip | Redraws the terrain without end, which T2 forbids at rest. A hand can turn the model |
| P1 | Pointer | Table and Field | **Adapt** | No permanent ring: it would sit on labels and runs. The height appears on the card of a spot you pick ([proposal 4](#4-the-spot-card)) |
| P2 | "To you" line | Spot card, resort card | **Adapt** | Distance and climb from you, or from "My hotel" if you are elsewhere; the bearing is dropped (proposal 4) |
| P3 | Sun and moon times | – | Skip | For dawn starts and nights out. Sun on the runs is the useful part |
| P4 | Point-to-point distance | – | Skip | Straight-line distance misleads a walker; our walking routes give the real one |
| P5 | Plot an area | – | Skip | Nothing in a resort day needs an area measured |
| R1 | Route drawing | – | Skip | Touring. Our routes go from a start to a place on real roads and paths |
| R2 | Route profile and stats | Route panel | **Adapt** | Climb and drop of the **walk to the stop or lift**, one line, no chart. The heights come from our terrain file, because our routing tiles are built without elevation |
| R3 | Travel time with a pace | Route panel | **Adapt** | One switch, "carrying skis", that slows the walk and so the bus you can reach. The slower speed must be measured first, not guessed |
| R4 | Route aspect diagram | – | Skip | T3's phrase says it in less room |
| R5 | Run steepness on tap | Run card | Skip | *Have it.* Height profile coloured by slope |
| R6 | GPX, KML and GeoJSON | – | Skip | Out of scope |
| R7 | Track recording | – | Skip | Decided: we never record a track |
| R8 | Touring routes | – | Skip | Out of scope |
| R9 | Waypoints | Saved places | Skip | *Have it.* Saved places, lists and "My hotel", without photos or notes |
| E1 | Activity choice | – | Skip | We have one activity |
| E2 | Resort runs and lifts | All three stages | Skip | *Have it.* 217 runs and 92 lifts, by Japanese difficulty colours |
| E3 | Explore surface | Search, Today list | Skip | *Have it.* The village categories in Field, and Today's snow |
| E4 | Webcams on the map | Regional Table | **Adapt** | Cameras exist as one pin per resort. Change: put each at its own place on the slope. Needs positions we don't have, to be read from the operators' pages |
| E5 | Community reports | – | Skip | Needs accounts and moderation; the resort's report is our source |
| E6 | Heatmaps | – | Skip | Needs recorded tracks, which we never collect |
| E7 | Guidebooks | – | Skip | Touring content |
| E8 | AI place descriptions | – | Skip | Adds unsourced text beside sourced numbers; Ask Maps already covers questions with citations |
| E9 | Share by link | Every surface | Skip | *Have it.* The address holds the stage, resort, trip and meeting |
| E10 | Library, sync, shared lists | – | Skip | Accounts are out of scope; our lists stay on the device and share by link |
| E11 | Closures and road status | – | Skip | Canada only. Our equivalent, lift status, is on the Table |
| W1 | Weather for any point | Spot card | **Adapt** | Only the next hours, only as "Model estimate", never above a resort's report (proposal 4, second step) |
| W2 | Freezing level | Resort card | **Adapt** | A 0 °C line across the resort's height profile: "rain below, snow above". Open-Meteo offers the value, but we don't request it and haven't checked it for Hakuba; labelled as model |
| W3 | Snow and rain totals layer | Global Table | Skip | *Have it.* The New snow projection, by resort, with its source |
| W4 | Avalanche forecast | – | Skip | Out of scope. It would need the Japan Avalanche Network's bulletin and its permission |
| O1 | Download by box | – | Skip | The valley is one fixed block: there is no area to choose |
| O2 | Download along a route | – | Skip | As O1; the whole valley is already small |
| O3 | Choose what to save | – | Skip | One pack for all. The size is still shown, as part of O4 |
| O4 | Offline tab | Layers sheet | **Adapt** | One pack instead of a list of maps: what is in it, its size, its date, and one button ([proposal 2](#2-saved-for-offline)) |
| O5 | Saved or live, said plainly | Layers sheet, offline strip | **Adopt** | As it is: two short lists, "Works offline" and "Needs a connection" (proposal 2) |
| O6 | Safe updates | Service worker | **Adopt** | Half done: whole files are checked. Take the rest: keep the old pack until the new one is complete (proposal 2) |
| M1 | Layers menu in tabs | Layers panel, all stages | **Adapt** | A bottom sheet on phones with three short groups instead of tabs, because we have ten switches, not thirty ([proposal 1](#1-the-layers-sheet)) |
| M2 | Count of active layers | Layers button | **Adopt** | A number replaces today's blue dot, which doesn't say how much is on (proposal 1) |
| M3 | Legend on the map | Global Table | Skip | *Have it.* Every projection has a card with its scale, source and time |
| M4 | Opacity slider | – | Skip | One projection at a time, tuned to its ground; a slider would be a setting nobody needs |
| M5 | Place panel from the bottom | Resort card, spot card | Skip | *Have it.* Half sheet, drag for more, actions at the foot |
| M6 | Map buttons low on the right | Table, Field | **Adapt** | Move the strip to the lower right **while the panels are folded**; with a sheet up there is no room (proposal 1, second step) |
| M7 | Bottom tab bar | – | Skip | Takes a permanent strip off a full-screen model; "Search · Today" does the job |
| M8 | Plus button | – | Skip | We have nothing to create but a pin, which a long press drops |
| M9 | Preferences | Navigation | Skip | Metric only, no coordinate formats. The screen already stays awake while navigating |

**Counts: 3 Adopt, 17 Adapt, 42 Skip** (14 of them *Have it*).

## 3. Top 5 proposals

| | Proposal | Rows | New data | Offline pack | Extends |
|---|---|---|---|---|---|
| 1 | The layers sheet | M1, M2, M6 | None | 0 | SPEC-hakuba-table, SPEC-maps-ios-ux |
| 2 | Saved for offline | O4, O5, O6 | None | +0.25 MB for runs and lifts; street map not yet known | SPEC-web-app, SPEC-hakuba-table T1 |
| 3 | Sun on the runs | T3, T7, T8 | Worked out from the terrain we have | About +0.1 MB | SPEC-hakuba-table T3, SPEC-snow-presentation |
| 4 | The spot card | P1, P2, W1 | None; its weather step is a new request | 0 | SPEC-web-app, SPEC-hakuba-table |
| 5 | Steep and flat stretches | T2, T5 | None | 0 | SPEC-ski-runs |

Build 1 first: 2, 3 and 5 each add something to the layers panel, which is already full. [PR 261](https://github.com/r03922123/jp_ski_map/pull/261)
changes the snow labels on the same cards, so it should land before 3.

### What the 30 m terrain can carry

Measured for this study on `apps/web/public/map/hakuba-dem-v1.pmtiles` and `data/ski_lines.json`, over 208 runs and 6,315 points.

| Question | Result | Meaning |
|---|---|---|
| Steepest 100 m of each run, against the run's own profile | Median difference 0.1°, nine in ten within 2.7° | Good enough to rank runs. Not proof of the true angle: both sources are smooth, so a short pitch can be steeper than either says |
| Height at the same points | Ours reads 11 m higher in the middle case, up to 20 m | Probably because Copernicus maps treetops and the profiles do not. A spot's height must be rounded and say "about" |
| Share of run length in the sun, ridge shadows included | Differs strongly between resorts (proposal 3) | Worth showing |

The terrain cannot show moguls, cat tracks, a short steep roll or a cliff. No proposal claims it can.

### 1. The layers sheet

**What the user sees**

1. On the Table, the layers button shows a number: "2" when bus lines and a projection are on.
2. A tap raises a sheet from the bottom edge, in the Table's dark glass. The model stays visible above it, and so does
   "Search · Today", which today's panel covers.
3. Three groups: **On the table** (Weather, New snow, Lifts running, Shuttles, Sunlight), **On the map** (Bus lines, Lift
   lines, Cams), **View** (3D, map look, language).
4. Choosing a projection closes the sheet and its legend card takes the place, as now. A map switch leaves it open.
5. The language button has its own fixed row at the foot, outside the part that scrolls.
6. Second step, separate decision: while the panels are folded, the button strip itself moves to the lower right.

**Cost.** No data and no pack size. The sheet must not redraw the terrain when it opens. Desktop keeps its pop-up.

**Extends** [SPEC-hakuba-table](../specs/SPEC-hakuba-table.md) (T7, T9: where language lives) and [SPEC-maps-ios-ux](../specs/SPEC-maps-ios-ux.md).

**Verified by**

- e2e at 390 × 664, 390 × 740, 390 × 844 and 320 × 568, with bus lines off and on, in both languages: every control's box lies
  inside the sheet's visible part, and the language button needs no scrolling. The bus-lines cases must fail on `main` first.
- e2e: the number matches the switches; Back and Escape close the sheet; focus returns to the button.
- Physical: on an iPhone in Safari, one hand, right and left: open, choose New snow, close, change language, without shifting grip.

### 2. Saved for offline

Today the app saves the terrain by itself and tells nobody. A skier cannot know before the gondola whether the map will work at the top.

**What the user sees**

1. The layers sheet has a last row: "Offline · Saved, 7 MB · today 07:12", or "Not saved yet".
2. A tap opens a page with two lists. **Works offline:** mountains, runs and lifts, bus timetable, last snow report with its time.
   **Needs a connection:** new snow reports, live cameras, search, walking routes.
3. One button: "Save now" or "Update". It shows progress and can be left; an interrupted save continues later.
4. With no signal, the strip at the top stays as it is, and a tap on it opens the same page.

**Cost**

- *Already saved:* 6.8 MB of terrain, resorts, bus, snow and weather answers (`apps/web/public/sw.js`).
- *Gap:* runs and lifts (`/api/ski-lines`, 250 KB) are kept only if they load after the service worker has taken over, so a first
  visit can miss them. They join the list saved at install.
- *Gap:* street map tiles are kept only where the user has looked. Until that is solved the page must say "Streets: only where
  you have looked". Saving the whole valley needs a size measurement and a check of OpenFreeMap's terms.
- *Limit:* a browser may clear a site's storage. The page reads what is really there each time and never trusts a saved flag.

**Extends** [SPEC-web-app](../specs/SPEC-web-app.md) and [SPEC-hakuba-table](../specs/SPEC-hakuba-table.md) (T1, the pack).

**Verified by**

- e2e on a production build, beside `apps/web/e2e/offline-terrain.spec.ts`: first visit, save, go offline, reload; terrain, runs and
  the bus board draw, and everything in the first list works.
- e2e: delete one file from the cache; the page says "Not saved yet". Cut the connection mid-save; the old pack still opens.
- Physical: save at the hotel, airplane mode, close and reopen from the home screen. Again at the top of the Happo gondola, and the
  next morning, to see whether iOS kept it.

### 3. Sun on the runs

Hakuba's resorts lie under a high western ridge, so the afternoon ends at very different times. Share of each resort's run
length in the sun, worked out for this study with ridge shadows and a clear sky:

| Resort | 26 Dec 09:00 | 12:00 | 14:00 | 15:00 | 15 Feb 15:00 |
|---|---|---|---|---|---|
| Tsugaike | 100% | 100% | 98% | 90% | 97% |
| Norikura | 100% | 100% | 94% | 70% | 94% |
| Jigatake | 100% | 100% | 99% | 70% | 98% |
| Iwatake | 90% | 99% | 91% | 67% | 93% |
| Cortina | 96% | 98% | 75% | 58% | 72% |
| Kashimayari | 92% | 99% | 81% | 53% | 83% |
| Hakuba47 | 53% | 83% | 69% | 35% | 81% |
| Happo-One | 87% | 97% | 70% | 12% | 76% |
| Goryu | 99% | 98% | 71% | 1% | 64% |
| Sanosaka | 100% | 100% | 84% | 0% | 61% |

These are a feasibility check, not yet numbers to publish: nobody has compared them with the mountain.

**What the user sees**

1. On the global Table, **Sunlight** is chosen as today. New: each label carries its share, "Goryu 71%", for the chosen hour.
2. The slider moves to 15:00. The shadow crosses the valley, as it does now, and the label falls to 1%.
3. A tap on Goryu opens its region. Runs in the sun are bright, runs in shade step back.
4. The resort card has one line: "Sun on the runs until about 14:30". Its source line reads "Worked out from terrain · clear sky assumed".
5. A run's card adds "Faces north-east · in the sun until about 13:40".

The line says sun, not snow quality. Cold shade can mean dry powder or hard ice, and we don't know which.

**Cost**

- *Data:* none new. The pipeline works out once, for a point every 100 m or so of each run, how high the horizon is in each direction.
  The API compares that with the sun position it already has, so the page still draws a contract value.
- *Size:* about 1,600 points by 72 directions, near 0.1 MB. The offline pack needs only the day's results.
- *Speed:* nothing new for the graphics card; run colours change with the hour, not with each frame.
- *Limits:* trees and buildings are not separated from ground, so shaded tree runs may be called sunny.

**Extends** [SPEC-hakuba-table](../specs/SPEC-hakuba-table.md) (T3, Sunlight) and [SPEC-snow-presentation](../specs/SPEC-snow-presentation.md) (`sun` in `/api/snow/ski-days`).

**Verified by**

- Unit: a flat field, a wall to the west and a north face give known answers; the sun position keeps its existing tests.
- e2e with a fixed day: at 14:00 and 15:00 labels, run colours and the card agree; no figure appears with the sun below the horizon.
- Physical: on a clear afternoon, note when shade reaches three known points, such as Goryu's Alps Daira, Happo's Usagidaira and the
  foot of Hakuba47. The live cameras give a first check from indoors. Accept within 15 minutes.

### 4. The spot card

**What the user sees**

1. On the Table or in Field, a long press on the ground drops a pin, as now; on a desktop, a click.
2. The card's subtitle, now bare coordinates, becomes "About 1,420 m · Happo-One". Coordinates move to a copy button.
3. Under it, one line from where you are: "650 m above you · 2.1 km away, straight line". Without a position in the valley it is from
   "My hotel", and names it. With neither, the line is left out.
4. The actions stay: Go here, Start here, Save. "Go here" on a slope leads to the nearest lift base, not a walking route up a run.
5. Second step: the next hours at that height, in the model's grey-blue with the words "Model estimate". Inside a resort, the resort's
   reported depth stands above it.

A finger's plain tap keeps closing cards or folding the panels, which is settled behaviour.

**Cost**

- *Data:* the height is read from the terrain file in the pack, so it works offline. It is rounded to 10 m because of the 11 m offset above.
  The Table draws heights 1.5 times too tall, so the value must come from the file, never from the drawn surface.
- *Weather step:* one Open-Meteo request per pin, at that point and height, through our API and its one-hour cache. Decide after the first step.
- *Speed:* one lookup per press.

**Extends** [SPEC-web-app](../specs/SPEC-web-app.md) (the dropped pin) and [SPEC-hakuba-table](../specs/SPEC-hakuba-table.md) (T4).

**Verified by**

- Unit: heights at ten known points, tile edges included; outside the block there is no height, not 0.
- e2e: long press on the Table and in Field gives the same height; offline it still shows; position refused falls back to the hotel, then to nothing.
- Physical: stand at JR Hakuba Station, a gondola base and a signed summit; compare with the sign. Accept within 20 m.

### 5. Steep and flat stretches on the runs

Colour words differ between resorts, so a red at one can ski like a black at another. Snowboarders also want to know where a run goes flat.

**What the user sees**

1. In a resort's region, the layers sheet offers **Steepness**.
2. The runs are recoloured along their length by slope. Lifts and ground step back. The legend card shows the bands and says "On marked
   runs only. Not an avalanche or safety rating."
3. Flat stretches are drawn dashed, so that colour is not the only sign.
4. A tap on a run opens its card, with two new facts above the chart: "Steepest 100 m: 27°" and "Flat for 220 m near the bottom".
5. Dragging along the chart moves the ring on the map, as now.

**Cost**

- *Data:* none. The profiles, a height every 25 m or so, are in `data/ski_lines.json`. One of 217 runs has none, and stays grey.
- *Speed:* about 6,000 short pieces instead of 217 lines, only in a region. Measure on the slowest phone we support.
- *Choice to make:* the difficulty colours already use green, red and black. The steepness scale needs other colours, added to `DESIGN.md`
  first. What counts as flat should be set on runs the owner knows.

**Extends** [SPEC-ski-runs](../specs/SPEC-ski-runs.md) (v1.4, the profile) and SPEC-hakuba-table (T3, a projection for the region).

**Verified by**

- Unit: made-up profiles with a known steep pitch and a known flat; a run shorter than 100 m gives no "steepest 100 m".
- e2e: colours on the line match the chart at the same point; closing the projection brings the difficulty colours back; contrast on both grounds.
- Physical: ski two known steep pitches and two known traverses with the page open; ask a snowboarder where they had to unstrap.

### Close, but not in the five

- **Freezing line on the profile (W2):** the strongest runner-up, most useful in March. Needs one more Open-Meteo value, not yet checked for Hakuba.
- **"Carrying skis" (R3):** could stop people missing a bus. Waits for a measured walking speed.
- **Fly down a run (C4):** good to look at, but answers no question the profile doesn't.

## 4. Mobile UX notes

Ours was measured at 390 px wide. Outmap's side is from its store screenshots and tutorials, so distances there are by eye.

| | Outmap | Ours at 390 px |
|---|---|---|
| Map buttons | Lower right, in the thumb's arc; compass alone at the top ([App Store][apple]) | One strip at the top right: the layers button is about 45 px from the top on the Table |
| Layers | A menu in tabs; the active count is on the tab ([Slope angle][slope]) | One 240 px pop-up beside the button, up to 470 px of content, capped at 60% of the screen's height; a blue dot for "something is on" |
| After switching | A legend card appears on the map ([Avalanche risk][risk]) | The same, with source and time. Ours says more |
| Details | Panel from the bottom, key numbers first, drag for more ([Scout an objective][scout]) | The same |
| Actions | One row at the panel's foot, running off the right edge in the screenshots ([App Store][apple]) | One row, and all of the resort card's fit |
| Readout | A bar above the tab bar follows the Pointer ([App Store][apple]) | The Table's line gives time, weather, lifts and snow for the valley |
| Always on screen | A bottom tab bar | Nothing: the model has the whole screen |

![The Table, its layers panel and a region at 390 × 844](outmap-study/table-layers-region-390.jpg)

*Ours at 390 × 844. The open layers panel covers "Search · Today" and most resort labels.*

### Defect A: the language button is half hidden with the layers panel open

**Reproduced.** It depends on the screen's height and on the bus lines:

| Page size | Bus lines | Panel shows | Content | Language button |
|---|---|---|---|---|
| 390 × 844 | off or on | all | 402 or 470 px | Visible |
| 390 × 740 | on | 442 px | 470 px | **Bottom third cut off** |
| 390 × 664 (Safari with its bars) | off | 396 px | 402 px | Visible |
| 390 × 664 | on | 396 px | 470 px | **Not visible at all**, with no sign that the panel scrolls |

![The language button at 390 × 664 and 390 × 740 with bus lines on](outmap-study/defect-language-390.jpg)

**Cause:** the panel may be 60% of the screen's height, and turning on Bus lines adds a 68 px route picker above the language
button (`apps/web/src/components/MapShell.tsx`). On the Table the button lives only in this panel.

**What Outmap does that would fix it:** short groups instead of one long list (M1). Outmap also keeps preferences such as units
[in settings][settings], away from layers. Proposal 1 takes both ideas. If it is not built, the smallest fix is to
keep the language button outside the scrolling part.

### Defect B: a marker is clipped at the bottom edge

**Reproduced on the flat map**, which is what a slow phone or a person who turned 3D off sees. The 3D Table frames all ten labels at 390 px.

- At 390 × 844, Happo-One's label is cut in half by the sheet. Hakuba47, Goryu, Sanosaka and Kashimayari are behind it, and
  Jigatake is below the screen and 30 px past its left edge. Four of ten labels can be read.
- At 390 × 664, Cortina and Norikura are also behind the search bar and the category buttons.

![Labels cut by the sheet on the flat map at 390 × 844 and 390 × 664](outmap-study/defect-labels-390.jpg)

*Left 390 × 844, right 390 × 664 with the layers panel open.*

**Cause:** the flat home view is not framed for the room the sheet and header leave. The 3D Table is.

**What Outmap does:** nothing we can cite. Its screenshots show a picked route standing clear above its panel, but no page says how that
is done. The fix is our own: give the flat map the framing the Table already has. It is a defect, so it needs no proposal here.

### Seen on the way

- At 1440 × 900 with panels folded, Jigatake's and Cortina's marker boxes pass the screen edge by 3 px. The labels themselves are whole.
- With a finger, the height of the ground can't be read anywhere on the Table, though the compass, scan and contours suggest it. Proposal 4 covers that.

## 5. What we deliberately do not take

**Decided or out of scope.** None of these is argued back in.

- **Track recording (R7)** and **heatmaps (E6)**, which are made of recorded tracks.
- **Avalanche risk colours (T4), ATES (T13), avalanche forecast (W4).** A bulletin for Hakuba does exist, from the Japan Avalanche
  Network ([Outmap's coverage list][avalanche]). But Outmap itself says that service reports conditions at the time of issue, not
  forecasts, and that its region outlines are approximate. Showing that next to runs would look more certain than it is.
- **Route drawing (R1), touring routes (R8), GPX (R6), guidebooks (E7).** Touring tools.
- **Accounts, sync and shared lists (E10), community reports (E5).** No accounts; the resort's report is the source.

**Needs data we don't have**

- **Satellite and winter imagery (T11):** a paid licence, and far more to download.
- **Closures and road status (E11):** Outmap has it for Canada only.
- **Camera positions (E4)** are the one gap we would fill, by hand. That is why it is Adapt, not Skip.

**Wrong for a resort day**

- **Custom terrain filter (T9), plot an area (P5), point-to-point distance (P4), sun and moon times (P3), route aspect diagram (R4).**
- **Activity choice (E1), plus button (M8), preferences (M9):** we have one activity, one thing to create and one set of units.
- **Choosing an area or what to save (O1, O2, O3):** the valley is one block, small enough to save whole.

**Wrong for the Table**

- **Orbit (C5):** the model rests when left alone.
- **Bottom tab bar (M7):** the model runs to every edge.
- **Opacity slider (M4):** one projection at a time.
- **AI descriptions (E8):** unsourced text beside numbers that all name their source.

**Already here:** T1, T6, T10, T12, C1, C2, R5, R9, E2, E3, E9, W3, M3, M5.

## Sources

All read on 2026-12-26. BEYOND's guide is dated 12 December 2026. Outmap's images, icons and texts are not copied here.

[apple]: https://apps.apple.com/us/app/outmap-backcountry-ski-maps/id1486157849
[play]: https://play.google.com/store/apps/details?id=com.fxd.Peaks
[beyond]: https://www.beyondmaps.app/guides/outmap-and-beyond-compared
[3d]: https://outmap.pro/features/3d-maps
[ski]: https://outmap.pro/features/backcountry-ski-splitboard-app
[sat]: https://outmap.pro/features/satellite-imagery
[avalanche]: https://outmap.pro/features/avalanche-map
[aspectmap]: https://outmap.pro/features/slope-aspect-map
[slope]: https://outmap.pro/outmap-academy/slope-angle
[aspect]: https://outmap.pro/outmap-academy/aspect-layer
[risk]: https://outmap.pro/outmap-academy/avalanche-risk-layer
[flat]: https://outmap.pro/outmap-academy/flat-areas-layer
[bands]: https://outmap.pro/outmap-academy/elevation-bands-layer
[shade]: https://outmap.pro/outmap-academy/terrain-shade-layer
[custom]: https://outmap.pro/outmap-academy/custom-terrain-layer
[basemaps]: https://outmap.pro/outmap-academy/picking-your-basemaps
[controls]: https://outmap.pro/outmap-academy/map-controls-3d-in-outmap
[settings]: https://outmap.pro/outmap-academy/customise-your-settings-and-privacy
[scout]: https://outmap.pro/outmap-academy/scout-any-objective
[area]: https://outmap.pro/outmap-academy/plot-an-area
[route]: https://outmap.pro/outmap-academy/your-route-breakdown
[skilayer]: https://outmap.pro/outmap-academy/skiing-activity-layer
[waypoint]: https://outmap.pro/outmap-academy/creating-a-waypoint
[offline]: https://outmap.pro/outmap-academy/downloading-offline-maps
[offlineblog]: https://outmap.pro/blog/offline-maps-route-corridor-backcountry
[community]: https://outmap.pro/blog/share-what-you-know-on-the-outmap-community-map
[lists]: https://outmap.pro/blog/shared-lists-plan-together
[h57]: https://help.outmap.pro/article/57-how-do-i-download-a-map-for-offline-use
[h92]: https://help.outmap.pro/article/92-how-to-calculate-distance-from-point-to-point

Stores: [App Store][apple], [Google Play][play]. Outmap: [feature pages](https://outmap.pro/app-features),
[Academy](https://outmap.pro/academy), [help centre](https://help.outmap.pro/). Comparison: [BEYOND][beyond].
