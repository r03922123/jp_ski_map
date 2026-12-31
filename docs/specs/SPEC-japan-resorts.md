# Spec: japan-resorts

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: place-search, snow-conditions, ski-runs. Consumed by: web-app.
> Decision: [ADR-0014](../adr/0014-nationwide-catalogue-apart.md). Asked for by the owner on 2026-12-29.

## Objective

Every ski resort in Japan on the map, with search and a forecast, and its runs, lifts and reported snow where the
sources have them. Each has its own 3D table and its own parchment sheet (asked for the same day). Hakuba Valley keeps
everything it had. Shuttle buses, trips, the ranking, `/today` and the MCP tools stay Hakuba-only until someone asks for more.

## Data

`python -m hakuba_api.japan.refresh [folder]` writes both, by hand, once a season (openskidata.org allows one automated
download a day; it is about 1 GB):

- `data/japan_resorts.json`: 488 resorts in 32 prefectures, outside the ten of Hakuba Valley. A resort is a named
  OpenSkiMap area marked operating that has a downhill run or a lift on the map, or that Weathernews lists, and is not
  in `refresh.py`'s `CLOSED` list of areas closed for good.
- `data/japan_ski_lines/<JP-xx>.json`: their runs and lifts, by prefecture. The web app loads a prefecture when it is in view.

**The count is OpenSkiMap's, not the industry's.** About 417 resorts ran in 2025. OpenSkiMap also has small municipal
hills, lists some linked areas one by one (Mitsumata, Kagura and Tashiro), and may still call a closed hill operating.

A Weathernews spot goes to the nearest area within 2.5 km: 365 spots, 362 resorts. Only the spot's id is kept. The other
127 resorts have no report. Ids stay the same between refreshes (matched by OpenSkiMap id), so links keep working.
A row's `flags` say what is missing about a resort; it is marked, not removed, and a refresh keeps them. `no_terrain`:
no run or lift is mapped and the ground within 300 m rises less than 100 m, as at Sayama's indoor slope. `resort_blocks` sets it.
The validator checks ids, names, that each place is in Japan, and that every line belongs to a resort.

## Interface

| Endpoint | Gives |
|---|---|
| `GET /api/japan/resorts` | the catalogue |
| `GET /api/japan/ski-lines/{JP-xx}` | runs and lifts of a prefecture |
| `GET /api/japan/snow` | reported depth and how much is open, per Weathernews spot, from one request to its list |
| `GET /api/japan/resorts/{id}/forecast` | ski days, built as for Hakuba from Weathernews and Open-Meteo; the model's snow of the past 24 hours and the three days before; this hour's wind with its direction, and the base's temperature, where Weathernews lists the resort |
| `GET /api/japan/resorts/{id}/profile` | the slope from top to base, as for Hakuba; null where no lift is mapped |
| `GET /api/places/suggest?japan=true` | search with these resorts in it ([SPEC-place-search](SPEC-place-search.md) v1.19) |

**How long a forecast takes.** Weathernews and Open-Meteo are asked at once. Once Weathernews has answered, the model gets
2.5 s more; then the answer goes out without it and says `waiting`. The model's answer is kept when it comes, and the page
asks again every 4 s, four times at most, and otherwise every ten minutes while it is in view. A model that is late or down is replaced by what it said last, up to six hours ago,
with that hour as its `asOf`. Connecting to Open-Meteo is given up after 3 s and tried once more. The page asks when a card
opens, and before that when the pointer or the keyboard rests 0.2 s on a dot or a search result.

In search results and map dots their ids start with `jp:`. The page's link is `?jp=<id>`, without it.

## Behaviour

- **All of them on the flat map.** A button beside the table's shows all Japan, and leads back when the map is away from Hakuba. On the
  3D table of a small phone (under 400 × 640) it is hidden: there is no room beside "Search · Today".
- **Dots:** blue when some runs are open, grey when none are, hollow when nobody says. Names and depths appear as they fit.
  Below zoom 8 Hakuba is one button ([SPEC-web-app](SPEC-web-app.md) v1.52). Runs and lifts are drawn from zoom 10.
