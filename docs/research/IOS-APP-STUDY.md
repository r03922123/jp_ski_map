# iOS app study: Outmap and OpenSnow

Research only, 2026-12-28. No product code changes with this document. It adds to the
[web study of Outmap](OUTMAP-STUDY.md) and waits for the roundtable's decision.

## In short

- **Neither app was used by hand.** The iOS Simulator has no App Store, and no copy of either app was on this Mac.
  Everything here comes from the store pages, the help centres and the public websites, and is labelled so.
- **66 features: 2 Adopt, 14 Adapt, 50 Skip.** 13 of the skips are things we already have in whole or part; 7 rows are known traps.
- **Our reported snow is the advantage.** On 28 December OpenSnow marked its 24-hour figure "Estimated" for all nine
  Hakuba resorts we found there. We had a report from all ten. For Goryu it showed about 5 cm; the resort said 30 cm.
- **Best next build:** a strip of past reported days, today and the next ski days, with every estimate marked
  (OS2 and OS3). It needs a daily store of reports, which we don't have yet.

## 1. How this was checked

### Installing the apps

| | Outmap | OpenSnow |
|---|---|---|
| Bundle id, from Apple's store record | `com.fxd.Peaks` | `com.opensnow.ios` |
| Current version, minimum iOS | 5.19.2, iOS 17.6 | 8.5.0, iOS 26.0 |
| Version installed | None | None |
| Simulator | iPhone 18 Pro, iOS 27.3: new enough | The same |

| Route | Result |
|---|---|
| `ipatool`, `mas` | Not installed. Not added: new installs need the owner's OK, and `ipatool` needs an Apple ID sign-in |
| A saved `.ipa` or `.app` | None in Downloads, Xcode's folders or Spotlight |
| App Store in the Simulator | `simctl launch com.apple.AppStore` fails: `FBSOpenApplicationServiceErrorDomain, code=4` |
| Store link in the Simulator | `simctl openurl itms-apps://…` fails: `LSApplicationWorkspaceErrorDomain error 115` |

An `.ipa` from the store would probably not have helped: store apps are encrypted and built for real devices, not for the
Simulator. That is general knowledge, not something tested here. Full output: [install log](ios-study-assets/install-log.txt),
[environment](ios-study-assets/environment.txt).

### What stands in for hands-on use

- **store:** Apple's listing, its release notes and all its iPhone screenshots in order (6 for Outmap, 10 for OpenSnow).
  "Store shot 3" is the third picture on the linked page.
- **help:** the app's help centre. **web:** its public website, opened signed out at 390 px. No account was made.
- **Web study column.** `already-in-web-study` names the row there. `app-deeper` adds detail to such a row. `app-only`
  means that study doesn't have it; it does **not** mean the website lacks it, and OpenSnow was not in that study at all.
- **No pictures of either app are committed.** This repo is public and the pictures are theirs, so each row links to its source.
- **Our side:** production at 390 × 844 in Chromium, to see what we already have. Not at desktop width, not WebKit, not a real
  iPhone. "Have it" rests on these screens and our specs.

