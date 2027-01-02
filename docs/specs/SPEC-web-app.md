# Spec: web-app

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on all backend modules **through the HTTP API only**.

## Objective
A single-page map UI that feels like Google Maps: a full-screen map, a search box on top, a side panel (bottom sheet on mobile) with 🚌 / 🚶 tabs (🚗 Drive until 2026-11-25, see v1.33). Destinations are resorts and free points; the Food and Konbini lists went on 2026-11-25 (v1.34, ADR-0010).

## Screens & flow
1. **Map** (MapLibre, OpenFreeMap style) centered on Hakuba. Shows resort markers, and lodging pins when zoomed to ≥ 14.
2. **Search box** (debounced 300 ms) → result list → selecting a result sets the **origin pin** and opens the panel. Pasting a Google Maps link~~, or clicking (long-pressing on mobile) the map,~~ also sets the origin. *Amended 2026-11-25:* a click (a long-press on touch) drops a pin and opens its card, whose Start here sets the origin; an open stop box still takes the click (v1.7 rules). When there are no results, it hints "Paste a Google Maps link or tap the map".
3. **Mode tabs:**
   - 🚶 **Walk** (since v1.33; this was 🚗 Drive): sort dropdown (Walk time, Total runs, Skiable area and Run length since 2026-11-25; the API keeps every `resort-ranking` key), filters (no date picker since 2026-11-25: the ranking is for today). The ranked list shows walk ETA, snow (past 24 h / summit depth), ~~crowd badge (estimated)~~, and on expand the three resort sizes, then Sources with the snow time (since 2026-11-25; before, every factor; the crowd badge and weights went on 2026-11-26, ADR-0011). Selecting a resort draws the walking route and step list.
     It warns when the walk is > 45 min.
   - 🚌 **Bus:** for each resort, the walk to the stop, the next 3 departures (line badge, depart → arrive, wait), and a link to the source image. Selecting an option draws the walk leg and highlights the boarding stop. A departure time picker defaults to now. A separate "Night bus" toggle shows Line VN departures from the nearest stop.
4. URL state: `?from=lat,lng&mode=walk&resort=happo-one&sort=walk_time`, so the view can be shared and reloaded.

## Acceptance Criteria
- [ ] Playwright E2E: search "Hotel Hakuba" → select → each tab shows a non-empty result and a line on the map.
- [ ] Mobile width 390 px: the panel becomes a draggable bottom sheet, with no horizontal scroll.
- [ ] Every estimate is labeled ("ETA ~", snow `asOf`).
- [ ] Each upstream error is shown inside its own panel (e.g. the bus panel fails but walk still works; a failed ranking leaves Walk the plain resort picker).
- [ ] Map attribution shows OSM, OpenFreeMap, Open-Meteo and Hakuba Valley.
- [ ] Keyboard-navigable search and tabs, visible focus, WCAG AA contrast.
- [ ] API types come only from the generated `api-types.ts`.

## Boundaries
- Never: call upstream services (Valhalla, Photon, Open-Meteo) directly from the browser. Everything goes through `/api`.
- Ask first: adding auth, saved trips, or a PWA/offline mode.

## v1.1
Design reference: Google Maps directions (web and mobile), rebuilt with our own components and styles. We copy the interaction model, not Google's assets, icons or brand colours.

**Destination picker.** *Removed 2026-11-25 (v1.34, ADR-0010); kept as history.* In 🚗 / 🚶 a segmented control sits above the list: `⛷ Resorts | 🍜 Food | 🏪 Konbini`.
- Resorts keeps the ranked list.
- Food and Konbini list `GET /api/pois/nearby` results, sorted by ETA. Each row shows the name, the brand/cuisine, the ETA and distance, and the raw opening hours.
- URL state gains `dest=resort:<id>|poi:<id>` and `cat=food|convenience`. The old `resort=` is still read.

**Route on the map:**
- fit the bounds to the whole route on selection, padded for the panel or bottom sheet (respecting `prefers-reduced-motion`);
- origin is a blue dot with a white ring; the destination is a red pin;
- the primary route is drawn as a casing plus a line, and alternates in a muted grey under it;
- an ETA pill sits on each route near its midpoint, e.g. `18 min`. The primary's pill is filled, and the alternates' are outlined. Tapping an alternate's line or pill makes it the primary;
- walking is drawn as a dotted line (round dots);
- hovering or focusing a step highlights its `shapeRange` segment.

**Directions panel (top of the tab):**
- `18 min (7.6 km)`, with `via Route 31` underneath;
- `Arrive ~09:42` (from now, or from the bus departure picker);
- "Typical road speeds, no live traffic or snow. Expect longer in winter." (Our ETA is an estimate, and the label must say so.)
- Option cards, one per route (primary + up to 2 alternates), with time, distance and "via". The selected card is highlighted.
- Steps: a maneuver icon (lucide), the instruction, the street name, and the distance ("300 m", "1.2 km"). The list is collapsed after 5 steps.

**Bus tab:** the journey timeline and map drawing come from SPEC-bus-schedules v1.1, along with the "Expected" badge and no years in the copy.

**Acceptance (v1.1):**
- [ ] E2E: choose a resort in Drive → the map's bounds contain the whole route; an ETA pill is visible; ≥ 1 alternate card when Valhalla returns one; clicking an alternate swaps the primary.
- [ ] E2E: Konbini in Walk → list sorted by ETA → selecting one draws a dotted route and a pill.
- [ ] E2E: Bus option → walk + ride layers both present (`data-route-layers` attribute), timeline shows board time and arrival time.
- [ ] Component: step list renders a maneuver icon per step, and the distance format is "300 m" / "1.2 km".
- [ ] Mobile 390 px: no horizontal scroll, and the pills don't overlap the bottom sheet (fitBounds padding).
- [ ] The browser console is clean on all three flows (no hydration or React key warnings from our code).

## v1.4: Edit the trip like Google Maps: clear a box, add stops (2026-10-30)
User request: "reverse engineer how google maps initiates pointing a location only by 1. cancel the place name in the search box 2. open a mid point box for typing or put point on the map"; user chose **Add a stop (waypoint)**.

