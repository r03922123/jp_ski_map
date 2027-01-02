# Spec: snow-presentation

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: snow-conditions, ski-runs, resort-catalog. Consumed by: web-app.

What each card shows, where its source goes, and what it says with no data. Colours and sizes: `DESIGN.md`.
The API does every sum and every rule; the web only draws what it is given.

## Cards

| Card | Hero | Second | Source and time | No data |
|---|---|---|---|---|
| Resort page, sky | Snow depth, the number on its map pin, with the measuring point (48px); no report: the model's "Summit depth" | New snow, reported or marked "est."; then summit temperature, marked "Forecast" | Right under each number | "—" |
| Elevation profile | The slope line, base to summit | Depth, temperature and lifts pinned at their own height | Under the drawing | No terrain: a straight line between the stated heights |
| Lifts | "n / m open" | Bar, one segment per lift: grey none, yellow some, green all | Under the bar, with how many lifts that status follows and the resort's update time | "—" and no bar. The mountain's total is never the denominator |
| Snow surface | Original words and, when mapped, one chip | Independent of the forecast | Provider and update or check time | Omit the row |
| Ski day | Overnight and daytime snow, two segments with widths in proportion | Flags: strong wind, night freeze, day thaw | On each segment | "—" |
| Hour by hour | Temperature | Snow, wind | Above the strip | The strip is left out |
| Map pin | Name and one number, the reported depth (never a model's) | A grey dot when closed | On the resort page | "—" |
| Ranking row (64px, taller when a name or walk time takes two lines) | New snow | Next three ski days as bars, lifts n/m, ride time of the next bus | Each resort's own time under its name; sources under the list | "—" |
| Home row (48px, taller where source and time need two lines) | Snow depth, the number on its map pin | New snow, lifts n/m, ride time of the next bus; "Closed" in words | Each resort's own time under its name; sources under the list | "—" |
| Departure row (56px) | Minutes until it leaves | Line, where to, clock time | – | A bus that has left fades to 40% |
| Chosen trip | Whole time (32px) | One bar, a coloured piece a leg | – | A leg with no time gets an even share |

The resort opens as a half sheet (snow depth, summit, slope); "Full report" gives the whole page. The home sheet has
three stages: 18% the next departure, 52% and 92% that and today's snow ([T9](SPEC-hakuba-table.md)). From 768 px wide all of it stands in one
380 px column beside the map. Offline, a 28 px strip on top gives the reports' own times, oldest to newest and with
their day once it has passed, and countdowns become the saved clock times, marked "cached".

- New snow has one figure everywhere (`headlineNewSnow`): the resort's, called "New snow today", else the model's,
  called "New snow, 24 h", light, grey and with "est." beside it. The resort page shows it since 2026-12-26 (owner); from
  2026-12-23 it had none, because a model's 0 under a 60 cm pin read as a mistake. What is still to fall is under
  "Snowfall forecast", apart from it.
- One report has one time, and a resort shows the same one on its map label (tooltip and accessible name), its row and
  its page. The sources under a list give the span from the oldest to the newest.
- "Lifts running" and the mountain facts' "Lifts" row use the same total from the resort's daily status, with its
  source and update time. Without a lift report, running is unknown and "Total lifts on the mountain" shows the
  catalogue inventory or, if unavailable, OpenSkiMap's breakdown.
- A depth reported at one point is drawn with that point's name (黒菱). Its height isn't published, so its pin sits
  at mid-slope, is labelled with the name, and never says "base" or "summit".
- A row names its source beside its time ("hakubavalley.com 07:44"). A map label's source is in its accessible name and
  on the resort's page.
- Older than 90 minutes: the number turns grey and its source gets a clock. In a row, new snow, depth and lifts turn
  grey together, by the time under the resort's name.
- A report from another day is never called today's: the home heading is "Last reported snow" when no report is from
  today, and `/today` read later is the "Hakuba morning report".
- Who is open or closed is said only from a `/api/weather` answer of the last 90 minutes. A failed request brings back
  the kept answer whatever its age: on 2026-12-28 Norikura read "Closed" after it had opened.

## Offline (`apps/web/public/sw.js`)
- One app shell per build (`/sw.js?build=<id>`); the one before stays until the next build. Besides the base data, the
  newest 60 API answers are kept.
- A page that was never opened says "This page isn't saved for offline". Only `/` falls back to the map.
- In season with no lift running by the resort's own count, the status is "No lifts running", not "Open".
- "Open" and "Partly open" are said from 06:00 to 17:00. Nobody gives us the lifts' hours, so outside that, night skiing
  included, the status is "In season", in grey.
- An untimed bus has no countdown: its known time is at another stop.
- The words are fixed: "Reported" (回報), "Model estimate" (模型估計), "Forecast" for Weathernews' forecast.

## Contracts

### `GET /api/elevation-profiles` → `ElevationProfile[]`
```jsonc
{ "resortId": "happo-one", "shape": "terrain", "source": "Terrain Tiles (SRTM)",
  "points": [{ "distanceM": 0, "elevationM": 779 }, …],   // 61, base first
  "lifts": [{ "id": "…", "name": "…", "liftType": "gondola", "baseElevationM": 767, "topElevationM": 1391 }],
  "ridges": [[…61 heights…], […]] }
```
- The ground under a straight line from the resort's first access point to the top of its highest ski lift, read from
  the same Terrarium tiles the map draws (zoom 12, about 31 m a pixel). It isn't a run.
- `ridges` is the real ground 0.6 and 1.2 km beside that line, at the same 61 distances, for the hills behind it.
- Tsugaike's sightseeing ropeway doesn't count as a ski lift: it ends far above the top lift.
  Any ropeway counts only where runs reach the heights of both its ends, within 50 m (Asahidake's does).
- Tiles unreachable: `shape: "straight"`, two points from the resort's stated heights and no ridges, cached one minute. A tile that failed isn't asked for again
  within that minute, so a hanging host costs one 8 s wait, not one per resort.
- All resorts in one answer, so the service worker keeps every profile for offline.

### `GET /api/snow/ski-days` → `ResortSkiDays[]`
```jsonc
{ "resortId": "happo-one", "hoursSource": "Weathernews forecast", "hoursAsOf": "…",
  "days": [{ "date": "2026-12-24", "windMaxMs": 6, "flags": ["night_freeze", "day_thaw"],
             "overnight": { "start": "…T16:00", "end": "…T06:00", "snowCm": 4.9, "source": "Weathernews forecast", "asOf": "…", … },
             "daytime": { "start": "…T06:00", "end": "…T16:00", "snowCm": 0, … } }],   // 3 days
  "hours": [{ "at": "…", "tempC": -7, "snowCm": 0, "windMs": 3, "weatherCode": 100,
               "sun": { "azimuthDeg": 134, "altitudeDeg": 13.6 } }] }  // 24, summit
```
- The ski day of the 24th is the night before it (16:00 to 06:00) plus its daytime (06:00 to 16:00). From 16:00 the
  next day's ski day is the current one.
- One provider per segment: Weathernews if its forecast covers every hour, else Open-Meteo. Weathernews starts at the
  current hour, so a segment already under way is Open-Meteo's. The two are never added together.
- A segment under way also has `ahead`: `{start, estimates}` for its hours still to come, from the current one, which are
  those of `hours`. The card leads with it and prints its hours ("20:00–06:00"), and gives the whole segment in a small
  line under it. Before 2026-12-30 the card led with the whole night: 21 cm for GALA Yuzawa over listed hours that made 42.
  Lists, the snow history and the table add up the card's numbers for the snow still to come, each from one forecast. A
  night that is over is not in them, or the sum would mix fallen snow with coming snow and jump up at 06:00.
- `estimates` has every provider that covers the segment, the one above first: `{source, snowCm, asOf}`. The two can
  differ by half (on 2026-12-29 Goryu's daytime was 30 cm to one of them), and too few reports are scored to say which
  is nearer ([scorecard](SPEC-model-registry.md)). So the resort's page gives a night or a day from the lowest to the
  highest, "13–30 cm", with each forecast's own number under it.
- The three bars are from one forecast: on a resort's page the one that covers the most of its three days, in the resort
  list the one that covers the most days across all its rows. So no two rows compare two forecasts. A day it lacks is
  "—", even where another forecast has it: the resort's page still gives that one, under its own name.
- `asOf` is per segment: in an outage the last model run is served for up to six hours, under its own time.
- `sun` is worked out, not forecast: where the sun stands over the valley at that hour, from north and from the
  horizon (`services/api/src/hakuba_api/snow/ski_day.py`). The table's sunlight reads it ([SPEC-hakuba-table](SPEC-hakuba-table.md)).
- One missing hour makes the sum `null`, never a smaller number.

| Flag | Rule |
|---|---|
| `strong_wind` 強風 | Summit wind of 15 m/s or more in a daytime hour still ahead (JMA's word 強い風 starts there) |
| `night_freeze` 夜凍 | Above 0 °C at the foot the day before, then 0 °C or below overnight: a hard surface in the morning |
| `day_thaw` 日融 | Above 0 °C at the foot during the day |

### Added to existing answers
- `ResortSnow.newSnowAsOf`: the time of the new-snow number, which can be from another source than the depth.
- `ResortSnow.lifts` (`/api/snow/resorts`): `{open, total, asOf, source}` or `null`. Counted from the lift table on the
  resort's hakubavalley.com page, the page the depth comes from. Only an update from today counts. A lift listed twice
  (day and night) is one lift, open if either row is. `HOLD` and `STAND BY` (seen 2027-01-01) count in `total`, not in
  `open`: such a lift isn't running, and its record keeps the page's word and has status `UNKNOWN`, never `CLOSED`. Any
  other status, or a table cut short, gives `null`.
- `weatherCode`: 100 to 400 in hundreds, plus the codes of Weathernews' short-range forecast that they don't cover.
  Clear: 500, 550 (extreme heat). Partly cloudy: 600 (thin clouds). Rain: 650 (light), 850 (heavy rain or storm). Snow:
  430 (sleet), 950 (heavy snow). From [Weathernews' own table](https://wxtech.weathernews.com/products/data/api/en/table/wxcode-forecast/),
  read 2027-01-01; `weatherKindOf` in `apps/web/src/lib/weather-ui.ts` holds them.
- In `/api/weather`, `surfaceReport` carries the selected page's original `text`, `source`, publication time
  `asOf` (nullable) and read time `fetchedAt`. Prefer Japan Ski Guide where configured, then SURF&SNOW,
  then the resort's own snow table. Only an absent report allows fallback. Keep Japanese words intact.
  “Updated” / “更新” uses the snow table's own time. With no publication time use “Checked” / “確認” and
  the original read time, including on cache hits. Never borrow the depth or forecast time.
- Keep `snowQuality` for existing clients. Derive `surface` and `surfaceSource` directly from the selected report's
  original text in English or Japanese ([catalogue](../research/hakuba-snow-condition-catalogue.md)).
  Broad or unmapped words (`Dry Snow` / `乾雪`, `Hard Pack`, `Firm` / `硬め`, `Machine-Made` / `人工雪`)
  stand alone with their source and time. No words means no report or chip.
  The five categories in `services/api/src/hakuba_api/snow/models.py` stay unchanged. No model supplies a surface.

## Checks
- `services/api/tests/snow/test_ski_day.py`, `services/api/tests/snow/test_lifts_and_surface.py`,
  `services/api/tests/terrain/test_profile.py`, on pages and tiles recorded 2026-12-22.

## Hourly freezing level (S5, 2026-12-29)

The full resort profile draws a dashed 0 °C line across the slope for the selected JST hour.
The slider starts at the current hour. Show a level outside the terrain range in words without
pinning it to an invented position. Missing values show a dash. Rain below and snow above are
a guide when there is precipitation.

`/api/snow/ski-days` can include a separate `profileForecast` with its own Open-Meteo model
source, asOf and 24 hours. Use the access point's freezing_level_height at the start of the hour.
Show "Rain likely" with the first remaining hour for which the lower point has positive modelled
rain or showers. Those two amounts are stamped at the end of the hour. An hour that starts and ends
below 0 °C there has no rain: the model counts snow showers among its showers. Temperature alone never
triggers this flag. The extra fields travel with the existing batch and leave Weathernews priority,
resort reports and snow totals unchanged.
