# Spec: snow-conditions

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: resort-catalog. Consumed by: resort-ranking, web-app.

## Objective
Give each resort a snow picture that can be compared across resorts: current depth, recent new snow, and the forecast for new snow. This feeds the "snow condition" ranking.

## Sources
One source per quantity and resort, in this order. A value from the next source is used only when the one before has none, and the source is always named.

| Quantity | First | Then | Last |
|---|---|---|---|
| Snow depth | **hakubavalley.com** resort page (`/en/weather_en/detail_<resort>_en/`), `source: "Reported by the resort (hakubavalley.com)"` | **Weathernews** `spotobs/<spotid>.json` `depth` (999 means no report), "Reported depth (Weathernews)" | **Open-Meteo** summit depth, "Open-Meteo model estimate"; none at all → `null`, "No depth data" |
| Temperature (summit, this hour) | **Weathernews** `fcst_v2/<spotid>.json`, the row whose `tm` is the current hour | — | **Open-Meteo**, for that resort's summit and base together |
| New snow, latest | **hakubavalley.com** "today's snowfall", from an update made today | — | **Open-Meteo** past 24 h at the summit, "Open-Meteo model estimate"; none → `null` |
| New snow, next 24/72 h | **Open-Meteo** (always labelled a model estimate) | — | `null` |
| Lifts open n/m, snow surface chip | see [SPEC-snow-presentation](SPEC-snow-presentation.md) | – | `null` |
| Open status | Weathernews | — | — |
| Snow quality | Japan Ski Guide where configured | SURF&SNOW | hakubavalley.com snow table, see [surface rules](SPEC-snow-presentation.md#added-to-existing-answers) |

- One path: `reported_snow` and `model_reports` feed `get_snow` (`services/api/src/hakuba_api/snow/router.py`); `/api/snow`, `/api/snow/resorts`, `/api/weather`, `/api/rank` and the agent tools all read it.
- Reported pages are fetched at most once per half hour per API instance. The answer's `s-maxage` ends with that half hour, so the CDN gives every visitor the same one.
- If none of the ten pages has a readable dated snow table, log the outage and return 502
  `UPSTREAM_UNAVAILABLE` from the snow endpoints and brief, even with a working model. A readable
  table with no current figures still allows the usual fallback. The brief offers a retry on failure.
- If all live weather feeds including radar fail, `/api/weather` returns the same error before adding
  snow data. Neither outage is cached or served from a previous slot.
- Any failure on the resort page (no date, older than 72 h, over 900 cm, a changed table) returns no reading, and the next source is used.
- Weathernews' CDN sends the forecast file without a max-age: on 2026-12-22 it still served the file of 2 December. The request carries the half hour (`?t=`), and a forecast without the current hour is dropped.
- Open-Meteo is asked with `elevation=<m>` set, so the result isn't taken from the grid cell's average height.

## Interface
- What each value must carry, and what may be shown after its day: [SPEC-api-contract](SPEC-api-contract.md).
- `GET /api/snow` → `SnowReport[]`: the model's `depthCm` base and summit, `depthCm.source` (`"model"` or `"reported"`), and with a report `reported` (cm), `reportedAt` (the page's measuring point), `provider`, `asOf`; `newSnowCm` (the model's windows; with a report also `reported`, `provider`, `asOf`), `tempC`.
- `GET /api/snow/resorts` → `ResortSnow[]`, what the map, lists and cards show:
```jsonc
{ "resortId": "happo-one", "baseDepthCm": null, "summitDepthCm": null, "newSnowCm": 0,
  "temperatureC": -2, "elevationM": 1837,
  "source": "Reported by the resort (hakubavalley.com)", "asOf": "2026-12-22T08:05:00+09:00",
  // additive: each quantity's own source
  "reportedDepthCm": 70, "reportedDepthAt": "黒菱", "depthSource": "…", "newSnowSource": "…",
  "temperatureSource": "Weathernews forecast", "temperatureAsOf": "2026-12-22T16:00:00+09:00" }
```
- A report names one measuring point, never "base" or "summit", so it goes in `reportedDepthCm` and both depth fields stay `null`: we don't guess. The UI writes "Reported depth (Kurobishi)".

## Acceptance Criteria
- [x] All 10 resorts get a report. Open-Meteo is asked at most once an hour, the reported sources once per half hour, per API instance (cache).
- [x] A missing value from upstream is `null`, never 0 (`services/api/tests/snow/test_reported.py`); the UI shows "—".
- [x] A reported depth beats the model; the model fills only a missing one and says so; three loads in one half hour are identical (`test_reported.py`).
- [ ] Unit tests against a recorded Open-Meteo fixture: 24/72 h sums are computed correctly from hourly/daily data.
- [x] `asOf` and `source` are always shown in the UI (`apps/web/tests/snow-contract.test.tsx`).
- [x] When Open-Meteo fails, the last good reports are served until their `asOf` is 6 h old (stale-if-error), and the failure is remembered for 60 s (counted from the start of the request that failed), so later requests answer at once instead of each waiting on its 15 s timeout. Requests that miss the cache together share one fetch; the cost is that requests arriving while a fetch hangs wait for it, once, even when an older report is in memory. Running out of our own request budget is not a failure: it serves the last good report too, is not remembered, and with nothing to serve stays a 503 `upstream_busy`. A real failure with nothing to serve is still a 502 (`tests/snow/test_stale.py`). The fallback lives in the API process's memory, so a fresh serverless instance has none.
- [x] An old report says so wherever it is shown. The resort card adds a line "Snow as of MM/DD HH:MM" once the report is over 90 minutes old, which also covers a list left open (`apps/web/tests/ResortList.test.tsx`); the Details line always has the time. The agent tools return `snowAsOf` and tell the model to say it when it is over an hour old (SPEC-agent-tools).

## Boundaries
- Development-first: Weathernews JSON (`spotobs`, `fcst_v2`, `ameyuki`), SURF&SNOW (`surfsnow.jp`), and official resort/alliance pages may be integrated directly with standard caching and fallback to Open-Meteo.

## Findings (2026-10-29, January 2026 historical-forecast fixture)
- New snow and temperature respond to the requested `elevation` (summits colder and snowier: Happo summit +72 cm / 72 h vs Jigatake +15 cm).
- `snow_depth` comes from the ~9–11 km model grid and barely uses elevation: neighbouring resorts share identical base depths (e.g. 41 cm for Goryu…Norikura), and Cortina reads 189/189. Depth is therefore labelled `source: "model"`, and resort-reported depth (spike below) is the real fix.
- Pydantic `to_camel` turns `past24h` into `past24H`; `NewSnow` disables the alias generator so the wire names stay `past24h` etc.

## Spike result: hakubavalley.com Weather & Lift Status (2026-10-29, ~20 min) — GO, after season opens
Page: https://www.hakubavalley.com/en/weather_en/ (lift status at `#lift`, per-resort detail at `/en/weather_en/detail_<resort>_en/`).
- **Server-rendered HTML, no API needed.** `robots.txt` allows everything except `/cms/wp-admin/`.
- **Snow depth per resort:** `.report-item > a.report-link[href*="detail_<resort>_en"]`, with `h3.gelande_name`, `.snow_status .status-item` (depth number), `.weather_status .status-label` ("Cloudy"), and `.update .date` ("2026/10/29 16:08 update").
  ```html
  <div class="status-field snow_status"><span class="status-item">0</span><span class="status-label">SNOW DEPTH</span></div>
  ```
- **Lift status per lift:** a table per resort, `<tr class="status_closed"><td>Adam Gondola</td><td>CLOSED</td></tr>` (row class `status_open` / `status_closed`). That gives "lifts open n/m".
- **Gaps:** Kashimayari, Hakuba47 and Iwatake show no depth or update time here (they link to their own sites), so those 3 keep the model depth.
- **Unknowns until the season opens (~mid-December):** whether the single depth figure is base or summit (detail pages may say), its unit (assumed cm), and how the open-lift classes look in practice. Everything reads 0 / CLOSED today.
- **Recommendation:** add a `ReportedSnowSource` adapter after the season opens (fetch at most every 30 min, fall back to the model on any parse failure), record a mid-season fixture first, then switch `depthCm.source` to `"reported"` where present. It is not built now, because off-season HTML can't validate the parser.

## Built 2026-12-22: what the season's pages showed
- Reported on 2026-12-22: nine of ten resorts, Kashimayari and Hakuba47 included. Only Iwatake is blank on both sites and keeps the model.
- The detail page has one row per measuring point (Happo-One 黒菱, Tsugaike 栂の森, Jigatake 山麓, the foot of the mountain), in cm, with its own update time.
- The page's "today's snowfall" wasn't used then: it isn't a past-24 h figure. Reversed on 2026-12-26, below.
- A depth reported at one point is not the same measurement as the model's summit depth, so a ranking that mixes nine reports with Iwatake's model value is only roughly comparable. The label says which is which.

## Changed 2026-12-26: reported new snow first (owner)
On a heavy snow day the site led with the model, and the resorts said otherwise:

| cm | Happo-One | Cortina | Goryu | Tsugaike |
|---|---|---|---|---|
| Model, past 24 h, 19:00 | 39 | 20 | 26 | 22 |
| Resort, today | 10 | 35 | 15 | 5 |

- `newSnowCm` of `/api/snow/resorts` is the resort's "today's snowfall" when its page has one, with that page's time,
  and the model's past 24 h only when it hasn't. `newSnowSource` says which. The ranking and the agent tools follow.
- The two aren't the same window. So the UI calls the first "New snow today" and the second "New snow, 24 h", and
  draws the second light, grey and with "est." beside the number.
- Only an update made today counts: from midnight to the morning report the model answers, marked.
- A blank cell is `null`; a published 0 is a report. On 2026-12-26 Iwatake published 0 cm of depth, 0 cm of new snow and
  0 °C while its neighbours had 5 to 35 cm of new snow: perhaps a form nobody filled in, but it is shown as published.
- All ten pages carried the figure that day. Weathernews publishes no new snow, and SURF&SNOW only the change in depth
  since the day before, so neither is a second source.

## Open Questions
- Where a report's measuring point sits (height): the pages don't say.

## Rolling reported snowfall (2026-12-29, issue #312 S2)

The Daily reported snow workflow runs twice daily after the morning cutoffs. It reads production
`/api/snow/resorts` and publishes a rolling `history.json` asset on the dedicated `snow-daily-v1`
data prerelease. This uses existing Actions and release storage. No source pages, forecasts or model
figures enter the file. Keep the most recent reported new snow per resort and JST date for today
and five days back. Missing days remain missing. A later revision replaces an earlier one, including
a correction to zero. Failed reads abort before publishing. The manual workflow dispatch retries it.

`GET /api/snow/history` returns only the five preceding JST dates, with resortId, cm, asOf and
source (hakubavalley). The process caches the asset via the cache registry. On a failed or invalid
download it returns 502 UPSTREAM_UNAVAILABLE. This history never substitutes for current conditions.

## Hakuba lift records (Phase 1)

The [inventory](../research/hakuba-lift-inventory.md) defines the 76 allowed resort/name pairs.
The same lifts object feeds the morning brief and snow endpoints. Keep open and total for
the daily fraction. Exclude blank names and retain session rows separately in records.
Each record carries name, source, asOf, reportedStatus, nullable short lineId and status.
Only status can drive a map line. Missing, duplicate or unmapped names mean unknown.
No reporting cycle has been verified. Keep validUntil null and all statuses UNKNOWN until
one is documented. A verified cycle expires at the earlier of the next due update and JST
midnight. Recheck on every request and when reading a cached response on screen.