**Behaviour evidence (REA method: claim → source → what we take)**
| Google Maps behaviour | Evidence | Ours |
|---|---|---|
| ⋮ → "Add stop" adds a box between start and destination; the route goes through the stops in order | How-To Geek, Android Central, Search Engine Land (multi-stop launch) | "+ Add stop" adds a box between From and To; the route visits stops in order |
| Each box has ✕; clearing a box lets you type again or choose a point on the map | Google Maps app behaviour (observed) | ✕ on every row; an empty, active box is filled by typing (same suggestions as search) or by tapping the map |
| Up to ~9 stops (sources differ: 9 stops / 10 destinations) | the same sources | Up to **5** stops (plenty for a ski day; `/api/route/path` takes 25 points) |
| Stops can be reordered by dragging | How-To Geek, Android Central | Not in v1.4 (↑/↓ buttons later if wanted) |
| Transit with stops | not documented in what we found | **Our decision:** no stops in 🚌 Bus mode (a shuttle can't detour); drive and walk only |

**Design**
- **Trip panel** (replaces the From/To strip): rows *From* · *Stop 1…n* · *To*, each with the name, a Save star and ✕. "+ Add stop" appears when there is a From and a To (drive/walk).
  - ✕ on *From* clears the starting point (as the search box's ✕ does); the stops and the destination **stay listed** while a new start is chosen. ✕ on *To* clears the destination (not in 🚌 Bus, where *To* is the chosen option's stop). ✕ on a stop removes it, including an empty one before anything is typed.
  - A new stop row opens as an **active empty box** with focus: type for suggestions (the same index as the main search) or **tap the map** to drop it there (the hint is the box's placeholder). The map tap goes to the active box **only while the box is on screen** (a start is set, the trip panel is showing, not navigating); otherwise it sets the starting point as before. While placing, a tap on an alternate route line, a resort marker or a saved marker is the stop, not a route/destination/panel change. Clearing the start drops an empty stop box, so the next tap is the new start.
  - After a stop is filled or removed, focus goes to "+ Add stop" (else the trip list), not to the page. On phones the sheet expands when any box in it is focused.
- **Route:** with stops, the route is one request through From → stops → To as *real stops* (`POST /api/route/path` with `stopAtPoints: true`). Each stop gets an "Arrive at stop N" step worded as a stop ("Arrive at stop 1, on the right.", never Valhalla's "Your destination is…"), so the banner announces it. No alternates when there are stops (as in Google). Pilot works unchanged on that route; a **reroute goes through the stops still ahead** (a stop within 30 m ahead of the last on-route point counts as reached) and keeps the trip's stop numbers, so the banner and map circles agree. The stop list is cut only once a reroute succeeds.
- **Map:** stops are numbered white circles (1, 2, …) named "Stop N: <name>", drawn above the route time chips. A tap on one never moves the start or drops a second stop on it.
- **URL:** `stops=lat,lng;lat,lng` keeps them in shared links (coordinates only, at most 5, empty parts ignored; names come back from saved places, else "Dropped pin", like the start).

**Acceptance**
- [x] API: `stopAtPoints` keeps an "Arrive at stop N" step per intermediate point (fixture test); without it, unchanged (pass-through for the bus line).
- [x] Unit: URL round-trip of `stops`; the trip panel adds, fills, removes stops, and clears From/To.
- [x] E2E: add a stop by typing → the route goes through it (its steps include "Arrive at stop 1"); add a stop by tapping the map; remove it → the route goes direct again; the link keeps the stops; bus mode offers no "Add stop".

## v1.6: The planner as an adventure (2026-10-31)
User request: "redesign the whole work like a fun game like pokemon or mario world, but main character is a solo snowboarder".
Choices: game skin + progression; the real map, game-styled; original art and sound made in code; DotGothic16; no classic toggle.
Look and sound: [SPEC-game-theme.md](SPEC-game-theme.md). Stamps, quests, stats: [SPEC-progression.md](SPEC-progression.md).

**Screens**
- ~~**Title screen**~~ Removed in v1.30 (a bare visit opens on the map). It was: first visit of a session only: drifting snow, the hero, "HAKUBA VALLEY: press start" (a tap, click or Enter; on a touch screen focus then lands on the sheet, not the search box, so no keyboard rises; `?skip-title` and saved state skip it). Shared links (`?from=…`, `#import=`, `#rider=`) skip it.
- ~~**HUD** (top bar): rider name and title, stamps n/10, a quest-log button with a badge for active quests, and the sound toggle.~~ Removed in v1.14.
- **Level select:** the resort ranking as cards. Each card has the world badge (fixed W number), the stamp state, and today's facts (ETA, fresh snow...). The sort controls and the order work as today.
- **Directions and navigation:** steps in dialog boxes. The hero sprite replaces the position puck; pose by mode, facing the direction of travel. Navigation keeps high-contrast banners.
- **Stamp moment:** a dialog box (SPEC-progression). The quest log was removed in v1.14.
- **Every existing panel** (bus, trip, saved, POIs) gets the frames and font, with no change in behaviour.

**Acceptance**
- [ ] The existing e2e suite passes unchanged: roles, names and behaviour are untouched.
- [ ] ~~Title screen once per session; skipped for shared links and with `?skip-title`; keyboard-operable.~~ Removed in v1.30.
- [ ] ~~HUD shows the title and stamps n/10 from the rider store, and updates when a stamp is earned.~~ Replaced by v1.14: the level card shows ★ stamped.
- [ ] Level cards show the fixed world number and stamp state in any sort order.
- [ ] While navigating, the hero sprite shows the right pose per mode and faces the direction of travel.


## v1.7: On touch, a tap looks and a long-press drops a pin (2026-11-03)
From the [2026-11-03 UX review](../ux/2026-11-03-ux-review.md), cluster A: on phones, one tap on the map replaced the start with "Dropped pin", with no undo. Three of four evaluators reported it, and it was verified by script and by REA (`ev_ad3d13…`). It also contradicted "long-pressing on mobile" in Screens & flow 2.

**Behaviour evidence (REA method: claim → source → what we take)**
| Google Maps behaviour | Evidence | Ours |
|---|---|---|
| A tap on empty map during route preview changes nothing | BC-A1 (iPhone recording, 2026-11-03): 13 s with no frame change around the tap | Touch: a tap never edits the trip; it closes an open pin card |
| A long-press drops a pin and opens a card (Directions / Save / Share); the trip isn't edited | BC-A1: pin at 76.0 s, card about 0.1 s later | A long-press (0.5 s, ≤ 10 px of movement: UIKit defaults) drops a pin with a card: **Start here · Go here · Add stop** (each shown only when it applies) |
| A place's card comes from tapping the place | BC-A1 (inferred) | A tap on a hotel pin opens that hotel's card, named |

**Rules**
- **Touch:**
  - A tap on empty map edits nothing.
  - A long-press drops a pin. A second finger (pinch) or more than 10 px of movement (pan) cancels it.
  - The lift-off click that ends a long-press doesn't close the card it opened.
  - An open stop box still takes a tap (the user asked for a point), as in v1.4.
  - Nothing is dropped while navigating.
- **Card:** ✕ or Escape closes it, and so does a tap elsewhere on the map. "Go here" is hidden in 🚌 Bus. "Add stop" appears only when a stop can be added.
- **Hints on touch** say "long-press the map".
- ~~**Mouse is unchanged** (a click picks the start after the double-click window) until the laptop reference (Google's left and right click) is observed.~~ *Amended 2026-11-25 (the owner's ask):* a mouse click on empty map drops a pin and opens its card, as a long-press does, after the double-click window; a click on a hotel pin drops that hotel's named pin. An open stop box still takes the click.

**Acceptance:**
- [x] Unit tests:
  - MapView: tap, long-press, pan/pinch/early lift, wobble ≤ 10 px, hotel pin, stop box, navigating.
  - PinCard: actions shown only when they apply, ✕/Escape; the pin's coordinates under its title (2026-11-23).
  - Hints on touch.
- [x] e2e (`e2e/pin-card.spec.ts`, real CDP touch): a tap keeps the start; long-press → Start here moves it; a tap elsewhere closes the card.
- [x] REA laptop before/after (`ev_fe286f…` → `ev_1ef036…`): the mouse click still picks a start (the URL changes in both; only the clicked coordinate differs).
- [x] Real iPhone, Chrome (2026-11-03, USB recording `.ux-evidence/ours-A1-device.mov`, about 123 s): a long-press shows the card with no iOS callout or loupe.
- [ ] Real iPhone, Safari: the same.

## v1.8: A typed destination, and search results that never replace the start silently (2026-11-03, approved)
**Objective.** A skier who knows where they're going must be able to type it.
- Today, once a start is set, the only text box is the start's (**T**, found by the user on a real iPhone).
- Choosing a resort from that box's suggestions silently **replaces the start**: the trip becomes Cortina → Happo-One (**D1**, severity 4, REA `ev_0bceab1c…`).

Success means:
- typing a destination takes one box and one choice, on phone and laptop;
- nothing a search does ever edits the trip without an explicit choice.

**Behaviour evidence (REA method: claim → source → what we take)**
| Google Maps behaviour | Evidence | Ours |
|---|---|---|
| Directions show two stacked fields, start and destination | BC-A1 (observed: the From/To header in route preview) | The search box above is the **From** box (it already shows the start); the trip panel's To row becomes an editable **To** box |
| Both fields stay editable while a route is shown; typing is a draft, and only a pick changes the trip | **BC-T1** (observed, REA `ev_61e1c0d5…`, `ev_38f08a0b…`, `ev_ae833c23…`) | The To box shows the destination's name; typing keeps the current route until a choice; ✕ clears it |
| Each field's search changes only that field | **BC-T1** (observed: the start's search never touched the destination, and the reverse) | A From-box result sets the start directly, as today; a To-box result sets the destination. D1 came from there being only one box, not from the replace (rule 2 amended 2026-11-04) |

**Reference step (REA, before code).** ② Laptop: you drive Google Maps directions in your own Chrome, started with `--remote-debugging-port=9333` and a fresh signed-out profile. REA `inspect_web_page` records **only the accessibility tree** (roles, names, focus) of the From/To fields: what a tap or focus does, and whether the destination stays editable. That becomes behaviour card BC-T1. The Google boundaries in docs/ux/rea-benchmark-workflow.md apply.

**Rules**
1. **To box** (🚗 Drive, 🚶 Walk):
   - The To row is a combobox named "To", placeholder "Search a destination".
   - It shows the current destination's name; it is empty when there is none, which includes after ✕.
   - Suggestions come from the same index as the start search, biased to the map centre.
   - A resort suggestion selects that resort, as the list does. Any other place becomes a free destination point **with its name** ("To: Lawson …", not "Chosen place").
   - The Save star and ✕ stay. *Amended by v1.13: 🚌 Bus has the same To box.*
   - Typing is a draft (BC-T1): the current destination and its route stay until a suggestion is chosen. Leaving the box (blur or Escape) without choosing puts the current name back. After a choice, the list closes and focus stays in the box.
2. **From box with a start already set:** choosing a result replaces the start, as today; the destination and stops stay. *Amended 2026-11-04, approved:* the first draft opened the pin card here, but BC-T1 showed Google's fields are field-scoped, and with a To box the From box only means "start".
3. **From box with no start:** a result sets the start, as today.
4. The destination's name survives mode switches. Surviving a reload is out of scope here; that is cluster E.

**Commands.**
- `cd apps/web && npx vitest run`
- `npx tsc --noEmit`
- `npx biome check src tests e2e`
- `E2E_BASE_URL=https://127.0.0.1:3443 npx playwright test --workers=3`
- REA scenarios: `npx -y rea-agents@6.8.0 capture-browser-scenario docs/ux/rea-scenarios/D-type-destination-laptop.json` (with `__CHROMIUM__` substituted)

**Structure.** `src/components/TripPanel.tsx` (the To box), `MapShell.tsx` (wiring; the From box goes through `PinCard`). Tests go in `tests/trip.test.tsx`, `tests/SearchBox.test.tsx` and `e2e/journeys/destination-route.spec.ts`. Code style follows the existing components (SearchBox reused, lucide icons, Tailwind tokens).

**Testing.** Red first:
- Unit: TripPanel renders the To combobox (filled and empty); choosing a resort or place calls the right handler.
- e2e: the agent's known-fail tests **T** ("an editable To box") and **D1** ("typing a resort … makes it the destination, not the start") flip to plain passes. D1 is rewritten to type in the To box. The From-box tests in `setting-the-start.spec.ts` stay as they are (rule 2 amended).
- REA laptop before/after on `D-type-destination-laptop.json`: `from` unchanged, the destination changes.
- Real iPhone in Chrome, plus Safari for v1.7.

**Boundaries.**
- *Always:* tests first; full e2e green before commit; the REA before/after.
- *Ask first:* Bus-mode destination typing; changing what the From box means beyond rule 2.
- *Never:* Google assets or copy; scripted access to google.com.

**Acceptance**
- [x] BC-T1 recorded (REA accessibility capture of Google's From/To fields), 2026-11-04
- [x] The To box works on 4 devices; known tests T, D1 and L18 flip; full e2e green (2026-11-04)
- [x] ~~A From-box result with a start set opens the card~~ Rule 2 amended: a From-box result replaces the start (already covered by `setting-the-start.spec.ts`)
- [x] REA before/after diff: compare `ev_00c83cbd…` (before `ev_0bceab1c…`, after `ev_ad259bf7…`)
- [ ] Real-iPhone check

**Open questions**
1. Bus mode: should typing a resort in Bus pick its best bus option? (Proposed: later, as its own spec.)
2. ~~The REA reference step: now or later?~~ Done first, 2026-11-04 (BC-T1).

## v1.9: Map first on phones (2026-11-04, approved: the user's "make the map the main part, get it done")
**Objective.** On a phone the map is the main surface. Today, as measured on the user's iPhone in Safari (390×699):
- the collapsed sheet takes 40 % of the screen;
- the game HUD row uses about half of it;
- after a choice the sheet can stay 80 % tall over the route (cluster F);
- the To box is cut off at the sheet's bottom edge (T-fold, Task 86).

**Reference: behaviour card BC-L1, measured from the user's Google Maps iPhone recording.** Google's sheet rests at about half the screen (≈44–46 %). In route preview its unobstructed map is only ≈38 %, below a top From/To card of ≈11 %. So the map isn't dominant by area. It feels usable because the sheet holds only the answer (title, modes with times, options), the fields sit in the top card, and nothing leaves a tall sheet over the route. *Corrected 2026-11-04 after the measurement: the first draft shrank the peek to 26 %, which BC-L1 doesn't support.*

**Rules (phones, under `md`).**
1. **Trip header on top.** The From box and, in drive and walk, the To box sit stacked in a card fixed to the top of the screen, over the map. The To box carries the destination's Save star. On laptops the same header stays at the top of the side card, like Google desktop.
2. **The sheet holds the answer.** The HUD row (Rider, Quests, Sound) moves out of the header into the sheet body: hidden while the phone sheet rests, shown at the top once it's swiped up, and first in the laptop card. ★ Saved moves into the top card beside the From box, so it's always one tap away.
3. **The peek stays at 40 %** (Google ≈44 %). What changes is what fills it: tabs and ETA/Start (T77) first, the HUD row out of it. The map's fit padding leaves room for the top card.
4. **A choice reveals the result** (F). When the destination changes (a resort, a POI, the To box, Go here, a saved place) the sheet collapses to its peek and the route is fitted between the header and the sheet. The same happens whenever the route on screen changes with both ends set: a new start, mode or stop, or another route option (2026-11-09). Tapping another option re-fits the map, in the list or on the map, on phones and laptops. When the route goes away, as on the Bus tab before a bus is chosen, the sheet stays as it is, because its list is then the answer. "Clear" covers the route and the start and destination markers, which stand above their point, on phones and laptops, and the map re-fits when the window's size changes, waiting for any finger on the map to lift. A start or destination with no route yet is brought into the clear part too.
5. **Focusing the header doesn't expand the sheet.** Its suggestions drop down over the map.
6. In drive and walk the trip panel no longer lists a To row, because the header's To box is the destination. Bus too since v1.13.

**Success criteria.**
- The To box is fully in view on 393×659, 375×667, 393×852 and 360×740 (the known T-fold fail flips).
- The known F fails flip: "expanded sheet: after choosing, the whole route is above the sheet" and "saved place Go here: the whole route is above the sheet".
- With a route shown on 390×699, the unobstructed map is at least Google's route-preview share (≈38 %), the To box is fully visible, and ETA/Start are in the peek.
- Full e2e green, the iPhone WebKit suite green, and a real-iPhone check on the public link.

7. **Dropped pins and choices stay in the clear area.** A dropped pin eases the camera to it (BC-A1), into the middle of the clear map. *Amended 2026-11-23:* the pin is Google's red pin and its card slides up at the bottom, over the sheet (from `md`, beside the side panel), as BC-A1 recorded, so the card can no longer open under the top card. A chosen bus trip and its Start scroll into view. The expanded sheet never reaches under the top card: `min(80dvh, 100dvh − 136px)`.
8. **The top card's suggestion lists scroll by finger.** A drag on them scrolls them, except a pull down from their top, which stays away from Safari's pull-to-refresh (T79).

**Boundaries.** *Always:* tests first; keep T77 (ETA/Start in the peek) and T75 (touch targets). *Never:* a second copy of a search box (one instance, positioned per breakpoint).

## v1.10: Back to the lodging: swap start and destination (2026-11-09, approved)
**Objective.** After skiing, get the route from the resort back to the lodging in one tap. Drive and walk could already route it, but only by retyping both boxes.

**Rules.**
1. A ⇅ button sits in the trip card's From row, beside ★ Saved, once there is a start.
2. Tapping it makes the old destination the start and the old start the destination, and reverses any stops. The route, the URL and both boxes follow, and the sheet collapses to show the route (v1.9 rule 4).
3. A resort that becomes the destination is selected again as a resort, so a second tap restores the trip.
4. Bus: replaced by v1.11.
5. A swap clears any chosen bus: its stop was picked for the old start.

**Success criteria.** `e2e/journeys/return-to-lodging.spec.ts` passes on a phone and a laptop: the `/api/routes` request is reversed, both boxes and the link follow, a second tap restores the resort, stops reverse, the From box follows after being retyped, and a chosen bus is cleared.

**Boundaries.** *Out of scope:* a separate "back to My hotel" shortcut.

## v1.11: The shuttle back to the lodging (2026-11-09, approved)
**Objective.** From a resort, Bus mode lists the next shuttles back to the lodging with the walk from the stop where you get off. The rules for which trips count live in SPEC-bus-schedules v1.2.

**Rules.**
1. In Bus mode, a lodging or place set as the destination (the swap's, or one set on Drive or Walk; not a resort, and not a food or konbini row) asks `/api/bus/to-place`. With none, the resort list works as before. A chosen bus only counts while the list it came from is showing.
2. The list has no resort headings. Each row shows the times, the board stop and the walk there, then "Get off <stop> · walk N min". The chosen trip's timeline ends with the walk to the lodging. When a row's stop times aren't published, the list says the stop order may vary.
3. Swap works in Bus mode. The destination is the lodging, else the chosen bus's resort, else the selected resort. With none of these the button is disabled, as in Drive. A swap still clears any chosen bus (v1.10 rule 5).
4. A "Shuttles to resorts" link clears the destination and returns to the resort list. Since v1.13 the To box's ✕ does the same.
5. No hint about Drive or Walk. An empty list says "No direct shuttle to this place after this time."
6. The lodging shows as the destination marker.

**Success criteria.** `e2e/journeys/return-to-lodging.spec.ts` passes on a phone and a laptop: a swap in Bus mode requests `/to-place` with the old start as `to`, rows show the walk from the stop, a second tap restores the resort list, the link clears the destination, the button is disabled with no destination, and the old hint is gone.

**Boundaries.** *Out of scope:* transfers and drawing or guiding the final walk: Start guides you to the stop where you get off.

## v1.12: Only the trip's resort stays on the map (2026-11-09, approved)
**Objective.** Once a trip's start and destination are set, the other resorts' labels only crowd the route.

**Rules.**
1. With a start and a destination set, the only resort label on the map is the destination resort's. A destination that isn't a resort (a lodging, a food or konbini row, a dropped pin) leaves none.
2. Bus: with no bus chosen and no lodging as the destination, every label stays, because no destination is set yet. A chosen bus keeps its resort's label. A lodging as the destination leaves none. Night bus draws no trip, so every label returns.
3. While a stop box is open, every label shows again, so a resort can be tapped as the stop.
4. Resort numbers don't change when others are hidden.
5. Clearing the start or the destination brings every label back.

**Success criteria.** `e2e/journeys/resort-labels.spec.ts` passes.

**Boundaries.** The destination can still be changed from the resort list or the To box. Tapping another resort on the map needs the trip cleared first (decided 2026-11-09).

## v1.13: One bar, then two, like Google Maps (2026-11-09, approved)
**Objective.** The top card opens as one search bar. A search adds a card of next steps under it, and Directions turns it into two equal boxes with ⇅ beside them. It keeps that shape in Drive, Walk and Bus. The owner's words: "show one bar with routing options and star below when search a place" and "make two bar with same length if select Directions". Only the pattern is taken from Google Maps.

**Rules.**
1. **One bar** while there is no destination: one rounded box with a search icon, ✕ while typing, and ★ Saved beside it.
2. **Place card** under the bar whenever there is a start and no destination: Directions (primary), Ski, Food, Konbini, Save. A search still sets the start at once, so the rider, the resort ETAs and the link behave as before. Ski, Food and Konbini pick the destination list in the sheet. Save is the star for that place. In Bus the card has only Directions and Save, because Bus has no food or konbini list and already lists resorts. *Amended 2026-11-25 (v1.34):* Directions and Save only, in every mode.
3. **Directions** moves the place to To and empties From. A resort becomes the selected resort; anything else a named destination.
4. **Two bars** once there is a destination, in every mode. From and To have equal width. A rail on the left: the rider at From (the same icon the map draws at the start), dots, and the map's flag at To. ⇅ stands on the right, disabled until both ends exist; v1.10 and v1.11 otherwise stand. ✕ on To with a start set returns to one bar and the card, also when the two bars came from Plan route (v1.42).
5. **Under the boxes**, a row with ⊕ "Add destination" (Drive and Walk; it replaces "Add stop" in the sheet and opens the same empty stop box), the destination's Save star, and ★ Saved. On a landscape phone (under 480 px tall) the row sits beside the boxes, since a third row would leave no map. A pin card that would reach under this taller card opens below its pin.
6. **Bus's To box** shows the lodging or place, else the chosen bus's resort, else the resort that is selected or was sent there from Saved.
   - A place chosen there asks `/api/bus/to-place`, as a swap does.
   - A resort chosen there narrows the list to that resort. A bus tapped in the full list names its resort in the box but doesn't narrow the list. That resort is still the trip's destination: Drive and Walk go there and the link holds it (2026-11-23).
   - Any new pick drops the chosen bus, because it was chosen for the old destination.
   - ✕ and the "Shuttles to resorts" link both clear the destination and the chosen bus, and show every resort.
7. Bus's read-only To row in the trip list goes, because it would contradict the box.
8. ~~**A mouse click with both ends set and no open stop box does nothing.** Clicking a route line still selects it. With no trip a click still sets the start, and an open stop box still takes a click.~~ *Amended 2026-11-25:* a mouse click on empty map drops a pin and opens its card, with or without a trip. Clicking a route line still selects it, and an open stop box still takes a click. The touch long-press pin card stays.
9. Each box is one instance. Going from one bar to two moves it and never remounts it, so typing and focus survive (v1.9's "never a second copy").

**Success criteria.** `e2e/journeys/return-to-lodging.spec.ts` (rules 6 and 7) and `e2e/journeys/trip-card.spec.ts` (the rest) pass on a phone and a laptop, and the To box is fully in view at 360×740.

**Boundaries.** *Out of scope:* stops inside the stack, a "close directions" ✕, photos or reviews on the card, Nearby, Share, Send to phone. *Never:* Google's assets, branding or copy.

## v1.14: No Rider, Quests or Sound buttons (2026-11-10, approved)
**Objective.** The sheet shows only the trip. The owner asked to "remove all of buttoms" in the HUD row and chose to remove the buttons and their screens. The game look stays.

**Rules.**
1. **No HUD row.** Rider card, Quests and Sound effects are gone, along with the rider card dialog and the quest log. This replaces v1.6's HUD and v1.9 rule 2's HUD row; ★ Saved stays in the top card.
2. **No sound.** The app makes no sound and never creates an AudioContext. A stored `hakuba:sound` is ignored.
3. **No quests.** No daily quests are made or completed. A stored rider keeps its `quests` field so old saves still load.
4. **A `#rider=` link** opens the app with no dialog. Like other shared links, it still skips the title screen.
5. **Kept:** the pixel look, the title screen (until v1.30), stamps (the ★ in the resort list and the stamp moment), check-in, and the trip stats in storage.

**Success criteria.** `e2e/hud-removed.spec.ts` passes: none of the three buttons exists on a phone (sheet expanded) or a laptop; on a laptop, taps create no AudioContext even with `hakuba:sound` saved as on, and a `#rider=` link shows no dialog. The code that made sound or opened the card is deleted, so screen size can't bring either back.

**Boundaries.** *Out of scope:* the stored trip stats (nothing shows them now; a later change can drop them), the stamp moment's look.

## v1.15: The phone map's first load (2026-11-11, the owner's ask from a production screenshot)
**Objective.** On a phone the first screen is the map and the search card, not a credits bar and an empty sheet.

**Rules (phones, under `md`).**
1. **The sheet waits for a start.** With no start and Saved closed, the sheet is hidden; the top card stays. Any start brings it up collapsed: a picked search result, a shared link with `from`, a restored My hotel, a "Start here". Saved opens it without a start, and so do stops left by a cleared start. A `?mode=` link with no start keeps its mode. This narrows v1.9 rule 3: the 40 % peek applies once there is a start.
2. **The credits fold after five seconds.** They show on first display, as OSM's attribution guidelines require, then fold to the ⓘ, which reopens them. After that first display a new trip folds them again (J10); a shared trip link no longer folds them before it.

**Success criteria.** `e2e/sheet-needs-start.spec.ts` and `e2e/map-credits.spec.ts` pass. Laptops are unchanged.

## v1.16: Full screen on the phone, from the home screen (2026-11-20, the owner's ask)

**Objective.** On a phone the app fills the whole screen, like a native app, with no browser address bar or
tab bar taking map space.

**Decision.** iPhone Safari never lets a page hide its own bars (the Fullscreen API works only on iPad and
for video), so the only way on an iPhone is **Add to Home Screen**: the app then opens in its own window
(`display: standalone`). Android Chrome does the same from "Install app" / "Add to Home screen". This adds a
web app manifest and icons only: **no service worker and no offline mode** (that stays under "Ask first").
`standalone`, not `fullscreen`: iOS ignores `fullscreen`, and keeping the phone's status bar (clock,
battery) avoids putting the search bar under the notch, so no safe-area work is needed at the top.

**What changes.** `app/manifest.ts` (name, `start_url: "/"`, `display: "standalone"`, title-screen navy as
the splash background, PNG icons 192 and 512), `app/icon.tsx` and `app/apple-icon.tsx` drawing the idle rider
sprite on navy, and `metadata.appleWebApp` so iOS opens the home-screen icon as an app.

*Amended 2026-12-28 (the owner's ask):* the icons are the Instagram picture (@hakubaskimap: mountains on a contour-map
table), not the rider. They are PNG files: `app/apple-icon.png`, `app/icon.png` and `app/favicon.ico` for `<head>`,
`public/icons/` for the manifest, whose maskable icon is the picture at 80% on its own navy. The names, the splash
background and the other metadata stay.

**Known limit.** iOS keeps a home-screen app's storage apart from Safari's, so saved places made in Safari
don't appear in the home-screen app (and the reverse).

**Done when.**
- [ ] vitest: the manifest has `display: "standalone"`, `start_url: "/"` and a 192 and a 512 PNG icon whose
  `src` is a file of that size.
- [ ] On the dev server: `/manifest.webmanifest`, the icons it lists and the apple icon return 200 with the
  right content type and size; `<head>` has the manifest link, `apple-touch-icon` and
  `mobile-web-app-capable`.
- [ ] CI checks pass and the production smoke test passes after deploy.
- Not checkable here: the real Add to Home Screen on the owner's iPhone.

## v1.17: A low resting height for the sheet (2026-11-20, gap G1 in SPEC-maps-ios-ux)

**Objective.** With a trip or the ranked list open on a phone, the user can drag the sheet down to a low
height and get most of the screen for the map. Google Maps' place sheet rests at 143 pt of an 844 pt screen,
leaving 71% for the map. Our lowest is 40dvh, which leaves 33–39% (BC-L1 update, 2026-11-20).

**Rules** (phones only; from `md` up the sheet is a side card and nothing changes).
- Three states, `data-state` = `low` | `collapsed` | `expanded`. A route or a new destination still opens
  `collapsed`.
- A downward drag or swipe (> 30 px) goes one step down: expanded → collapsed → low. An upward one goes one step
  up: low → collapsed → expanded. A tap or Enter on the handle toggles collapsed ↔ expanded, and from low it
  goes to collapsed.
- `low` is 84 px: the handle and the first row. With a route (`slim`) that row is the ETA and Start, as on a
  landscape phone, kept to one line; otherwise it is the top of the sheet's content (the mode tabs). The body
  scrolls back to the top.
- New content in the sheet (Saved opened, a category list, another mode) brings a low sheet up to collapsed
  (`raiseKey`), so it never shows in an 84 px strip.
- From `md` up (a touch tablet) touch drags don't change the side card's state.
- Keyboard and screen-reader users don't reach `low`: it is a view convenience, and nothing lives only there.
- The map credits sit above whichever height the sheet has (84 px + 32 px when low). Since the 2026-11-23 UX
  panel (F1) the compass rises with them, so it stays the way back to north, and a touch phone hides the zoom
  buttons while the sheet shows (pinch zooms, as on a landscape phone since T6); with no start they stay.
  Known limit: on a landscape phone about 740×360, the 40dvh sheet (no route, bus, Saved) leaves the compass
  mostly under the top card.
- The handle in `low` reads "Expand directions", with `aria-expanded="false"`.
- Recorded change: a downward drag on a collapsed sheet used to do nothing except keep Safari's pull-to-refresh
  away (T79). It now lowers the sheet, and Safari still never sees it.

**Not in this change:** refitting the camera to the larger map when the sheet goes low (the route stays where
the 40% fit put it).

**Done when.**
- [ ] vitest (`tests/BottomSheet.test.tsx`): the transitions above for handle swipes, body drags and taps.
- [ ] e2e `layout-share.spec.ts`: a new state, L4 with the sheet swiped low, shows map ≥ 60% of the page at
  390×797 and 360×740, against 35% when collapsed, with the ETA on one line. The ETA and Start stay visible and on top (as in `small-phone.spec.ts`).
- [ ] e2e `map-credits.spec.ts` and `small-phone.spec.ts` still pass. A phone-size screenshot of the low sheet.

## v1.18: A two-row trip card (2026-11-20, gap G2 in SPEC-maps-ios-ux; the owner chose "Add destination in the sheet")

**Objective.** The trip card on top ends higher, so the map gets the rows it used. In directions preview the
card was 172 px against Google's ≈95 pt: a third row held "+ Add destination", the destination's ☆ and
★ Saved.

**Rules.**
- Two bars: row 1 is the rail, the From box and **★ Saved**, the same place it has in the one-bar card. Row 2 is
  the rail, the To box and the destination's **☆**. ⇅ stays to the right of both rows. No third row, on any
  screen.
- **"+ Add destination" moves into the sheet**, just above the Trip list (From, then the stops; only the stops since 2026-11-25, see v1.26), which is
  where the stop box it opens appears. Above, not under: at 360×740 two stops pushed it under the sticky ETA
  row (measured in review: its bottom at 732 px, the ETA row's top at 676). Its focus handling (TripPanel hands focus back to it after an edit) is unchanged.
- Recorded change: when the sheet is only its 84 px bar (a landscape phone with a route, or the low sheet of
  v1.17) Add destination is one swipe up away; before it was in the card.
- Recorded change: while Saved is open the sheet shows Saved, so Add destination isn't on screen. It comes
  back when Saved closes (v1.13 had it in the top card, where it also closed Saved).
- The expanded sheet's top limit follows the shorter card (`BottomSheet` 100dvh − 180 px, `route-geo`
  `TRIP_CARD_PX` 132), so the strip of map above an expanded sheet sits at 120–176 px.
- The To box's hint is "Where to?": "Search a destination" no longer fits the narrower box at 360 px.
- Trade-off, recorded: ★ and ☆ each take a 44 px slot beside the boxes (the touch-target minimum), so the boxes
  are 48 px narrower: 200 px at 360 px wide (was 248), 233 px at 393. Long names truncate sooner.

**Done when.**
- [ ] e2e `journeys/trip-card.spec.ts`: ★ Saved is right of the From box, ☆ right of the To box, and nothing in
  the card is below the To box. Add destination is inside the sheet, opens Stop 1, and is hidden while Saved is
  open. At 360×740 the To box is at least 200 px wide (was 220).
- [ ] e2e `layout-share.spec.ts` L4 at 390×797: top chrome ≤ 16% of the page (it was 21.6%).
- [ ] vitest: TripPanel shows the Add destination slot under the Trip list. The stops e2e and journeys still
  pass, or fail on main the same way.

## v1.19: The map runs under the status bar (2026-11-20, the owner's ask from an iPhone screenshot)

**Objective.** In the home-screen app the map fills the whole screen, the status bar included, as in Google
Maps. Today the page starts under an opaque status bar, which shows as a solid navy strip above the map.

**Rules.**
- `viewport-fit=cover` and `apple-mobile-web-app-status-bar-style: black-translucent`: the page draws under the
  status bar and the home indicator. The clock is white, so a dark fade (the status bar's height, pointer
  events off) keeps it readable over a light map.
- One set of insets, `--safe-top|bottom|left|right` = `env(safe-area-inset-*)` on `:root`, keeps controls out of
  the system areas:
  - the trip card sits `--safe-top` lower and the sheet `--safe-bottom` higher, both with `--safe-left|right`
    in landscape;
  - the expanded sheet's limit, the credits' lift and the map controls follow the same insets;
  - the navigation views pad their top bar by `--safe-top` (their bottom bars already pad by the bottom inset).
- The camera fit (`route-geo`: `mapPadding`) takes the same insets in px,
  read once from a probe element, so routes and pins stay clear of the moved panels.
- In a Safari tab the insets are 0 in portrait, so nothing moves there. In landscape a notched iPhone has side
  insets in Safari too, and is ≥ 812 px wide, so the md side card and its camera fit also take the insets.
- MapLibre's corner controls are moved with a selector scoped under `.maplibregl-map`: MapLibre's own
  stylesheet loads after ours and resets the corners to 0.
- Phone dialogs pinned to the bottom (ImportDialog, ListPicker) pad their buttons above the home indicator.

**Done when.**
- [ ] vitest: route-geo with `safe = { top: 47, bottom: 34 }` moves the fit's top and bottom by those amounts,
  and the pin rules use the moved edges.
- [ ] e2e `layout-share.spec.ts`, iPhone insets simulated by setting `--safe-top: 47px; --safe-bottom: 34px` at
  390×844: the rows behind the status bar (0–47) are map; the card's top is ≥ 47 px; the sheet's bottom is
  ≤ 844 − 34 (and within 8 px of it); L4-low map ≥ 70% of the screen. Measured: 73.8% (Google's place sheet: 71%).
- [ ] Owner's check on the real iPhone (home-screen app): map behind the clock, clock readable, nothing under
  the notch or the home bar.

## v1.20: No band below the map in the home-screen app (2026-11-20, the owner's iPhone screenshot)
After v1.19, the owner's iPhone home-screen app showed the map behind the clock but a 47 pt
band of page background below the sheet: iOS lays the page out one status bar (47 pt)
shorter than the 844 pt screen, so every `fixed inset-0` layer stopped early.
- `trackViewportGap` (lib/safe-insets) sets `--viewport-gap` on `<html>`: the screen's
  height minus the page's, capped at the status bar's height, and only where
  `navigator.standalone` is true (iOS home-screen apps; Android's screen also counts its nav
  bar). One unlayered rule in globals.css extends every `.fixed.inset-0` layer by it.
- Done when: unit tests for the gap; the e2e "home-screen viewport short by the status bar"
  (797 px viewport on an 844 px screen) sees `main` 844 px tall, and fails without the fix.
- The bottom sheet (its own `fixed` layer) moves down by the same gap, so it stays right above
  the home bar and the credits stay above it. iPad Split View (window narrower than the
  screen) gets no gap. Owner's check on the real iPhone is the last part of done.
- Not ours: the frosted strip behind the clock is drawn by iOS; the app has no blur.

## v1.21: A viewport check page for the owner's iPhone (2026-11-20)
v1.20's fix didn't change the owner's phone: the 47 pt band stayed, so one of the numbers it
relies on reads differently on the device, and Chromium can't show which. `/viewport-check`
prints what iOS reports (standalone, screen, inner, visualViewport, safe insets, the gap)
and draws one coloured column per CSS height (inset-0, 100vh/lvh/dvh/svh, inset-0 extended
by the top inset), so a screenshot from the home screen shows which reaches the screen's
bottom. A button hides the status-bar fade, to see whether the frosted strip is iOS's own.
Diagnostic only; removed once the band and blur are fixed.

## v1.22: The band, take two, and a sheet on the bottom edge (2026-11-20, the owner's iPhone)
v1.20 changed nothing on the owner's iPhone. `/viewport-check`, read in a Safari tab, showed
a tab's top inset is 0 (and its viewport 145 pt short, for its toolbars). Not measured in the
home-screen app itself, so v1.20's `navigator.standalone` gate is the likely cause, not a
proven one. The gate is now the shortfall itself: on Apple's WebKit (`navigator.vendor`),
when the viewport is short of the screen by exactly the top inset (±1 px), the layers extend
by it; any other shortfall (a tab, a shorter window) gives 0. Measured again 1 s after load.
- Google Maps layout: on phones the sheet sits on the screen's bottom edge, full width
  (inside the side insets); `pb-(--safe-bottom)` keeps its content above the home bar and
  every phone height adds that padding back, so the sheet's top edge stays where it was.
- Done when: the e2e sheet bottom is the screen's bottom (844) with 34 px padding, in the
  notch simulation and in the short-viewport one; the unbroken map band with the sheet low
  stays ≥ 63% (the docked sheet now covers the strip of map by the home bar). Owner's check
  on the real iPhone is the last part.
- Open: the frosted strip behind the clock is drawn by iOS, not the app.

## v1.23: Collapse the side panel on a laptop (2026-11-20, BC-L2)
The owner asked for Google Maps' layout on the laptop too. Measured (BC-L2): Google's directions card is
408 px wide and full height, like our 384 px card, so the split already matches; the gap is that Google's
card can be collapsed and ours can't, so a trip always hides 400 px of map.
- From `md` up, a "Collapse side panel" button (24 × 48; 44 wide on touch screens, growing outward) sits
  just outside the card's right edge, centred on the card,
  `aria-expanded` and `aria-controls` set. Pressing it slides the card left out of the window and makes
  its content `invisible` (so Tab skips it); the button stays, now "Expand side panel", at the window's left
  edge, right of the safe-area line (a landscape iPhone's notch). Pressing it again brings the card back. Focus stays on the button.
- The camera doesn't move on either press (as Google's). Whatever opens inside the card brings it back: a
  new destination (`collapseKey`), a new route (`revealKey`, e.g. "Start here" from a pin), and new content
  (`raiseKey`: Saved from a saved marker, an imported list).
- Phones (below `md`) are unchanged: the button is not rendered there (`hidden md:flex`).
- Done when: BottomSheet unit tests cover the toggle, its labels and the reopen on a new destination;
  `e2e/side-panel.spec.ts` at 1440×900 shows a tap at the card's old centre lands on the map after
  collapsing, the expand tab is on screen and on top, the map's centre is unchanged, and expanding brings
  the card back; on a touch 844×390 screen with a 47 px notch the tab sits beside the card, and once
  collapsed it rests right of the notch, on top. Not done: durations on the mode tabs (cluster G).

## v1.24: Each mode tab shows its travel time (2026-11-20, BC-L1 + BC-L2)
Google Maps' mode row shows every mode's duration, on the iPhone (BC-L1: 🚗 7 min · 🚌 23 min · 🚶 40 min)
and on the laptop (BC-L2), so modes can be compared without switching. Ours showed a time only for the open
tab. Cluster G's candidate, now taken for drive and walk.
- With a start and a resort or pin destination, the Drive and Walk tabs read "🚗 Drive 8 min" and
  "🚶 Walk 11 min" (`formatDuration` of the primary route, through the trip's stops when there are any).
  Shown on every tab, Bus included (the drive and walk targets are the resort, not the bus stop). On
  phones (below `sm`) the word is screen-reader only once a time shows, so "🚶 1 h 36 min" fits 320 px, as
  Google's phone row shows icon and time.
- Both routes are asked for with the route panel's own query key, so the open tab's route is one shared
  request and switching tabs then shows its route at once, from the cache. Extra Valhalla requests (our own
  server, no cost): one per trip in drive or walk mode, two in bus mode (drive and walk to the resort), and
  the hidden mode refetches when the browser tab regains focus, as the panel's own route does.
- Times need one place for every mode. Drive heads for the ranking's nearest entrance and the others use the
  first until a ranking is cached, so a resort with several entrances (Happo-One, Goryu) shows times once the
  ranking has loaded, which happens in drive mode (review of #106). Not shown: for such a resort before that, for a Food or Konbini list (the destination there is picked per mode, so another mode's time
  would be to a different place), while loading, or after an error (the tab stays as it was). The Bus tab
  keeps its plain label: its time depends on the timetable choice.
- Done when: MapShell tests show both times on the tabs for a resort with one shared drive request, none for
  a Food place, none for a two-entrance resort with no ranking; `e2e/mode-tabs.spec.ts` fits 320 px with a
  walk over an hour, and the 384 px side card at 1280×800; a two-entrance resort hides the times again when
  the start moves in Walk (the ranking's placeholder is the old start's); the route panel still asks for the
  open mode's route.

## v1.25: An ordinary status bar ends the band and the blur (2026-11-20, the owner's iPhone screenshots)
After v1.20 and v1.22 the home-screen app still showed a 47 pt band below the sheet, and a blurred dark strip
behind the clock. Both come from v1.19's `black-translucent` status bar: iOS lays that app out one status bar
short (the band, which two measured patches didn't remove on the owner's phone), and draws the clock white
over the map, so iOS's frosted strip and our dark fade sit over it (the blur). Google's app has a dark clock over
a clear map; a web app can't (`black-translucent` is the only style that draws under the bar, and its clock is
white).
- `statusBarStyle: "default"`: the page starts below an ordinary, opaque status bar and reaches the screen's
  bottom, as a Safari tab does. The fade behind the clock goes (nothing runs under the bar to fade). The map
  no longer shows behind the clock, the 47 pt that the clock covered anyway.
- The bar is a solid strip, so its colour is set: `theme-color` `#eef3f7`, the page's background and the
  manifest's `theme_color`, with a dark clock. Before v1.19 this style showed a navy strip (the owner's
  complaint then); whether iOS paints the bar from `theme-color` or from the manifest is unknown, so the
  owner's phone decides (review of #108). If it is still navy, the next thing to change is the manifest's
  `background_color` (the icon's navy; Android's splash screen uses it too).
- `--viewport-gap` stays: it is 0 unless the shortfall equals a non-zero top inset, which this style shouldn't
  produce. Removed once the owner's iPhone shows no band.
- Done when: e2e reads `default` in the status-bar meta, `#eef3f7` in `theme-color`, and finds no fade; on the
  owner's iPhone the home-screen app shows no band and a light bar, and `/viewport-check` opened from it reads
  safe top 0 and `--viewport-gap 0px` (if iOS still reported a 47 pt top inset here, the gap code would push
  every layer 47 pt past the bottom). Whether iOS re-reads the style at launch or only when the icon is added
  is unknown: if the old look stays after closing and reopening the app, remove the icon and add it again.

## v1.26: The sheet shows the answer first (2026-11-20, the owner's Google Maps screenshot, BC-L1)
The owner's screenshot of Google Maps' iPhone route preview: under the mode row with times, the sheet shows
the answer (time, arrival, distance) and Start, and nothing else above the fold; its map gets 422 pt (50%) of
the 844 pt screen. Ours (the owner's screenshot, Bus tab) gave the peek to planning controls: a second
"Dropped pin" row, the date box with its label above it, Night bus and a notice; its map got 321 pt (38%).
- Drive and Walk: the directions (ETA, arrival, Start, then steps) come right after the mode tabs, before the
  trip list and the Resorts / Food / Konbini picker. Walk had them last.
- The trip list (its From row until 2026-11-25, stops and "+ Add destination") follows the answer; in Bus it follows the
  options. With stops it leads, above the answer: it is what the user is editing, and v1.18's "Add
  destination in the collapsed sheet with two stops" holds. The answer moves, the list keeps its place in the
  tree (a moved list remounts and loses its focus after a stop is removed). ~~Its From row repeats the top card's From but stays: it holds the start's ★ once a destination
  hides the place card (review of #109), and the journey e2e specs use its ✕.~~ *Amended 2026-11-25 (the
  owner's ask):* the From row goes in Walk and Bus; the top card's From box is the start, and its ✕ clears it.
  The start is saved from its place card (one bar, before a destination) or from a dropped pin's card.
- Bus: "Leave after" sits beside its date box, not above it (one row fewer before the options).
- Not taken: Google's title row and its share/filter buttons; Start, Add stops and Save as one button row
  (our Start sits in the sticky ETA row, ★ beside the top card's To).
- Done when: ModePanel tests put the ETA before the picker in Walk and before the trip list in Drive, and
  Bus's options before the trip list; e2e journeys, saved, stops, bus, sheet-needs-start and small-phone
  fail only where main does.

## v1.27: A slimmer trip card (2026-11-20, the owner's Google Maps screenshot)
Google's From/To card in the owner's screenshot is ≈95 pt: two rows with a divider and no gap. Ours was 112 px:
8 padding, a 44 px box, an 8 px gap, a 44 px box, 8 padding. The boxes stay 44 px (touch targets, T75), so the
padding goes to 4 and the gap to 2: 98 px, 14 px more map in every phone state with a trip.
- `TRIP_CARD_PX` (route-geo, the card's bottom plus frame and margin) 132 → 118, and the expanded sheet's
  reserve 180 → 166 px with it. Landscape constants stay (an overestimate only leaves more room).
- Done when: layout-share L4 top chrome ≤ 13.5% at 393×852 (it was ≤ 16, measured ≈14.6%); route-geo tests
  use 118; the From/To connector dots still sit between the two markers.

## v1.28: The home-screen app fills the screen (2026-11-20, read on the owner's iPhone)
v1.25's `default` status bar didn't end the band. Read through Web Inspector from the re-added home-screen
icon (iOS 27.2.1, iPhone 12, 390×844): `standalone` true, status-bar meta `default`, yet safe-area top 47 px
and `innerHeight` 797. iOS still runs the app under the clock and lays it out one top inset short, and it
draws nothing below that edge, so v1.20/v1.22's `--viewport-gap` (which moved our layers to 844) could never
show there. Field reports name it WebKit 301108 (iOS 26+ home-screen apps).
- `@media (display-mode: standalone) { html { min-height: min(100lvh, calc(100% + env(safe-area-inset-top))) } }`:
  a root taller by the top inset makes iOS size the page to the screen. Injected live on the owner's phone:
  `innerHeight` 797 → 844, `main` 0–844 and the sheet 472–844 once the gap was 0. The `100lvh` cap keeps a
  device with no top inset from scrolling.
- `--viewport-gap` (v1.20/v1.22) is deleted: it never showed on the device, and iOS can grow the page
  without a `resize` event, so a stale 47 px gap would push the sheet below the screen (review of #112).
  The sheet sits at `bottom-0`; the Chromium simulation of the short viewport goes with it.
- Done when: `e2e/standalone-height.spec.ts` finds the rule with a value the browser accepts (Chromium can't
  emulate standalone); after deploy, the phone's home-screen app reads `innerHeight` 844 and `scrollHeight`
  equal to it (`/viewport-check`) on a cold launch, after rotating, and after coming back from the
  background, and shows no band.
- Open: the blur behind the clock. With iOS keeping the app under the clock whatever the meta says, the strip
  is iOS's; next step is a screenshot from the phone to see what it is.

## v1.29: Extend the live map behind the Home Screen clock

Request a translucent iOS status bar and draw the live map up to the top edge. Keep the
search box 8 px below the reported safe area and retain v1.28 root sizing. Pass when
the pixels behind the clock change with the canvas and the search stays at its original
position. Verify native blur, clock readability and the bottom edge on a cold iPhone launch.

## v1.30: The Maps look, deletion first (2026-11-23, the owner's call after the 2026-11-23 UX review)
The UX review found game pieces that break [docs/ux/google-maps-workflows.md](../ux/google-maps-workflows.md)
(the "Immediate map" rule) or fight the map. Google Maps stays the interaction model. Three small PRs, in this
order, so the ski-runs layer (SPEC-ski-runs) is tuned once on the final basemap and route colours:
1. **No title screen.** A bare visit opens on the map: no dialog, no cookie (`hakuba_title` and `?skip-title`
   go), and focus starts at the top of the page, so the first Tab reaches the search box. Retires v1.6's title
   screen here and in SPEC-game-theme.
2. **A plain basemap.** MapLibre loads OpenFreeMap's style URL directly: the `gameStyle` recolour
   (`lib/game/map-style.ts`, `use-game-style.ts`) goes, and with it the extra style fetch before the map draws.
   Liberty, unless its green woods clash with our pins and labels in before/after screenshots at 375×812 and
   1366×850; then Positron. Retires SPEC-game-theme "Map style" (the recolour).
3. **A blue route line.** The chosen drive route is solid `#185fc6` (the app's primary blue) over a darker blue
   casing; walking is a dotted line in the same blue; alternates stay dashed grey; the covered part and the
   highlighted step are unchanged. Retires SPEC-game-theme's "dotted trails" route lines.

Out of scope here (a later batch, `tasks/todo.md`): stamps as "Visited ✓", the hero sprite, the flag, world
badges and sprites, a new app icon.

**Acceptance**
- [x] e2e: a bare visit shows the map with no dialog, and the first Tab focuses the search box.
- [x] No `TitleScreen`, `hakuba_title`, `skip-title`, `gameStyle` or `useGameStyle` left in `apps/web`.
- [x] Before/after screenshots at 375×812 and 1366×850 in the basemap PR, with the style picked from them (#133: Liberty).
- [x] The route layers' snapshot shows the blue line and casing; `route.spec`, `pilot.spec` and a screenshot pass.

## v1.31: A keyboard pick lands on its answer (2026-11-23, a11y review of the UX panel)
A keyboard user who pressed Enter on a ranked resort saw the sheet scroll up to the new ETA while focus stayed
on the card, now below the window; nothing was announced, and the route options were 41 Shift+Tabs back.
- **The ETA line is the sheet's answer.** When the sheet scrolls back to it (a route appears, or a phone
  sheet comes down) and focus was below it inside the sheet (a ranked card, a food row, a route option), focus
  moves to the ETA line, which a screen reader then reads. Focus above it (a mode tab, a stop box) or outside
  the sheet (a tap on the map) stays where it is. The line is a polite live region, so a route that changes in
  place (another option, a mode from the cache) is announced too.
- **Directions** (amends v1.13 rule 3): the empty From box takes focus, since the start is what is typed next.
  Which box the place moves to is unchanged.
- **Mode tabs:** the tablist is named "Travel mode", and the emoji are hidden from screen readers, so a tab
  reads "Drive 8 min" (v1.24's visible labels are unchanged). The times are full strength: 6.0:1 on the open
  tab and 6.6:1 on the others, from 4.0:1 and 4.2:1.

**Acceptance**
- [x] MapShell tests: a ranked card picked by keyboard hands focus to the ETA, a live region; a resort tapped
  on the map leaves focus alone; a mode tab keeps focus when its route appears; Directions focuses the empty
  start box. ModePanel test: a tablist "Travel mode" with tabs "Bus", "Drive 8 min", "Walk 11 min".
- [x] e2e (`side-panel.spec.ts`, 1440×900): Enter on the Iwatake card focuses the ETA, in view, and the next Tab
  reaches the route options.

## v1.32: Back undoes the last panel step (2026-11-24, UX panel 2026-11-23, cluster B of the 2026-11-03 review)
From a page before the app, one Back (or the iOS edge swipe) left the app after a planned trip, an open Saved
panel or live navigation, because the URL mirror only replaces the current entry. Each step below now owns one
history entry through `useBackToClose` (T76), so Back undoes the newest one and stays in the app:
- **Live navigation:** Back ends it, as Exit navigation does; the trip stays.
- **Saved panel:** Back closes it; the trip stays.
- **A destination chosen in the app** (a resort, a food row, a point, a tapped bus's resort; only the one the
  open tab shows, so a resort hidden by the Food tab is no step): Back clears it, as the To box's ✕ does, and
  the start stays. Only the first one pushes an entry: changing it, the mode or the start
  adds none, so Back never steps through every pick (amends T76's "selection does not push"). A destination the
  link brought is where the user arrived, so it adds none and Back leaves the app.
- Closing any of these in the app takes its entry back, so no stale Back step is left. Forward restores nothing.

**Acceptance**
- [x] e2e (`back-button.spec.ts`): from `/robots.txt`, Back closes Saved, ends navigation (phone), and clears a
  resort picked in the list after a mode change; "Go here" in Saved leaves one step; Remove destination takes its
  step back; the next Back leaves the app.

## v1.33: Bus and Walk only (2026-11-25, the owner's ask)

**Objective.** The app is for skiers without a car, so the 🚗 Drive mode goes. Bus and Walk keep working as before.

1. The mode tabs are 🚌 Bus and 🚶 Walk, and the planner opens on Walk. An old `?mode=drive` link opens on Walk.
2. The ranked resort list (sort, filters, date) moves from Drive to Walk, where the plain resort picker was. It sorts
   by walk time to each resort's nearest entrance (`walk_time`), and "Max drive" becomes "Max walk" (`?maxWalk=`).
   Walk now heads for the ranking's nearest entrance, which before only Drive did.
3. Only the Walk tab shows a travel time (v1.24); the Bus tab's answer is its departures.
4. If the ranking fails, Walk shows the plain resort picker instead, since choosing a resort needs no ranking.
5. Road routing stays only for the bus: its road path on the map (API mode `bus`) and piloting along the bus line.
   The pilot's old drive settings serve that line unchanged, and its screen shows 🚌 there.
6. The car sprite, the drive pose and the rider's drive km go. An old save that has `km.drive` still loads.

Earlier sections that mention Drive are kept as history.

**Done when** `rg -i drive apps/web/src services/*/src` finds no mode, field or label, the web unit tests and
the changed e2e specs pass, and the API rejects `mode=drive` with 422.

## v1.34: Resorts only (2026-11-25, ADR-0010)

**Objective.** The app focuses on resorts, so the restaurant and konbini destinations go
([ADR-0010](../adr/0010-drop-restaurants-and-konbini.md)). Resorts, lodging, free points, stops, Bus and Walk keep
working as before.

1. Walk shows the ranked resort list, or the plain resort picker when the ranking fails, with no picker above it.
2. The place card holds Directions and Save, in Walk and Bus alike (v1.13 rule 2 had Ski, Food and Konbini too).
3. An old link's `cat=` and `dest=poi:…` are ignored: it opens with its start and no destination. A saved place of
   kind `poi`, a shared list's `poi` rows and a recent search of kind food or convenience are dropped on read; the
   rest of the saved state still loads.
4. The Google Places loader and its rating card go, so no Google Maps Platform call is left.

Earlier sections that mention food, konbini or POIs are kept as history.

**Done when** no POI code is left in `apps/web/src`, the web unit tests pass (each rule in 3 has one), and the changed
e2e specs pass.

## v1.35: Sort bus options, and show the door-to-door time (2026-11-27, the owner's ask)

1. A **Sort** box beside Free shuttles only offers **Earliest arrival** (the default) and **Shortest walk**. It sorts
   the options the API returned, within each resort and in the list to a place; the Night bus list has no sort.
   - Earliest arrival: the arrival at the place (or at the resort stop), then the shorter walk. A trip whose stop
     times aren't published has no arrival, so it keeps its place in the API's order (departure order to a place;
     last for a resort, as the API ranks them), since it may still arrive before a later timed trip. The trips with
     an arrival are sorted into the other places. For a resort this is the API's order unchanged.
   - Shortest walk: the walk to the stop plus the walk from the stop to the place, then the trips with an arrival
     (earliest first) before those without.
2. The bracket after a timed option's times is walk + ride (+ the walk to a place), not the ride alone. The
   journey's "Line X · N stops · M min" stays the ride alone. Waiting isn't counted.
   *Amended 2026-12-28 (v1.45):* the total runs from leaving for the bus to the door.

**Done when** `tests/BusPanel.test.tsx` ("sort and total time (v1.35)") passes and the bus and touch-target e2e
specs still pass.

## v1.36: Route numbers and a link to each option's timetable (2026-11-27, the owner's ask)

1. A bus option's badge and its journey line show the route as the operator prints it (V1, V2, G4…), not only the
   line letter, so a rider can find the trip in the operator's table.
2. The chosen trip's journey links the official timetable image or PDF the trip was read from (`sourceUrl`, the
   asset URL in `data/bus/sources.json`), marked "(PDF)" for a PDF. The link is sent only when the manifest's season
   is the timetable's season, because the operator reuses image names (E.jpg) each season; otherwise, or when the
   page no longer lists the file, the API sends `null` and the link is left out.
3. No thumbnail: three V2 periods come from the 5 MB season PDF, which has no image to show, and the images are
   400–500 KB each on a phone's data.

**Done when** `tests/BusPanel.test.tsx` ("numbers each option by its route…", "shows no timetable link…") and
`services/api/tests/bus/test_query.py` ("…links the official timetable…") and `tests/bus/test_store.py` pass.

## v1.37: The mountain and the snow at a glance (2026-12-22, Phase 2)

What each card shows is in [SPEC-snow-presentation](SPEC-snow-presentation.md); colours and sizes in `DESIGN.md`.
This replaces earlier rules here where they differ:

1. With no trip, the phone's sheet has three heights: 18% (the next departure), 52% (the board; 40% on a phone on its side, so the map credits stay clear) and 92% (the
   ranking). With a trip the heights of v1.17 and v1.26 stay.
2. A resort's pin is its name and its reported depth. No weather, world badge or model depth; closed is grey with a
   dot. The world and the stamp are on the resort's page.
3. A ranking row opens the resort's card from its own button; choosing the row still sets the destination. The rows
   have no Details fold: those facts are on the resort's page.
4. Bus options are 56 px rows that lead with the minutes left; the chosen one shows the whole time at 32 px over a
   bar of its legs.
5. From 768 px the panel is a 380 px column over a full-width map, and a resort's card opens in it.
6. Offline, a 28 px strip on top replaces the banner.

**Done when** the unit tests, the full e2e and the visual baselines (`apps/web/e2e/visual.spec.ts`) pass.

## v1.38: Room for the map on a short phone (2026-12-23, the owner's iPhone screenshots)

In Chrome on the owner's iPhone the two toolbars leave the page 390×675. With a start set the top card had three rows
(158 px), and a row of five buttons lay over the resort labels. With a resort's card open, 21% of the page was map.
From 768 px wide the layout stays, but for rule 7; only "Plan route" now drops a chosen category, and a search closes the layers menu.

1. Away from home (a start, a trip, Saved, a searched place or an open card) the categories fold into the search panel:
   they are its first row, above the recent places. A category goes when its row folds or the panel closes without a
   pick, so nothing filters out of sight.
2. While a card is open at the bottom, the top is one row: the place card's Directions and Save wait until it closes.
3. The map's buttons (layers, table, my location) are one strip at the right edge; below 640 px of height it lies as a
   row. A route's ends are fitted clear of it. The open layers menu closes when a search starts. The rider badge is only
   a picture, and is left out below 760 px.
4. Away from home the language button is in the layers menu, on its foot (SPEC-hakuba-table T11). At home, where a first visitor starts, it stays on the map.
   On an upright phone it stands to the left of the strip: under it, the sheet of the start page covered it (2026-12-29).
5. On a touch phone the compass shows only while the map is turned; a tap on it turns the map north and it goes.
6. A resort card's buttons share the row by the length of their words, so "Full report" stays inside its button at 320 px.
7. A searched resort, or one that is the start, is one line in the top card: name, status, one depth (a model's says so)
   and the summit's temperature, the numbers its page opens with. The line opens that page, which has the lifts, the
   heights and every source, and has the focus back when it closes. The search box's ✕ is the only ✕. Before, the card was 347 px of a 675 px page, and said
   "Open" where the page said "Partly open". From 768 px, over the table, the side panel makes room for it: it hung out
   of the panel, over the map.

| Map a finger can reach, of the page | 390×675 | 390×844 | 320×568 |
|---|---|---|---|
| Resort card open, with a start | 21% → 39% | 36% → 50% | 16% → 36% |
| Start set, ranking | 29% → 38% | 34% → 42% | 22% → 33% |

**Done when** `apps/web/e2e/phone-room.spec.ts` and the full e2e pass.

## v1.39: What a cold load shows, and what the edges cut (2026-12-26, physical test)

1. On the table a resort's label waits for two things: the terrain it stands on and its number. Until the terrain is in,
   the dark stage says "Loading the mountains…". Neither wait is for ever: the map shows without its terrain after 6 s,
   and a name shows without its number 8 s after that. A saved place's star waits for the terrain too, and
   both fade in with it: on a slow device that fade takes seconds.
2. A value on its way is a grey bar (`Waiting.tsx`), in the lists, the resort card's snow and the table's line. "—" is
   kept for a value nobody reported.
3. From 768 px the flat map's opening view moves south, and out if it must, by just enough for all ten labels to stand
   over the credits (`flatValley`). A phone keeps its view.
4. While the layers menu is open, the language button is its last row, in every width. The menu is wide enough for the
   Japanese words on one line.

**Done when** `apps/web/e2e/loading-and-edges.spec.ts` passes.

## v1.40: One walk, one time and distance (2026-12-28, defect on production)

**The defect.** Happo-One to Goryu read "1 h 5 min · 5.5 km", then "58 min · 4.9 km". Both were right, for two entrances:
Escal Plaza, listed first, and Iimori, the nearest. Walk was routed to the first until the ranking answered, seconds
later. With a ranking filter that left Goryu out, it stayed on the first.

1. A walk to a resort ends at its entrance nearest on foot from the start. `/api/matrix` says which, asked for that resort
   alone, so the ranking's filters don't decide it (this replaces v1.33 rule 2's "the ranking's nearest").
2. Until it answers there is no route, marker or time: the panel says "Finding route…". If it fails, the walk goes to the
   first entrance. With the start cleared, the flag stays at the entrance it was at, so the map doesn't move.
3. The panel, the Walk tab, the map's chip and the arrival time read the same route, in Bus mode too for the tab. The
   ranked list's walk times come from the same engine.

**Done when** `apps/web/e2e/route.spec.ts` ("one walk shows one time and distance") sees one figure from the first to the
last, with a filter and without.

## v1.41: Trips with a change of bus (2026-12-28, defect on production)

**The defect.** `/api/bus/journeys` had answered with changes since 27 December, and the app never asked it. Hakuba Cortina
to Jigatake said "No more shuttles to this resort", though V2 and then V1 get there.

1. With a destination in Bus mode, the app also asks `/api/bus/journeys`, with the same start, time and free-only box.
2. **With a change of bus** lists up to three trips that change: all of them when no direct bus goes, else only those that
   arrive before the soonest direct one. The first is open, with each line, stop, time and change.
3. "No more shuttles" is said only once both answers are empty. While the second is on its way, or if it fails, the panel
   says that and no more than "No direct shuttle".
4. A walk from or to the address shows `durationS`, the same time as everywhere else. A walk between two buses shows the
   slow end of its range, "up to", because the trip is planned on it.
5. "≈" marks a road-time estimate, as on a direct bus.

**Not in it:** drawing these trips on the map, and Start. They are read, not selected.

**Done when** `apps/web/e2e/bus-changes.spec.ts` shows the trip from the live timetables, in English and Japanese.

## v1.42: Whole names in the route panel (2026-12-28, audit #312, U1 and U6)

**The defects.** From and To cut a long name with no sign of it ("White Resort HAKUBA SANOSAKA" needs 262 px of 180 on a
390 px phone), and showed English names on the Japanese page. The list cut "~ 43 min walk". Remove destination, in a trip
begun with Plan route, left two boxes.

1. A search box that isn't focused shows its text on two lines when one is too short, and an ellipsis after that. While
   it is focused it is an ordinary input. The stops, the route's "via …" and the resort list's names and walk times wrap
   the same way.
2. From, To, the stops and the place card name a place in the page's language when it has a Japanese name, and follow the
   language button. A place's `name` stays as it is, since buses and links are matched by it. A place saved before this
   version has no Japanese name and keeps the one it was saved with.
3. Remove destination with a start set closes Plan route's two boxes, and an armed map picker with them. With no start the
   two boxes stay. The browser's Back still undoes one step: it empties To and leaves the boxes.

**Done when** `apps/web/e2e/journeys/route-panel.spec.ts` passes on a laptop and at 390×844.

## v1.43: A script that doesn't arrive (2026-12-28, issue #312 R1)

**The defect.** React starts only once all 14 scripts named in the HTML have run. With any one of them refused (production
answers 403 now and then, R16), the page stayed on "Loading the mountains…" for ever, and `error.tsx` never showed.

1. A small script inside the HTML (`apps/web/src/lib/boot-watchdog.ts`) needs no other file. When a script fails before
   the app runs, it reloads the page **once**. If that fails too, it shows "The map didn't load" with a Reload button, in
   English and Japanese at once.
2. `sessionStorage` remembers the reload until the app has started. Without that memory, or offline, the button comes at
   once: never a second automatic reload.
3. A script that never answers counts as failed after 60 s in which no other script arrived; a page that has loaded
   everything and still hasn't started, after 20 s. Only seconds with the tab visible and the page responsive count.
   If the app starts after all, the screen goes away.
4. It acts on the map page alone. `/parchment`, `/today` and the others are as they were.
5. The map's own scripts load after React starts, so `error.tsx` reports those. Its "Try again" did nothing for them:
   on the map page it now reloads.

How close a healthy load came to the limits (production build, Chromium, the slower of 1280×720 and 390×844):

| Load | App starts | Longest silence while loading (limit 60 s) | After the load event (limit 20 s) |
|---|---|---|---|
| CPU 20× slower | 9.2 s | 1 s | 3 s |
| 400 kbps, 400 ms, CPU 6× | 8.5 s | 1 s | 0 s |
| 100 kbps, 800 ms, CPU 6× | 30 s | 4 s | 0 s |
| 50 kbps, 1 s, CPU 6× | 58 s | 10 s | 0 s |

**Done when** `apps/web/e2e/boot-watchdog.spec.ts` passes.

## v1.44: Japanese all the way, and the changelog (2026-12-28, audit issue 312, U2 and U4)

1. What the app writes itself is in `en.ts` and `ja.ts`, MapLibre's button names and the credits' labels included
   (`use-map-language.ts`). A change of language changes them on the map that is there: MapLibre takes its `locale` only
   when a map is made, and a new map would lose the view.
2. **English on purpose in Japanese:**
   - `3D`, which is the Japanese word too. The looks Alpine, Relief and Sport are アルペン, 起伏 and スポーツ.
   - Copernicus' notice, in the credits and on `/today`: its licence wants the sentence as it is. `/today` says in
     Japanese, before it, what the terrain is made from.
   - Names of sources, stops and places that have no Japanese name in the data, and the share cards (SPEC-share-cards).
   - `/privacy`, and the tools' descriptions on `/connect`, which come from the MCP registry.
3. `/changelog` is `CHANGELOG.md`, read when the page is built. Its link is on the foot of the layers panel, beside the
   parchment map's. The Japanese is in `apps/web/src/lib/i18n/changelog-ja.ts`, by the English line it translates: a new
   or reworded line shows in English, and the page says so, until its Japanese is added.

**Done when** `apps/web/e2e/japanese.spec.ts` passes on a laptop and on a phone.

## v1.45: What the feature test found (2026-12-28, the owner's yes)

Every feature of the live site was tried in two browsers and on a simulated iPhone. These eleven were wrong or missing.

1. **"Open" at night.** The badge read the season's dates, not the hour. See SPEC-snow-presentation.
2. **After the last bus** the home panel gives the next service day's first one (`nextFirstBus`), and a stop's card
   tomorrow's first at that stop.
3. **A trip's total** counts from leaving for the bus, direct or with a change, not from the time typed in "Leave after".
   When the walk leaves less than three minutes at the stop, the row says so in the tag's place.
4. **Tags.** "Earliest" and "Least walking" are each on one row at most, and the other rows have none. "Easiest" is gone:
   it was on every row the other two were not.
5. **No WebGL 2:** the page says the browser can't draw the map, instead of loading for ever.
6. **Hotels** have a switch in the flat map's layers, and smaller dots until zoom 16. Bus lines carry a white stripe,
   which no run has, because their colours come close to the runs' red and green.
7. **Paying:** the bus panel says the V1/V2 Hakuba Valley Shuttle takes no cash, with the operator's page.
8. **The morning brief** (`/today`) is linked beside the home panel's snow.
9. **Hints** in the search, From and To boxes have a colour of their own. They took half of the text's, which is
   transparent at rest since v1.42.
10. **The stop to get on at** wraps in a bus row instead of being cut.
11. **A line chosen under the parchment** brings the map back into view.

**Done when** `apps/web/e2e/trust-fixes.spec.ts`, `apps/web/e2e/placeholders.spec.ts` and the unit tests pass.

## v1.45.1: the next bus in sight (2026-12-29)

On the owner's iPhone (390 × 675 of page) a bus trip opened with its options on four rows, and the first departure was
below the fold. Under 768 px they are one row that scrolls sideways, as in Google Maps: Leave after, Plan return, Night
bus, Free shuttles only, Sort. Each is at least 44 px high. A wider window wraps them as before.

**Done when** `apps/web/e2e/four-maps-phone.spec.ts` finds the first departure on the screen with nothing scrolled.

## v1.46: Leave by (2026-12-29, issue #312)

The largest text on an expanded direct or transfer trip is the first boarding time minus the walk
to that stop, in JST. Round down to a whole minute and the displayed boarding walk up. Keep the
date when the walk starts the day before and the ≈ for a road estimate. Omit this deadline for an
unknown boarding time or walk. The walk, boarding time, timetable and total remain visible.

## v1.47: Adult fares (2026-12-29, issue #312)

Direct and night departures and each expanded transfer leg show the adult fare from the selected
timetable, including free services and any pass exemption. Omit unavailable prices in old saved
responses. Do not sum ride prices. The [operator](https://www.hakubavalley.com/en/access_en/shuttlebus_en/#shuttle_pay)
confirms cashless V1/V2 payment, with transfers within an hour of online payment on presentation of
the confirmation or receipt. Tap payments cover one ride. Checked 2026-12-29.

## v1.48: Offline pack (2026-12-29, issue #312 S3)

Map layers links to `/offline`. Show the size of the two validated terrain archives and seven fixed
data responses on this device, with their individual save dates in JST. Older files without a
timestamp say so. These dates do not replace provider times. The total excludes the app, browsing
history, street tiles and personal trips. Save again refreshes the public files, repairing missing
or truncated terrain. Failed downloads retain earlier copies and surface a warning. Ask visitors
to check the map in airplane mode at the hotel.

## v1.49: New snow strip (2026-12-29, issue #312 S2)

Full resort reports show the previous five JST dates of reported snowfall, today's resort figure
or labelled 24-hour estimate, and the existing three forecast ski days. Retain each report's time
and distinguish zero from an absent measurement. The three buttons explain each term and provider,
including the overlap of today's forecast with the current date. No total joins these periods.

## v1.50: Cameras (2026-12-29, issue #312 S4)

Map layers and the morning brief link to `/cameras`. List all ten resorts from the shared
catalogue. Open external viewers as links. Load a player only on request and stop it when
another is chosen or the visitor closes it. Reuse the map card's live indication and recovery.
Only show heights or directions explicitly paired with the camera on the resort's own page.
The published heights were checked on 29 December at [Happo](https://www.happo-one.jp/gelande/livecamera/),
[Goryu](https://www.hakubagoryu.jp/en/live-camera/) and [Tsugaike](https://www.tsugaike.gr.jp/snow/livecamera/).

## v1.51: Pin details and resort shortcuts (2026-12-29, issue #312 S6)

A dropped pin reads the native zoom 12 pixel from the Copernicus GLO-30 terrain archive.
Missing or unreadable coverage gives a dash. Show straight-line distance from the trip start,
or from the nearest resort access point when no start is set. No location permission is needed.
Today's snow puts resorts in the existing Starred list first, keeping closed and zero-lift
resorts marked and last within each group. Full resort cards link out to official trail maps.
No map images or files are copied into the app.

## v1.52: Country scale (2026-12-29, issue #312 R-A)

Below zoom 8, replace the crowded resort labels and camera buttons with one Hakuba Valley
button. Pressing it returns to the valley view. Resort filters still apply on return.
It hangs from its lower right corner, over the sea: centred, it hid the resorts of Nagano and Niigata
([SPEC-japan-resorts](SPEC-japan-resorts.md)).

## v1.53: Out to Google Maps (2026-12-30, the owner's request)

A resort's card and a hotel's lead to Google Maps with two links: **Nearby restaurants** and **Directions**. They fill
what the app has no data for, food since [ADR-0010](../adr/0010-drop-restaurants-and-konbini.md) and the way there by
car or train. That decision stands: it took a restaurant list out of the app and says skiers can open Google Maps for
food. These links open it.

| Card | Where the links are |
|---|---|
| Hakuba resort | Under My hotel. On a phone in the full report only: the half sheet has no row to spare (v1.38) |
| Hotel found by search | A row under its buttons |
| Hotel tapped on the map | A row under its buttons. A dropped pin and the village guide's places have none |
| Hotel that is the start | From 768 px wide only: this card stays over the map (v1.38) |

- They are links in the format Google documents for them,
  [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started): no key, no API call, and nothing of
  Google's on our map, which its terms allow only on a Google map.
- A place goes by its coordinate, since one name can fit two hotels. A resort's is its first access point, as in Go here.
  Directions names no origin, so Google starts from where the user is.
- Google learns the place only when someone taps. The links send no referrer.

## v1.54: Visits are counted (2027-01-02, the owner's request)

The owner promotes the map on Instagram and Threads and could not see which one brings people. The production site counts
visits with Vercel Web Analytics (`@vercel/analytics`), on the free plan: 50,000 events a month, and collection pauses
beyond that.

- `SiteVisits` sends the page alone. The address also holds the start, the destination and the search, so the query is
  removed in the browser before anything is sent.
- Only a production build on Vercel loads the script. Browsers driven by our own tests send nothing.
- `/privacy` says what is counted.
