# Changelog

All notable user-facing, data, and architecture changes to **Hakuba Ski Map** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Google documentation style: entries are ordered reverse-chronologically, grouped by change type, and focused on observable behaviour rather than commit noise.

## [Unreleased]

### Fixed
- **Heavy snow shows as snow.** An hour of heavy snow was called "cloudy", with no snow falling on the map. Clear skies, thin clouds, light rain and heavy rain that Weathernews gives a code of their own are right now too.
- **One lift on hold no longer hides a resort's whole lift report.** A lift the resort lists as HOLD or STAND BY counts among its lifts, not among those running, and the others show as reported.
- **Niseko United shows missing area reports as unknown.** A single open area can no longer make the entire resort appear fully open.
- **Hakuba snow-surface chips are stricter and classify Japanese reports directly**: broad terms such as "Dry Snow" / 「乾雪」 and "Hard Pack" now show their exact reported words without a "Powder" chip, while verified Japanese terms such as 「粉雪」 and 「圧雪」 classify directly from the report text.
- **Niseko United's opening status and Weathernews timestamps**: multi-area resorts now say "All runs open" only when every area reports all runs open (and "Some runs open" when areas differ), and Weathernews times are labelled "Checked" rather than "Updated" because the feed gives no resort update time.
- **The 3D table keeps the real sun** at the turn of the hour even when a device's clock is slightly behind the server's, instead of falling back to the room lamp for a minute.
- **Sayama Ski Area** now says there is no forecast, instead of failing and retrying a forecast it cannot have.
- **Saved ski resorts that have left the map** now say so when you tap "See … on the map", instead of closing Saved with nothing shown.
- **A slow 3D map can switch to the flat map sooner** when the camera stops. A brief loading pause still gets a second check.
- **Pressing Back works right away** if a 3D map fails to load while the Saved list is open: Safari no longer leaves an extra step behind.
- **The resort list's three-day bars all come from one forecast.** When a forecast failed for some resorts, neighbouring rows could be on different forecasts; now every row uses the one that covers the list best, and a day it lacks shows —.
- **Shuttle times come back** after the phone loses its signal: the app asks again by itself, and a failed load has a **Try again** button.
- **The 3D table freezes far less on slow graphics** when you change what it shows. It waits for the last picture to be finished before it draws the next.
- **Every resort's 3D table and parchment slopes open in browsers that protect against tracking** by changing what a page reads back from a canvas. When a table can't open, the resort's card says why.
- **Tonight's snowfall agrees with the hours below it.** Once a night or a day has begun, a resort's card gives the snow still to come and says for which hours, with the whole night in a smaller line. The resort list, the snow bars and the 3D map count only the snow still to come.
- **"Rain likely" no longer comes up in snow showers**: the weather model counts them among its showers, so a card could say rain at −15 °C.
- **The 3D table stays** on a phone that only stutters while a resort loads. One slow second, or a few long pauses in it, used to turn it into the flat map for a day.
- **The slope drawing at resorts served by a ropeway**: Asahidake and Hakkoda Ropeway now have one, and four others show the ropeway's full height.
- **Place search** reports an unavailable source when no match can be checked. Local matches still work during an outage.
- **The morning brief** explains when reports are unavailable and offers a retry. A complete outage no longer looks like too few reports.
- **"Open" only by day.** From 17:00 to 06:00 a resort's badge says "In season": it read the season's dates, not the hour.
- **After the last bus** the home panel and a stop's card give the next first one.
- **A trip's total starts when you leave for the bus**, not at the time typed in. A row warns when the walk leaves under three minutes to spare.
- **The next bus is on the screen when a trip opens** on a phone: the options are now one row that swipes sideways.
- **Change layers on the 3D table with one tap**, without closing the one that is open.
- **Eleven ski resorts on a border** are in the prefecture of their address. Karuizawa Prince was in Gunma and Mizuho Highland in Hiroshima.
- **The parchment map says what its numbers are**, and its zoom buttons no longer lie under a resort's card.
- **Tags in the trip lists** are on one row each. "Easiest", which was on all the others, is gone.
- **The hints in the search, From and To boxes** are back, the stop to get on at is no longer cut, and a line chosen under the parchment brings the map back into view.
- **A browser without WebGL 2** is told so, instead of "Loading the mountains…" for ever.
- **Snow forecasts as a range**: when two forecasts differ, a resort's page shows both ends, such as "13–30 cm", and what each one says. The three bars in the resort list now all come from one forecast.
- **A tap from a long walk to the buses**: when a walk takes over 45 minutes, a **See buses** button opens the buses for the same trip.
- **A resort found by search** opens on the 3D table like one picked from the list, with the panel out of the way.
- **The lake above Tsugaike** has its English name, Hakuba Oike Pond, on the parchment map.
- **Darker ink on the parchment map**: the shuttle lines, and the runs of resorts without a report, are easier to read on the paper.
- **Search finds a resort before its name is finished**, and by its short Japanese name. "gory", "hap", "八方" and "五竜" used to give bus stops and lodges, some without the resort at all.
- **A resort's pin on its parchment map** no longer starts under the zoom buttons on a phone.
- **A span of report times past midnight says both days**: "28 Dec 06:59–29 Dec 02:09", not "28 Dec 06:59–02:09".
- **A bus hours away counts down in hours**: "3 h 59 min", not "in 239 min".
- **English left over in Japanese**: the map's looks, credits and button names, the dates on `/today`, the meeting line and the error page are now in Japanese too.
- **Offline snow says its own day.** The strip gives the resorts' report times, with the date once the day has passed, not the time of the last download. An old report is no longer called today's snow.
- **"Closed" only from a recent answer.** After a failed request the home page could call a resort closed from a copy hours old. A status over 90 minutes old is no longer shown.
- **An old report is marked across its row**: new snow, depth and lifts turn grey together and the time gets a clock. Rows name their source. The MCP tools' snow figures have `stale`.
- **Offline storage is bounded**: the newest 60 bus and ranking answers, and the app files of two builds. A page never opened says it isn't saved, instead of showing the map at its address.