- **By keyboard** the dots are one stop for Tab: a menu of the resorts in view, north to south, seen while it has the focus. The
  arrow keys go through it and ring the dot, Enter opens the card, and closing the card leads back to the list (`DotList.tsx`).
- **A card** is Hakuba's (`JapanResortCard.tsx`, `lib/japan-snow.ts`). Its half has what is open, the reported depth (a span when
  the areas differ), new snow, the summit's temperature, the slope, each area, and Save, Share, 3D and parchment. **Full report** adds
  the slope with its pins and 0 °C line, the days of snow before and after, the forecast, heights, lifts and runs, and links
  to the resort's site and Google Maps. Every number has its source and time.
- **New snow is an estimate** everywhere: nobody reports it for these resorts. It is Open-Meteo's, at the summit, marked "est.", and
  its bars go from midnight to midnight (today's are the past 24 hours). It never becomes ink on the parchment.
- **Lifts running aren't published** for them. The card says so, and it and the parchment sheet lead to the resort's own site for
  lift status, cameras and a trail map, where the catalogue has one (421 of 488). Nothing is read from those
  sites. The table's light on lifts is Weathernews' word on the runs: green for all, amber for most or some, dark for none, dim for unknown. It isn't about single lifts.
- **Save** keeps `jp:<id>` in the reader's lists. In Saved it leads to its card, and it can't be My hotel, a start or a stop.
- **Share** gives the page's address. There is no picture: the share pictures are Hakuba's.
- **Relief on the flat map:** from zoom 11 the shaded ground of the blocks in view (the 3D table's own pictures, 20 at most) lies
  under the streets, its edges faded, as strong as the look asks (`JapanRelief.tsx`, `block-tiles.ts`).
- **Unknown is said, never guessed.** No report is "Not known if open" and "—", not closed and not 0 cm. A failed source
  is named as failed and leaves the rest of the card. For a multi-area resort such as Niseko United, the top badge says
  "All runs open" only when every area says so, "Most runs open" when every area is open or mostly open, and "Some runs open"
  when at least one area is skiable while another is less open or unknown; when no area is skiable and any area is unknown,
  the resort stays unknown rather than closed. If any area reports, the API includes every mapped area in catalogue
  order with null status and depth for missing rows. A resort with no rows stays absent. Weathernews's list carries no resort update time, so its timestamp is labelled
  "Checked", never "Updated".
- **No trips.** The From and To boxes neither offer nor ask for these resorts.

## In 3D

The 3D table shows one block of terrain: Hakuba's, or one resort's elsewhere. "See it in 3D" on a card puts the resort on it, and
a resort opened while the table is up stays there. "Flat map" leads back to its card, and Hakuba's button to the valley.
The link is `?view=table&jp=<id>`.

- **A block has Hakuba's proportions** at another place and size (3.6 to 14 km wide, 1.7 times the runs and lifts, wider for
  a steep mountain). So the table's frame, light and camera are Hakuba's, moved and scaled: `apps/web/src/lib/block.ts`,
  `block-stage.ts` and `use-japan-table.ts`. Heights count from the block's floor.
- **Files:** `python -m hakuba_pipeline.resort_blocks` (`pipeline/`, 6 minutes on 4 cores, 56 source files downloaded by hand)
  writes two files a resort to `apps/web/public/map/resorts/v1/`: heights 30 m apart in whole metres (`.bin`), and a picture of
  the shaded ground at 15 m. All 488 are 26 MB, about 54 KB a resort, loaded when that resort is opened. They are **not in the offline pack**.
  `apps/web/src/lib/resort-blocks.json` says where each block lies (12 KB gzip, loaded with the first one).
- **Low hills are drawn higher.** A block whose relief is under 0.09 of its width is smoothed and its heights are drawn up to
  three times, more the lower it is: 86 of the 488. The factor is the fifth number of its line in the index and in its
  files' address. The heights printed on the table's edge stay the true ones, and the parchment says the factor. The other
  402, and Hakuba's own block, are byte for byte what they were (`pipeline/tests/test_resort_blocks.py`).
- **No terrain, no entry.** A resort flagged `no_terrain` has no "See it in 3D" or "Parchment map"; its card says why, and an old
  link to its table opens the flat map.
- **On it:** the names and reported depths of every resort on the block, their runs and lifts, a beam as high as the lowest
  depth a resort reports, the sun, and this hour's snowfall from the forecast. Wind streaks where Weathernews gives the direction, for
  the hour of the answer.
- **"This resort now" and the projections** are the valley's (SPEC-hakuba-table T3, T7), of the opened resort: weather, new snow
  (and the ski days to come), sunlight by the hour, and "Runs open now" in place of lifts running. A neighbour on the block has
  "—" for what is asked for the opened resort alone. No shuttles and no live cameras: those are the valley's.
- **The heights are no picture.** Some browsers change the pixels a page reads back from a canvas, to stop tracking. A height
  would be 256 m off, so until 2026-12-29 the page refused it, and such a browser had no table and no parchment slopes. Now the
  page unpacks them itself (`block.ts` `heightsOf`). The light on Hakuba's own table still needs a true canvas, and stays away.
- **Without its file** (offline, or a failed load) the resort is on the flat map, and its card says why. So it does when the
  device drew the table too slowly.

## On parchment

`/parchment?resort=jp:<id>` is one resort's own sheet, with its slopes, runs and lifts:
[SPEC-parchment-map](SPEC-parchment-map.md), "Every resort in Japan".

## Acceptance criteria

- [x] Searching "niseko" gives Niseko United; its card opens on the flat map, and its link opens the same card.
- [x] With all Japan in view, each resort is a dot; a tap opens the nearest one.
- [x] A resort without a report shows no depth and no open or closed claim.
- [x] The evals, the MCP tools and the From and To boxes get the answers they got before.
- [x] No test calls a live source.
- [x] Every resort has a block with its own point on it, and the files, the index and the catalogue name the same resorts.
- [x] A card opens to a full report; new snow is marked as an estimate wherever it stands, and a missing number is "—".
- [x] The table's projections and "now" line are the opened resort's, never the valley's.
- [x] A card leads to the resort's 3D table and parchment sheet, and back, on desktop and phone.

## Known limits

- The forecast needs the resort's mapped heights for Open-Meteo (486 of 489; `sayama-ski-area`, `takinouecho-sakuragaoka` and `makino-kogen` lack mapped heights). Without them only Weathernews answers, if it lists the resort.
- Snow surface (SURF&SNOW) and lift-by-lift status aren't read. Reported new snow, how many lifts run, live cameras and trail maps
  have no source here that covers them: each would need one, or a link chosen by hand for each resort.
- Where Weathernews doesn't list a resort (or fails), Open-Meteo supplies hourly summit wind speed, wind direction and sky weather codes alongside temperature and snow; each forecast section carries its own provider and time, separate from observations.
- After a refresh of the catalogue the blocks are built again; a changed file needs a new version (`v1`) in its address.
- The source's heights are 30 m apart and include trees and buildings: a small hill is smoothed and still not exact, and Sayama's indoor slope is not there.
- These resorts aren't in the offline pack.

## Boundaries

- Ask first: trips or buses outside Hakuba, another snow source, a refresh on a schedule.
- Never: add these resorts to `data/resorts.json`, or copy Weathernews' texts.

### Fare evidence review, 2026-12-31

[All 488 distinct IDs by prefecture](../resort-fare-review.csv) have no approved fare source. 421 need source approval and 67 lack a URL. No current rate or conflicting term can be assessed before source review. For each of adult day, half-day, night, online and purchase destinations there are 0 verified, 488 missing and 0 previously published records expired. No shop was tested. Reconcile this snapshot against the catalogue after a refresh.

First manual review candidates pending approval, based on exact catalogue links, are [Niseko United](https://www.niseko.ne.jp/) for its combined pass and [Shiga Kogen](https://www.shigakogen.gr.jp/) for 13 entries sharing a website. Confirm the named areas and ticket scope individually. A combined pass does not establish an area rate. Limit the first batch to five IDs.