![Our layers sheet, /today and Goryu's card in production at 390 × 844](ios-study-assets/ours-390-production.jpg)

*Ours, 28 December 2026: the layers sheet, `/today` and Goryu's card.*

### What stays unknown

| Asked for | What we know without the app | Unknown |
|---|---|---|
| First launch | OpenSnow's help recommends location "Always", and says the trial needs no card | Order of the permission questions; when an account or a price first appears |
| Map gestures | Buttons, two-finger tilt and north reset are documented | Speed, smoothness, Fly Over and Orbit in motion |
| GPS at Hakuba Station and Happo-One | Nothing | All of it: `simctl location` had no app to act on |
| Offline | Steps, choices and example sizes are documented | Real sizes for Hakuba, and what breaks without a signal |
| Alerts | The steps, and two example notifications (store shot 6) | The words of a snow alert, and its timing |
| Widgets | Four kinds, for paying users | How they look and how often they refresh |
| Limits of the free plan | Lists and prices below | Where the app stops you in practice |

## 2. Hakuba in both apps

### OpenSnow

Its [Hakuba region][os-w-region] lists eight resorts. [Tsugaike][os-w-tsugaike] has a page but is not in that list. We found
no page for Jigatake in the region list or by web search; that is not proof there is none.

| Resort | OpenSnow, last 24 h | OpenSnow, base depth | Resort's report, new snow | Resort's report, depth |
|---|---|---|---|---|
| Jigatake | not found | not found | 0 cm | 40 cm |
| Kashimayari | 2 in (5 cm) | 7 in (18 cm) | 0 cm | 45 cm |
| Sanosaka | 2 in (5 cm) | 7 in (18 cm) | 3 cm | 30 cm |
| Goryu | 2 in (5 cm) | 8 in (20 cm) | **30 cm** | 80 cm |
| Hakuba47 | 2 in (5 cm) | 8 in (20 cm) | 5 cm | 115 cm |
| Happo-One | 2 in (5 cm) | — | 10 cm | 105 cm |
| Iwatake | 1 in (3 cm) | 10 in (25 cm) | 0 cm | 50 cm |
| Tsugaike | 2 in (5 cm) | 10 in (25 cm) | 5 cm | 120 cm |
| Norikura | 1 in (3 cm) | 10 in (25 cm) | 0 cm | 50 cm |
| Cortina | 2 in (5 cm) | 9 in (23 cm) | 5 cm | 110 cm |

*OpenSnow: read 28 December between 17:40 and 18:00 JST, marked estimated at 06:00. Ours: production `/api/snow` at the same time, from
hakubavalley.com, updated between 06:59 and 17:09. The two "new snow" windows differ, and depths are measured at different
points, so this shows what a visitor sees, not which is more accurate. It is one day.*

| | OpenSnow for Hakuba | Us | So |
|---|---|---|---|
| Snow today | Estimated for all nine | Reported by all ten | **We beat them** |
| Lifts | Happo-One only of the pages opened, from 23 December | Nine of ten that day; Happo-One had no count | **We beat them**, except Happo-One that day |
| Buses | None on the pages opened; Happo's [info page][os-w-info] offers driving directions | Timetables, changes, walking | **We beat them** |
| Language, units | [English only][os-lang]; feet, inches and °F when signed out | English and Japanese, metric | **We beat them** |
| Cameras | Cameras at five resorts, with height and distance; four at Happo-One | Links for nine resorts, one pin each | They place cameras better |
| Past days | Five days shown, up to 15 | None | **They beat us** |
| Forecast | 15 days, mostly locked | Three ski days, 24 hours by the hour, free | Copy nothing |
| Trail map | A picture for Happo-One | Runs and lifts drawn on 3D ground | Copy the link to the official map |
| Written forecast | [Japan][os-w-japan], one article for the country; summary free | None | Skip |

### Outmap

Its web map wants a sign-in, as the web study found, so Hakuba itself was not seen. Its public pages say this much:

- An avalanche region for [Hakuba][om-avy], with approximate outlines. Out of our scope.
- [Winter imagery][om-skiapp] that covers Japan, for paying users.
- [Japan's route pages][om-japan] list seven prefectures. Nagano is not one of them.
- Resort runs come from OpenStreetMap worldwide, so Hakuba's are probably there. Not checked.

Nothing found suggests reported snow, lift status or buses. For Hakuba, Outmap is a source of patterns, not data.

## 3. Feature inventory

"Have it" means we already do this. No row is hands-on.

### Outmap

| # | App | Feature | What it does | Evidence | Basis | Already in web study? | Data we would need | Fits our scope? | Verdict and reason |
|---|---|---|---|---|---|---|---|---|---|
| OM1 | Outmap | Five-tab bottom bar | Map, Library, Explore, Navigation and Profile are always on screen | [store shot 2–6][om-store] | store | already-in-web-study (M7) | None | Yes | **Skip.** Takes a strip off the full-screen Table; "Search · Today" does the job |
| OM2 | Outmap | Centre pointer with a readout bar | A ring at the screen's centre; a bar gives its height and the climb and distance from you | [store shot 2, 3, 5][om-store], [help 99][om-h99] | store, help | already-in-web-study (P1, P2) | Our terrain file | Yes | **Adapt.** No ring. Height and distance go on the card of a dropped pin, which today shows neither |
| OM3 | Outmap | Route sheet with a height profile | Profile, climb, drop, slope and distance above one row of actions | [store shot 4][om-store] | store | already-in-web-study (R2) | None | Partly | **Skip.** *Have it* for runs; route drawing is touring |
| OM4 | Outmap | Recording that stops itself | A bar with time, speed and climb, and a switch that ends the recording back at the start | [store shot 3][om-store] | store | app-deeper (R7) | GPS track | No | **Skip.** Decided: we never record a track |
| OM5 | Outmap | Live stats in a notification | Distance and time show in a notification while recording | [settings][om-settings] | web | app-only | Native app | No | **Skip.** Belongs to recording, and a web app has no lasting notification |
| OM6 | Outmap | Units, coordinates, north reference | Metric or imperial, four coordinate formats, true or magnetic north | [settings][om-settings] | web | already-in-web-study (M9) | None | Partly | **Skip.** Our sources and the valley's signs are metric; the rest is for touring |
| OM7 | Outmap | Keep the screen awake | A switch, with a warning about the battery | [settings][om-settings] | web | already-in-web-study (M9) | None | Yes | **Skip.** *Have it* while navigating |
| OM8 | Outmap | Check and resume a saved map | Each saved map can be validated, and an interrupted download resumed | [offline guide][om-offline] | web | app-deeper (O4, O6) | None | Yes | **Adapt.** One valley pack: show what is saved, its date, and a "Save again" button |
| OM9 | Outmap | Airplane-mode self-test | The guide tells people to load the map in airplane mode before leaving | [offline guide][om-offline] | web | app-only | None | Yes | **Adopt.** One sentence on the offline page; it catches a failed save at the hotel, not on the lift |
| OM10 | Outmap | Layers chosen before saving | A terrain layer works offline only if ticked when the area was saved | [help 64][om-h64] | help | app-deeper (O3) | None | No | **Skip.** An avoidable trap: our pack always holds everything |
| OM11 | Outmap | Download needs the app open | Closing the app can break a download | [help 57][om-h57] | help | app-only | None | Partly | **Skip.** A limit, not a feature. Ours must survive it, which the check-and-resume row covers |
| OM12 | Outmap | Rain and snow totals under the cursor | Recent and forecast totals as a layer; the pointer reads the value at one spot | [release notes][om-store] | store | app-deeper (W3) | Gridded model | No | **Skip.** A model value for any spot, shown like a fact; breaks reported-first |
| OM13 | Outmap | Freezing level on the map | The weather layer shows where the freezing level sits | [release notes][om-store] | store | app-deeper (W2) | Freezing height from Open-Meteo, not requested today | Yes | **Adapt.** A 0 °C line on the resort's height profile, labelled as a forecast: rain below, snow above |
| OM14 | Outmap | Nearby places with previews | Recent and nearby places with photos and small maps, and a weather shortcut | [release notes][om-store] | store | app-deeper (E3) | None | Yes | **Skip.** *Have it*: village categories and nearby buses, without photos we have no rights to |
| OM15 | Outmap | Guidebook preview before buying | Chapters, routes and photos can be browsed while locked | [release notes][om-store] | store | app-deeper (E7) | Guidebooks | No | **Skip.** Touring content, and we sell nothing |
| OM16 | Outmap | Condition reports filtered by date | People pin a dated report; the map filters by the day it was observed | [blog][om-community] | web | app-deeper (E5) | Accounts, moderation | No | **Skip.** The resort's report is our source |
| OM17 | Outmap | Forecast for the exact run | Tapping a run or route gives 36 hours for that point | [ski layer][om-ski] | web | app-deeper (W1) | Model per point | Partly | **Skip.** *Have it* per resort; run by run would claim a precision the model lacks |
| OM18 | Outmap | Fly Over and Orbit | The camera follows or circles a route | [listing][om-store] | store | already-in-web-study (C4, C5) | None | Partly | **Skip.** Answers nothing the profile does not. The web study said Adapt for Fly Over; its motion is still unseen |
| OM19 | Outmap | Winter imagery of Japan | Snow-season pictures, in beta, for paying users | [ski app page][om-skiapp] | web | already-in-web-study (T11) | Paid imagery | Partly | **Skip.** Terrain and sources are settled; needs a paid licence |
| OM20 | Outmap | Avalanche bulletin for Hakuba | The Japan Avalanche Network's region, with approximate outlines | [avalanche map][om-avy] | web | already-in-web-study (W4) | Bulletin and permission | No | **Skip.** **Trap:** backcountry and liability |
| OM21 | Outmap | Webcams on the map | New this season; not described further | [listing][om-store] | store | already-in-web-study (E4) | Camera positions | Yes | **Skip.** Same idea as OpenSnow's camera map below, which is documented; counted there |
| OM22 | Outmap | Plan managed in the app | Change or cancel in settings; Pro has a 7-day trial | [help 105][om-h105], [ski app page][om-skiapp] | help, web | app-only | Accounts | No | **Skip.** We have no plans to sell |

### OpenSnow

| # | App | Feature | What it does | Evidence | Basis | Already in web study? | Data we would need | Fits our scope? | Verdict and reason |
|---|---|---|---|---|---|---|---|---|---|
| OS1 | OpenSnow | Resort page in tabs | Weather, Snow Summary, Snow Report and Cams, with star, bell and share on top | [store shot 1][os-store], [Happo page][os-w-sum] | store, web | app-only | None | Yes | **Skip.** Our one card, summary first and details below, needs no tab hunting |
| OS2 | OpenSnow | One strip: past, now, next | Past days on the left, the last 24 hours large in the middle, coming days on the right | [Happo page][os-w-sum] | web | app-only | A daily store of each resort's report; we keep none | Yes | **Adapt.** Five past days of **reported** snow, today, then our three ski days as forecast. Never one joined total |
| OS3 | OpenSnow | A mark on every estimated day | An "Estimated" badge, and a yellow line under each day that no resort reported | [Happo report][os-w-report], [report FAQ][os-est] | web, help | app-only | Source per day | Yes | **Adopt.** Exactly our rule, drawn per bar. Goes with the strip above |
| OS4 | OpenSnow | Report checked against the model | A resort's figure far from the estimate gets a note | [report FAQ][os-est] | help | app-only | Both values, which we have | Partly | **Skip.** In the UI it sets a model against a report. As an internal alarm, [PR 290](https://github.com/r03922123/jp_ski_map/pull/290) is nearer: it compares with the resorts' own pages |
| OS5 | OpenSnow | Old report in red | Happo's lift report of 23 December was shown in red with its date | [Happo report][os-w-report] | web | app-only | None | Yes | **Skip.** *Have it*: grey number and a clock |
| OS6 | OpenSnow | 15-day forecast | Daily and hourly, days 11–15 for the top plan | [15-day guide][os-15], [store shot 1][os-store] | store, help | app-only | Long-range models | No | **Skip.** **Trap:** our sources don't honestly reach that far. OpenSnow itself says to fix plans [2–3 days out][os-trust] |
| OS7 | OpenSnow | Day and night snowfall | Each day split in two 12-hour bars | [store shot 1][os-store] | store | app-only | None | Yes | **Skip.** *Have it*: overnight and daytime in the ski day |
| OS8 | OpenSnow | Hourly table | Chance, snow, snow level, temperature and wind by the hour | [Happo page][os-w-sum] | web | app-only | None | Yes | **Skip.** *Have it*: temperature, snow and wind for 24 hours |
| OS9 | OpenSnow | Snow level by the hour | The height where rain turns to snow, for each hour | [Happo page][os-w-sum] | web | app-only | As the freezing level row | Yes | **Adapt.** Same build as Outmap's freezing level: one line on the profile that moves with the hour |
| OS10 | OpenSnow | Snow-to-liquid ratio | How light the new snow will be | [ratio guide][os-slr], [store shot 1][os-store] | store, help | app-only | Model | No | **Skip.** A second model value stacked on the first |
| OS11 | OpenSnow | Powder Quality score | Three bars a day, from okay to excellent | [quality guide][os-quality], [Happo page][os-w-sum] | help, web | app-only | Model blend | No | **Skip.** **Trap:** a model presented as snow quality. Our Powder Pick uses reports only |
| OS12 | OpenSnow | Warning squares per day | Colour squares for powder, rain, mixed snow and strong wind | [alert guide][os-dayalerts], [Happo page][os-w-sum] | help, web | app-only | Weathernews' forecast, already read | Yes | **Adapt.** We flag wind, freeze and thaw. Add "rain likely", in words, inside the forecast part |
| OS13 | OpenSnow | One colour step for a big day | Bars turn orange from 6 inches | [colour guide][os-colour], [store shot 1][os-store] | store, help | app-only | None | Partly | **Skip.** Our amber is reserved for the sun and the picked resort |
| OS14 | OpenSnow | Snow alert with your own threshold | The bell on a resort sets a level for the report, the forecast or both | [alert guide][os-alerts] | help | app-only | Push service, a store of devices, a timer | Yes | **Adapt.** Reported snow only: "Goryu reports 30 cm". On iPhone it needs the home-screen app. Largest build here |
| OS15 | OpenSnow | Lightning and storm alerts | Alerts for your position, with radar | [store shot 4, 6][os-store], [plans][os-plans] | store, help | app-only | Storm network | No | **Skip.** Not a resort-day question in Hakuba's winter |
| OS16 | OpenSnow | Home-screen widgets | Current conditions, forecast, snow summary and cameras; paid | [widget guide][os-widgets] | help | app-only | Native app | Partly | **Skip.** A web app cannot offer iOS widgets |
| OS17 | OpenSnow | Favourites compared on one screen | Starred places with chips for weather, snow, cameras and trail maps | [store shot 8][os-store], [list guide][os-fav] | store, help | app-only | None | Yes | **Adapt.** Starred resorts first in Today's snow. Ten resorts need no separate screen |
| OS18 | OpenSnow | Shared favourite lists | A list sent to friends | [release notes][os-store] | store | app-only | None | Yes | **Skip.** *Have it*: saved lists share by link |
| OS19 | OpenSnow | All cameras of a region together | Every Hakuba camera on one page, live ones marked | [Hakuba cams][os-w-regioncams] | web | app-only | None: 9 of 10 resorts have links | Yes | **Adapt.** One "Cameras" page for the morning look, resort by resort, loading a video only on tap |
| OS20 | OpenSnow | Camera map with height and direction | Each camera at its own place, with its height and an arrow for its view | [camera guide][os-cams], [Happo cams][os-w-cams] | help, web | app-deeper (E4) | Position, height, direction, collected by hand | Yes | **Adapt.** "Usagidaira, 1,391 m" tells which weather you are seeing. We have one pin per resort |
| OS21 | OpenSnow | Camera health light | Green, orange or red by how often it fails | [camera guide][os-cams] | help | app-only | None | Yes | **Skip.** *Have it* in the part that matters: a dead camera says so |
| OS22 | OpenSnow | Camera time-lapse | Replays the last hours; paid | [Happo cams][os-w-cams] | web | app-only | Stored pictures | Partly | **Skip.** Storing operators' pictures needs their permission |
| OS23 | OpenSnow | Snow-stake camera read by machine | Hourly snowfall read off a measuring stake | [vision guide][os-vision] | help | app-only | A stake camera | Partly | **Skip.** None of the Hakuba cameras we saw listed is a stake camera, and it is an estimate again |
| OS24 | OpenSnow | Live snow from a weather station | Hourly snowfall at a named station, with its distance and height difference | [Happo report][os-w-report], [live snow guide][os-live] | web, help | app-only | Hakuba station's snow depth; source needs approval | Yes | **Adapt.** A **measurement**, before the resorts report. Say "Hakuba village, 700 m", never as a resort's figure |
| OS25 | OpenSnow | Weather-station map | Nearby stations and their readings | [Happo stations][os-w-stations], [station guide][os-stations] | web, help | app-only | As above | Partly | **Skip.** One station is in the valley; the row above covers it |
| OS26 | OpenSnow | Daily Snow by a forecaster | A daily article for Japan; summary free, the rest paid | [store shot 3][os-store], [Japan][os-w-japan] | store, web | app-only | A human writer | Partly | **Skip.** We have no forecaster, and a generated one would be unsourced |
| OS27 | OpenSnow | AI conditions summary | A paragraph and a clothing tip; lists Happo-One, Goryu and Hakuba47 | [store shot 7][os-store], [summary guide][os-cond] | store, help | app-only | Model plus AI | No | **Skip.** **Trap:** forecast told as conditions |
| OS28 | OpenSnow | Many models compared | Lines from a dozen models, with highest and lowest | [store shot 5][os-store], [range guide][os-range] | store, help | app-only | Many models | No | **Skip.** For weather fans; a skier needs one labelled forecast |
| OS29 | OpenSnow | Powder Finder map | Resorts coloured by past or coming snow; the value is the middle of a range | [finder guide][os-finder] | help | app-only | None | Yes | **Skip.** **Trap** in the forecast half. The reported half we *have*: the New snow layer and /today |
| OS30 | OpenSnow | Season snowfall | A running total since October | [Happo report][os-w-report], [report FAQ][os-est] | web, help | app-only | Daily reports since the season began | Partly | **Skip.** Reports are missing for past days, so ours would be part model. OpenSnow warns against quoting its own |
| OS31 | OpenSnow | Forecast snow map with a time slider | Snow totals over 3D terrain, played through time | [store shot 2][os-store] | store | app-only | Gridded model | No | **Skip.** **Trap:** a forecast painted on terrain looks measured |
| OS32 | OpenSnow | Storm map of the region | Rain and snow over Japan, days ahead | [store shot 9][os-store], [plans][os-plans] | store, help | app-only | Global model | No | **Skip.** Trip planning, not a day in the valley |
| OS33 | OpenSnow | Recent satellite pictures | Sentinel-2 every few days, with snow shading | [satellite guide][os-sat] | help | app-only | Sentinel-2 | Partly | **Skip.** Days old and often cloudy in a Hakuba winter; the cameras are live |
| OS34 | OpenSnow | 3D map button | 2D/3D switch, two-finger tilt, a tap for north | [store shot 2][os-store], [3D guide][os-3d] | store, help | app-deeper (C1, C2) | None | Yes | **Skip.** *Have it*, free |
| OS35 | OpenSnow | Offline base maps | Choose an area, name it, save it; paid | [offline guide][os-offline] | help | app-deeper (O1) | None | Yes | **Skip.** *Have it* for the terrain, with nothing to choose |
| OS36 | OpenSnow | Offline trail maps | The resort's own trail map saved for the lift; paid | [trail map guide][os-trail], [Happo map][os-w-maps] | help, web | app-only | A link to each resort's official map | Yes | **Adapt.** A link on the resort card, not a copy: the drawings belong to the resorts |
| OS37 | OpenSnow | Favourite map overlays | A star puts an overlay on top of a list of 41 | [release notes][os-store] | store | app-only | None | No | **Skip.** We have eight layers on one sheet |
| OS38 | OpenSnow | Forecast for any point | Tap the map or search, and save the spot | [anywhere guide][os-any] | help | app-deeper (W1) | Model per point | Partly | **Skip.** Model only. The pin's height, from the pointer row, is the honest part |
| OS39 | OpenSnow | My Location tab | Weather, small maps and alerts where you stand | [location guide][os-mine], [store shot 1][os-store] | store, help | app-only | None | Yes | **Skip.** *Have it* in our terms: the next bus and today's snow near you |
| OS40 | OpenSnow | Past weather, 15 days | Estimated hourly history | [history guide][os-hist] | help | app-only | Model | Partly | **Skip.** Estimated. The reported part is in the strip row |
| OS41 | OpenSnow | A note beside each chart on how to read it | A small link under each chart opens a short explanation | [Happo page][os-w-sum] | web | app-only | None | Yes | **Adapt.** One tap on "Reported", "Est." or "Forecast" says what the word means and who measured |
| OS42 | OpenSnow | Resorts by season pass | Explore by pass, country and state | [Explore][os-w-explore] | web | app-only | Pass data | No | **Skip.** **Trap:** North American pass model; one valley, one pass here |
| OS43 | OpenSnow | Runs open | Runs and lifts open, as counts and a share of the area | [Happo report][os-w-report] | web | app-only | Runs open from the resorts; not in our data | Yes | **Adapt.** Lifts we have. Add runs only if the resorts publish them daily; check first |
| OS44 | OpenSnow | Snowmaking forecast | Wet-bulb temperature by model | [snowmaking guide][os-wet] | help | app-only | Model | No | **Skip.** An operator's question, not a skier's |

### Counts

| | Adopt | Adapt | Skip | Rows |
|---|---|---|---|---|
| Outmap | 1 | 3 | 18 | 22 |
| OpenSnow | 1 | 11 | 32 | 44 |
| Both | 2 | 14 | 50 | 66 |

## 4. Ten features I think are genuinely great

My judgement, from documents and pictures. Great for their users does not always mean right for us.

1. **A mark on every estimated day** (OS3, Adopt). It is honest at the level of a single bar, where most apps hide the mix.
2. **One strip for past, now and next** (OS2, Adapt). It answers "is the snow fresh?" and "is more coming?" in one look.
3. **An alert at your own threshold** (OS14, Adapt). The only feature here that helps before you open the app.
4. **Cameras with height and direction** (OS20, Adapt). A picture means much more once you know how high it is and which way it looks.
5. **Live snow from a named station** (OS24, Adapt). Measured overnight, with its distance and height stated, before any resort reports.
6. **Snow level by the hour** (OS9, Adapt). In March, rain or snow at your height matters more than centimetres.
7. **All cameras of a region together** (OS19, Adapt). The real morning habit, on one page.
8. **The pointer** (OM2, Adapt). Height, climb and distance with no tap at all.
9. **The strip saved along a route** (web study O2, not counted again here; Skip). Clever for touring; our valley is small enough to save whole.
10. **Home-screen widgets** (OS16, Skip). The best place for a snow number, and closed to a web app.

### What I would build first

| Order | Rows | Needs first |
|---|---|---|
| 1 | OS2, OS3 | A daily store of reports. [PR 291](https://github.com/r03922123/jp_ski_map/pull/291) is open and may be the base; I read its title and file list, not its code |
| 2 | OM8, OM9 | Nothing. This is the web study's second proposal, still not built |
| 3 | OS19, OS20 | Camera places, collected by hand |
| 4 | OM13, OS9, OS12 | One more Open-Meteo value, checked for Hakuba |
| Later | OS14 | A push service and stored devices: cost, privacy and a decision by the owner |

## 5. Patterns, not features

- **Lock the value, show the shape.** OpenSnow keeps the days and rows visible and puts a small lock on each number. For us: when a
  value is missing, keep its place and write "—", so the card doesn't jump.
- **The warning stays free.** The colour squares for powder and rain are open while the amounts are locked. Lead with the answer, then the detail.
- **State the measuring point's offset.** Its station line gives the distance and height difference from the resort's forecast point. Our "Alps-daira" label could do the same where the height is known.
- **An empty list that says so.** Outmap's Offline tab has its own text for "nothing saved", and a count once there is something.
- **Say the size before the download.** Outmap prints an estimate beside each choice.
- **Remember what was folded.** OpenSnow keeps the Powder Quality part closed once you close it.
- **Actions in one row at the sheet's foot.** Outmap's row runs off the edge (store shot 4), which hides actions. Ours fits; keep it so.
- **One slider under the map.** Play, step and a scale sit in one card (store shots 2 and 9). A fair model for our Sunlight hour.

## 6. What is paid

| | Free | Paid |
|---|---|---|
| Outmap | 3D, topographic map, slope, aspect and avalanche layers, routes, recording, sync | **Pro**, $4.99 a month billed yearly or $7.99 monthly: offline maps, satellite and winter imagery, sun and shade, custom terrain, GPX |
| OpenSnow | 15-day summary, 15 days for your own position, past weather and reports, report alerts, cameras | **Base**, $49.99 a year: 10-day detail, experts, forecast alerts, 3D and offline, AI summary, widgets. **Premium**, $99.99: days 11–15, model comparison, storm map, satellite, storm alerts |

Both charge for offline use, and OpenSnow for 3D too. We give both away.

**Their own pages disagree**, so treat these as open:

- Outmap's listing has slope angle as free; its [ski layer guide][om-ski] marks it Pro.
- Outmap's [offline guide][om-offline] says there is no fixed limit on downloads; its [help article][om-h63] says there is one.
- OpenSnow's [plan list][os-plans] has report alerts as free; its [alert guide][os-alerts] says Base and Premium.
- OpenSnow's listing says a trial starts by itself; its [help][os-trial] says people opt in.
- OpenSnow's [camera guide][os-cams] says the camera map is still to come on iOS; its [release notes][os-store] say it is there.

## 7. Limits of this study

- No row is hands-on. Feel, speed, errors and the order of screens are unknown for both apps.
- One afternoon, one signed-out visit. OpenSnow may show resort reports on other days or to paying users.
- "We beat them" compares what a visitor sees. It does not measure whose snow figure is right.
- Data costs and terms for the station, the camera places and the trail map links are not checked.
- **To close the gap:** the owner installs both apps on a real iPhone. The [install log](ios-study-assets/install-log.txt) shows
  why the Simulator cannot.

[om-store]: https://apps.apple.com/us/app/outmap-backcountry-ski-maps/id1486157849
[os-store]: https://apps.apple.com/us/app/opensnow/id780890907
[om-settings]: https://outmap.pro/outmap-academy/customise-your-settings-and-privacy
[om-offline]: https://outmap.pro/outmap-academy/downloading-offline-maps
[om-ski]: https://outmap.pro/outmap-academy/skiing-activity-layer
[om-skiapp]: https://outmap.pro/features/backcountry-ski-splitboard-app
[om-avy]: https://outmap.pro/features/avalanche-map
[om-community]: https://outmap.pro/blog/share-what-you-know-on-the-outmap-community-map
[om-h57]: https://help.outmap.pro/article/57-how-do-i-download-a-map-for-offline-use
[om-h63]: https://help.outmap.pro/article/63-ive-hit-a-download-limit-why-cant-i-save-more-offline-maps
[om-h64]: https://help.outmap.pro/article/64-can-i-download-the-slope-angle-or-avalanche-risk-layer-for-offline-use
[om-h99]: https://help.outmap.pro/article/99-what-s-that-red-dot-in-the-middle-of-the-screen
[om-h105]: https://help.outmap.pro/article/105-how-do-i-switch-plans-or-cancel-my-subscription
[om-japan]: https://outmap.pro/discover/japan
[os-plans]: https://support.opensnow.com/subscription/free-vs-base-vs-premium-features
[os-trial]: https://support.opensnow.com/subscription/how-does-the-free-trial-work
[os-widgets]: https://support.opensnow.com/feature-guides/ios-widgets
[os-alerts]: https://support.opensnow.com/feature-guides/snow-forecast-report-alerts
[os-finder]: https://support.opensnow.com/feature-guides/powder-finder-maps
[os-quality]: https://support.opensnow.com/feature-guides/powder-quality
[os-vision]: https://support.opensnow.com/feature-guides/powder-vision
[os-cond]: https://support.opensnow.com/feature-guides/conditions-summary
[os-fav]: https://support.opensnow.com/feature-guides/favorite-lists
[os-offline]: https://support.opensnow.com/feature-guides/offline-maps
[os-trail]: https://support.opensnow.com/feature-guides/offline-trail-maps
[os-cams]: https://support.opensnow.com/feature-guides/webcam-map
[os-live]: https://support.opensnow.com/feature-guides/live-snow
[os-15]: https://support.opensnow.com/feature-guides/15-day-forecasts
[os-3d]: https://support.opensnow.com/feature-guides/3d-maps
[os-est]: https://support.opensnow.com/faq/24-hour-snow-reports-season-to-date-snowfall
[os-range]: https://support.opensnow.com/feature-guides/multi-model-forecast-range-graphs
[os-hist]: https://support.opensnow.com/feature-guides/historical-weather
[os-mine]: https://support.opensnow.com/feature-guides/my-location-forecast
[os-stations]: https://support.opensnow.com/feature-guides/weather-stations
[os-sat]: https://support.opensnow.com/feature-guides/recent-satellite-maps
[os-any]: https://support.opensnow.com/feature-guides/forecast-anywhere
[os-slr]: https://support.opensnow.com/faq/how-to-read-snow-ratio
[os-colour]: https://support.opensnow.com/faq/blue-orange-snow-forecast-bars
[os-dayalerts]: https://support.opensnow.com/faq/how-to-read-daily-forecast-alerts
[os-lang]: https://support.opensnow.com/faq/supported-devices-languages
[os-wet]: https://support.opensnow.com/feature-guides/snowmaking-wet-bulb-temp-forecast
[os-trust]: https://support.opensnow.com/faq/how-far-in-advance-can-i-trust-weather-forecasts
[os-w-report]: https://opensnow.com/location/jphakubahappoone/snow-report
[os-w-sum]: https://opensnow.com/location/jphakubahappoone/snow-summary
[os-w-cams]: https://opensnow.com/location/jphakubahappoone/cams
[os-w-region]: https://opensnow.com/explore/regions/hakuba/snow-report
[os-w-regioncams]: https://opensnow.com/explore/regions/hakuba/all-cams
[os-w-stations]: https://opensnow.com/location/jphakubahappoone/weather-stations
[os-w-japan]: https://opensnow.com/dailysnow/japan
[os-w-maps]: https://opensnow.com/location/jphakubahappoone/trail-maps
[os-w-tsugaike]: https://opensnow.com/location/jptsugaike/snow-report
[os-w-explore]: https://opensnow.com/explore
[os-w-info]: https://opensnow.com/location/jphakubahappoone/info