### Added
- **The site counts its visits** with Vercel Web Analytics, which sets no cookies. Your start, destination and searches are removed before a visit is sent. The privacy page says what is counted.
- **Hourly wind, sky conditions and a "Weather this hour" forecast for resorts across Japan**: Open-Meteo now supplies summit wind speed, wind direction and sky weather codes for resorts not listed by Weathernews (and as fallback), and every resort's full report shows this hour's forecast weather separately from reported observations with its own source and time.
- **Google Maps from a resort's or a hotel's card**: "Nearby restaurants" and "Directions" open Google Maps at that place. On a phone, a resort has them in its full report.
- **A resort outside Hakuba leads to its own site**, where we know one, for lift status, cameras and a trail map, which nobody we read has. The link is on its card's full report and on its parchment sheet.
- **Resorts outside Hakuba have a full report**: the slope with its 0 °C line, new snow of the past days and the days to come, the forecast hour by hour, and Save and Share. New snow there is a weather model's estimate and says so, for nobody reports it.
- **Their 3D tables have the layers of Hakuba's**: weather, new snow, runs open and sunlight by the hour, with a line on the resort now, and wind where its direction is known.
- **Their parchment maps have peaks, huts, lakes, rivers and paths**, and new snow and the coming ski day in the report.
- **The flat map shades the mountains** round every ski resort in Japan, not only Hakuba's.
- **Every ski resort in Japan** is on the map: 489 more, with search, a forecast, and runs, lifts and reported snow where the sources have them. The **Japan** button shows them all. Trips and buses are still for Hakuba Valley.
- **Low ski hills stand out on their 3D table and parchment map**: their heights are drawn up to three times, and the parchment says so. An indoor slope no longer offers either map.
- **The dots of all Japan by keyboard**: Tab to the list of resorts in view, choose with the arrow keys and open with Enter.
- **A resort's forecast comes sooner**: a source that hangs no longer holds up the other one, and what it adds follows a moment later.
- **A 3D table and a parchment map for every ski resort in Japan**: a resort's card opens both. The parchment is darker where the reported snow is deeper.
- **New snow by day** separates five days of resort reports, today and the three forecast ski days in each full report.
- **Offline pack** lists saved terrain and data files with sizes and dates. Open Map layers to check them or save again.
- **Bus fares** show the adult price for each ride and when a pass or transfer applies.
- **Leave by** shows when to start walking to the first stop on a selected bus trip.
- **A Hotels switch** in the flat map's layers. Hotel dots start smaller, and bus lines carry a white stripe that no run has.
- **How to pay for the shuttle** in the bus panel, and a link to the morning brief on the home panel.
- **Shuttles on the 3D table**: the shuttle layer now shows each bus where the timetable puts it at this minute, with its line's name, and when the next one leaves if none is out. It is not GPS, so a late bus is somewhere else.
- **Coming snow on the 3D table**: the snow layer now has the next ski days beside the past 24 hours. Each resort shows the lowest and highest forecast, and the three with the most are one tap away.
- **Buses on the parchment map**: a dot for each bus where the timetable puts it now, with its line's name from closer up. It is not GPS.
- **Shuttle trips on the parchment map**: pick From and To and see the trip in ink, with each ride, the change stop and the wait. The words beside it give the times, the fare of each ride and the source.
- **The parchment map in detail** (`/parchment`): every lift, run, station, hut and shuttle stop is drawn, with the peaks, lakes and rivers, hachures from the real terrain, and the paths the map data can prove. It zooms from the valley to one resort. The ink is darkest where most new snow was reported today, and stays pale where nothing was reported ([SPEC-parchment-map](docs/specs/SPEC-parchment-map.md)).
- **The MCP tools say why they have no answer**: one of six codes and what to do next, instead of an empty result. The last bus having gone is told apart from a day without buses, and a trip from Nagano is refused rather than routed ([SPEC-agent-tools](docs/specs/SPEC-agent-tools.md)).
- **One API contract** ([SPEC-api-contract](docs/specs/SPEC-api-contract.md)): `/api/health` names the build, `/api/contract` lists the error codes and what may be shown after its day, and the API can read the coming snow format, which it does not write yet.
- **Share a snow card**: a picture of a resort's or the valley's reported snow, for a post (4:5) or a story (9:16), with the source and time of every number ([SPEC-share-cards](docs/specs/SPEC-share-cards.md)).
- **A link to a resort shows its snow card** in LINE, Instagram, Threads and X. Any other link shows the valley's.
- **The morning brief** at `/today`: all ten resorts by the new snow they reported today, with the day's Powder Pick on top. No pick until half of them have reported.
- **This changelog in the app**: at `/changelog`, in English and Japanese, linked from the foot of the layers panel.

### Changed
- **Gokase Highland is off the map**: its own site says skiing ended for good on 8 July 2026.
- **Bear paws on the parchment map**: the footprints that walk a shuttle line or a trip are now a bear's.
- **The MCP tools keep reports and estimates apart**: every snow figure has its value, source, times and whether it is reported or a model's. An estimate appears only where a report is missing, in a field of its own. `search_place` takes `near`, so "closest to my hotel" starts from the hotel ([SPEC-agent-tools](docs/specs/SPEC-agent-tools.md)).
- **`/today` says which resorts are closed**, never makes one the Powder Pick, and marks reports over 90 minutes old. Report times now read "Updated", as resorts revise their numbers during the day.
- **No made-up routes from outside the valley.** From Nagano Station the app used to route from the edge of the map; now it says there is no route.
- **Nearest means the shortest walk.** Place search used to order by the straight line, which ignores the river and the few bridges.
- **No bus times on a day without a published timetable.** The bus search used to show last season's times as "Expected". It now says there is no service and names the nearest service day. After the last bus the API names the next day's first one.
- **Resorts rank by what they report.** A resort that hasn't reported its new snow or depth no longer gets a place from a model's estimate: it comes after the others, unranked. The API's `fresh_snow` sort, which mixed in a forecast, is removed.

## [2026-12-26] — Fix round from physical tests

### Fixed
- **Whole names in the route panel**: a long From or To takes two lines instead of being cut, and so do the walk times in the resort list. The Japanese page shows Japanese names there.
- **Remove destination** goes back to one search bar and the place's card, also in a trip begun with Plan route.
- **New snow is what the resort reports** ([#261](https://github.com/r03922123/jp_ski_map/pull/261)). The model's figure stands in only when there is no report, muted and marked "est.". A resort has one report time on its map label, in the lists and on its card. Lifts running and lifts in the catalogue no longer share a label.
- **Back to the whole valley** ([#263](https://github.com/r03922123/jp_ski_map/pull/263)): the Table button and "Remove destination" fly back to it.
- **A start for every trip** ([#263](https://github.com/r03922123/jp_ski_map/pull/263)): any place or resort card can set My hotel, and without one "Use my location" is offered under the empty box.
- **Place search** ([#264](https://github.com/r03922123/jp_ski_map/pull/264)): "coffee near Happo" lists only cafés, nearest first. The search box shows the start of a long text.
- **Loading** ([#265](https://github.com/r03922123/jp_ski_map/pull/265)): resort labels appear with the terrain under them and with their numbers. A value on its way is a grey bar; "—" means nobody reports it.
- **Clipping** ([#265](https://github.com/r03922123/jp_ski_map/pull/265)): on the flat map Jigatake's label stands clear of the credits, and the language buttons stay in sight with the layers menu open.
- **Hotels in the village first**: with the whole valley on a laptop's flat map, a search ranks from Hakuba village again, not from the map's middle.
- **"ホテル" lists the nearest hotels**: the live site's search engine ignored where the map looks, so a hotel 1.9 km away came first. Hotels now come before the bus stops named after them.
- **Typing the next place**: the name of the place picked before no longer replaces it.
- **A search that failed says so**: when the map service behind "coffee near Happo" is slow or down, the box says that search is unavailable. It said "No matches found".
- **Loading, with saved places**: a saved place's star no longer stands on the loading text.

### Changed
- **The map layers open as a sheet on a phone** ([#266](https://github.com/r03922123/jp_ski_map/pull/266)), with the model in view above it. Close and the language stay on its foot, and the button counts the layers that are on.

### Added
- **The e2e suite runs in CI** on every pull request, and a deploy waits for it ([SPEC-e2e-ci](docs/specs/SPEC-e2e-ci.md)).

### Documentation
- [DATA-LICENSES.md](DATA-LICENSES.md) names hakubavalley.com, Weathernews and SURF&SNOW and what each is used for.

## [2026-12-23] — The 3D table comes first

### Added
- **The valley this hour on the table** ([#254](https://github.com/r03922123/jp_ski_map/pull/254)): the sun where it stands, this hour's snow and wind, and one line of numbers that open their source.
- **The table as a hologram of the valley's data** ([#255](https://github.com/r03922123/jp_ski_map/pull/255)): scan lines, a compass ring, the sun's path, and a column for each reported depth.

### Changed
- **The site opens on the 3D table alone** ([#256](https://github.com/r03922123/jp_ski_map/pull/256)), with a "Search · Today" panel when asked for. The table fills every shape of window, phones on their side included ([#257](https://github.com/r03922123/jp_ski_map/pull/257)).
- **More map on a phone** ([#253](https://github.com/r03922123/jp_ski_map/pull/253)): the map's buttons are one strip, and the categories fold into search.
- **The resort card leads with the depth its map label shows** ([#252](https://github.com/r03922123/jp_ski_map/pull/252)).
- **One set of rules for every coding agent** ([#258](https://github.com/r03922123/jp_ski_map/pull/258)): `AGENTS.md`, which `CLAUDE.md` imports.

### Fixed
- A tap opens the resort whose label is under it ([#251](https://github.com/r03922123/jp_ski_map/pull/251)), and the run or lift nearest to it, or asks which one ([#259](https://github.com/r03922123/jp_ski_map/pull/259)).
- A device judged too slow for the table gets another try after one day, not seven ([#260](https://github.com/r03922123/jp_ski_map/pull/260)).
- The terrain is saved for offline only when its PMTiles file is whole. Devices that hold a cut-off file repair themselves ([#249](https://github.com/r03922123/jp_ski_map/pull/249)).

### Security
- Updated `transformers` to 5.25.0 ([#242](https://github.com/r03922123/jp_ski_map/pull/242), [#248](https://github.com/r03922123/jp_ski_map/pull/248)) and `postcss-selector-parser` to 7.2.1 ([#250](https://github.com/r03922123/jp_ski_map/pull/250)).

## [2026-12-22] — Reported snow first, and the Hakuba table

### Added
- **Phase 3, the Hakuba table** ([#246](https://github.com/r03922123/jp_ski_map/pull/246)): the valley as one 3D terrain model from Copernicus GLO-30, with projections of snow, lifts, shuttles and sunlight. The valley, then a resort's region, then the flat map once a route is asked for.
- **Light and atmosphere on the table** ([#247](https://github.com/r03922123/jp_ski_map/pull/247)): mountain shadows, haze, and a lamp that follows the pointer.
- **Phase 2, slopes-style data** ([#245](https://github.com/r03922123/jp_ski_map/pull/245)): an elevation profile and ski-day strip, lift counts and snow surface, our own winter map style, and resort cards that lead with the snow

### Changed
- Snow depth is what a resort reports, ahead of the model ([#243](https://github.com/r03922123/jp_ski_map/pull/243)).

### Fixed
- Six defects found in production after that release ([#244](https://github.com/r03922123/jp_ski_map/pull/244)).

## [2026-12-19] — Hakuba trip planner enters Maintenance Mode

### Added
- Multilingual place lookup with Meilisearch on Cloud Run, BGE-M3 on Workers AI
  and a lexical fallback. [Frozen comparison](docs/EXPERIMENT_SUMMARY.md).
- Colour-coded shuttle routes and stop cards with service dates, boarding rules
  and source attribution. The GTFS feed covers all 374 trips with estimates marked.
- Stop and line lookups in MCP. The seven tools share the trip planner's API.

### Changed
- MLflow now decides the agent report and the offline regression gate. Tool precision
  counts repeated calls. A table-time scorer rejects unsupported departures.
  MLflow instrumentation replaces Langfuse. Production collection remains disabled.
- [Acceptance and maintenance](docs/HANDOFF.md) replace the active development plan.

### Fixed
- Updated dependency overrides for three alerts. Evaluation subprocesses drop legacy
  tracking credentials and remote evaluation exports require explicit opt-in.
- The shuttle watch distinguishes unreadable pages from changed timetables.
  The current unversioned page requires manual review before hash checks resume.

## [2026-12-02] — 2026–27 Shuttle Season & 2-VLM Timetable Pipeline

### Added
- **Complete 2026–27 shuttle timetables & Valhalla estimates** ([#184](https://github.com/r03922123/jp_ski_map/pull/184), [#186](https://github.com/r03922123/jp_ski_map/pull/186)):
  - Transcribed and validated all 37 active routes from `26-27-New-Timetable_v2.pdf` across Lines `E`, `F`, `G`, `H`, `I`, `L`, `N`, `O`, `R`, `T`, `V` (including `V2` early/peak/late/spring seasonal variants), `Konayuki` night shuttle, and `Gurutto` (`Line-GO`), intentionally excluding `Line-HAS`.
  - Generated deterministic Valhalla monotonic road-time offset artifacts in `data/bus/estimates/2026-27/` for all `blankTimesAreServed` routes (`G1`–`G9`, `F1`–`F6`, `E4`, `I2`, `N1`).
- **2026–27 hotel bus stops & open-licence provenance** ([#184](https://github.com/r03922123/jp_ski_map/pull/184)):
  - Added `Hakuba Amber Resort by Jade Villa` and `Jade Chalet` with Overture Maps Places (`CDLA-Permissive-2.0`) coordinates, and registered `High Village Hakuba` and `Rakuten STAY VILLA Hakuba` as `not located yet` per [ADR-0004](docs/adr/0004-open-coordinate-sources.md) and [DATA-LICENSES.md](DATA-LICENSES.md).
  - Updated 2026–27 stop aliases (`Traumerei`, `Hotel La Vigne Hakuba`, `Omachi Onsenkyo Ent.(Cafe Hinoki)`, `JR Hakuba Sta.`, `JR Kamishiro Sta.`, `JR Minami Otari Sta.`, etc.).
- **Local 2-VLM consensus & Valhalla timetable pipeline** ([#183](https://github.com/r03922123/jp_ski_map/pull/183)):
  - Added vector-text-aware PyMuPDF route cropping (`ml/timetable_vlm/src/timetable_vlm/pdf_crop.py`) with dynamic bottom-bound detection (`G9`, markerless `KN`) and `Line-HAS` exclusion.
  - Added sequential MLX extraction (`PaddleOCR-VL-4bit` + `Qwen3-VL-4B-Instruct-4bit`, optional `Qwen3-VL-8B` tiebreaker), tri-state canonical IR (`HH:MM`, blank served vs explicit `-` skip), `validate_bus` consensus gating, and self-contained HTML diff/estimation reports.
  - Registered the `timetables` stage (`--offline` replay support) in `pipeline/` and documented it in [SPEC-pipeline.md](docs/specs/SPEC-pipeline.md) and [SPEC-bus-schedules.md](docs/specs/SPEC-bus-schedules.md).

### Changed
- **Source manifest**: Updated `data/bus/sources.json` to `"season": "2026-27"` pointing to `26-27-New-Timetable_v2.pdf` and `26-27-New-Route-Map_v2.pdf`, with explicit `"season": "2025-26"` tags on legacy assets ([#186](https://github.com/r03922123/jp_ski_map/pull/186)).
- **Source scraper**: Widened `_NEW_SEASON` regex in `services/api/src/hakuba_api/bus/check_sources.py` to match `_v2.pdf` operator uploads ([#183](https://github.com/r03922123/jp_ski_map/pull/183)).
- **Security**: Updated `cross-spawn` to `7.1.2` in `apps/web` ([#185](https://github.com/r03922123/jp_ski_map/pull/185)).

## [2026-11-27] — Bus Journey UX & Route Links

### Added
- **Route numbers & official timetable links**: Displayed the shuttle route code on bus options and linked each option directly to the official timetable PDF/image from its matching season ([#182](https://github.com/r03922123/jp_ski_map/pull/182)).
- **Bus sorting & total duration**: Added arrival-time vs. walk-time sorting in the bus panel and displayed combined walk + bus travel time while keeping untimed trips in departure order ([#181](https://github.com/r03922123/jp_ski_map/pull/181)).

## [2026-11-26] — Web Architecture Cleanup & CI Hardening

### Changed
- **CI runtime**: Migrated GitHub Actions `pyvalhalla` job to `setup-uv` v7 and Node 24 actions ([#173](https://github.com/r03922123/jp_ski_map/pull/173)).
- **Frontend state & map shell refactoring**: Consolidated map card handling ([#180](https://github.com/r03922123/jp_ski_map/pull/180)), trip destination state ([#179](https://github.com/r03922123/jp_ski_map/pull/179)), map camera controls ([#178](https://github.com/r03922123/jp_ski_map/pull/178)), and trip reducer ([#177](https://github.com/r03922123/jp_ski_map/pull/177)); removed unused crowd-v2 code ([#176](https://github.com/r03922123/jp_ski_map/pull/176)).
- **Docs**: Updated [SPEC-agent-tools.md](docs/specs/SPEC-agent-tools.md) for drive/MCP tool behaviour ([#174](https://github.com/r03922123/jp_ski_map/pull/174)).
