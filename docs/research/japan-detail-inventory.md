# Japan resort details, Phase 0

- Weathernews matched 362 of 489 resorts outside Hakuba. Of those, 284 had a depth.
- The nationwide feed supplied no numeric run or lift reports and no snow surface text.
- The detail view already has forecasts. Three resorts lack the heights our model request needs.

## What we measured

The [catalogue](../../data/japan_resorts.json) on main at `523840a1` matched the
[production catalogue](https://jp-ski-map.vercel.app/api/japan/resorts) row for row.
Production [health](https://jp-ski-map.vercel.app/api/health) showed build `e8dc1980`.
These are baseline API observations, before any release of this work.

At the **2026-12-30 02:30 JST** read slot, the [nationwide snow API](https://jp-ski-map.vercel.app/api/japan/snow)
agreed with the [Weathernews ski list](https://site.weathernews.jp/site/ski/json/searchdata.json)
on all 365 matched spots. A spot is one reporting area. Niseko United has four.
The other 361 resorts with a match have one each. Of 377 source spots, ten belong
to Hakuba and two (`36604`, `36611`) have no match here.

| Mutually exclusive groups | Resorts |
| --- | ---: |
| Reported depth and known opening status | 284 |
| Known opening status only | 59 |
| Listed, both values missing | 19 |
| No spot in the catalogue | 127 |
| **Total outside Hakuba** | **489** |

## Coverage by field

| Field | Resorts / 489 | Source and interpretation |
| --- | ---: | --- |
| Reported depth | 284 | Weathernews `depth` → `depthCm`. Three resorts reported zero. Blank and 999 mean missing. |
| Qualitative opening status | 343 | Weathernews `rank_num` → `status`. Code 5 is unknown. Includes closed and before opening. |
| Runs open / total | 0 | No pair in the list or API. Even “open” supplies no count. |
| Lifts open / total | 0 | No pair in the list or API. A run status says nothing about individual lifts. |
| Original snow surface text | 0 | No such field. The `powdersnow` flag occurs even before opening. It cannot establish today's snow quality. |
| Neither numeric report nor surface text | **489** | This includes all 362 matched resorts. |
| Neither depth nor known opening status | **146** | 127 unmatched plus 19 listed without usable values. |
| Source update time | 0 | No per-spot report timestamp. The API's one `asOf` identifies the half hour of retrieval for the 362 matches. Label it “checked”, never “updated by resort”. |

These counts describe the integration. Individual operators may publish more elsewhere.
OpenSkiMap supplies mapped runs at 442 resorts and lifts at 479. Those static figures
cannot supply the denominator of a daily operating report.

### Recount or look up one resort

1. Read the catalogue and the two feeds above together. Join each resort's `spots[].id`
   to Weathernews `spotid`. Compare with the API by `(resortId, spotId)`.
2. Use [parse_spot_list](../../services/api/src/hakuba_api/japan/snow.py) for depth and
   status. Count a resort once if **any** spot has a non-null value for that field.
   Include resorts missing from the response. Check the union of spot keys before
   counting new fields. This snapshot had only `spotId`, `status` and `depthCm`.
3. For this snapshot the 127 empty spot lists identify the unmatched resorts.
   The following spot IDs identify the other missing depths. All remaining matches
   had both fields. Values will change when the list refreshes.

<details>
<summary>Spot IDs for the 78 listed resorts without depth</summary>

Opening status only (59)

```text
31902 31801 31515 31309 31712 32003 31606 32002 32104 31216
31713 31307 31701 31106 33105 33102 33113 33107 33321 33402
33518 33515 33512 33510 33601 33618 33613 33608 33617 33624
33626 35427 35450 35438 35481 35504 35501 35608 35703 35710
34891 44807 34902 44805 34868 34818 34864 44802 44809 34899
44808 44801 35001 35301 36502 36913 36602 36701 37304
```

Both fields missing (19)

```text
32101 31301 31305 31621 31308 31414 31509 31517 31716 31611
31711 31104 31223 32304 33115 33521 33532 34303 44806
```

</details>

## What to reuse, in order

1. **Operating reports.** [Hakuba's card](../../apps/web/src/components/ResortCard.tsx)
   shows a catalogue run total. Only lifts have a live fraction, from the dated
   hakubavalley.com lift table. Establish a verified reporter for each new pair before
   claiming coverage. Extend the existing [report contract](../../services/api/src/hakuba_api/snow/report.py)
   and [card adapter](../../apps/web/src/lib/japan-snow.ts). Render the same value, source
   and time on the card, full report and any overlay. Keep the [lift rule](../ARCHITECTURE.md#snow)
   and existing timestamp safeguards. The API accepts today's JST updates only. The
   browser retains its last answer for ten minutes and longer on failure, with the
   original time. The daily brief stays today-only. Missing is “—” or “Not known”.
2. **Surface.** [Hakuba's weather adapter](../../services/api/src/hakuba_api/snow/weather.py)
   labels both Japan Ski Guide and SURF&SNOW as SURF&SNOW, then falls back to the
   resort's own surface. Its IDs cover the ten. The [parser](../../services/api/src/hakuba_api/snow/surfsnow.py)
   tries Japan Ski Guide in English where configured, then SURF&SNOW in Japanese.
   It can translate away the Japanese original and lacks a source timestamp.
   Preserve the actual provider and original words and
   distinguish a read time from a published time. Extend the [single mapping](../../services/api/src/hakuba_api/snow/models.py)
   from verified words, with English and Japanese labels. Review broad matches such as
   “Dry Snow” → “powder”. Show original text alongside a clean match or alone if
   ambiguous. Without text omit the chip. Never classify a forecast.
3. **Weather.** [The existing full report](../../apps/web/src/components/JapanResortCard.tsx)
   uses the ski day, hourly strip and [S5 profile](../specs/SPEC-snow-presentation.md#hourly-freezing-level-s5-2026-12-29).
   Extend the same on-demand forecast and [Open-Meteo conversion](../../services/api/src/hakuba_api/snow/ski_day.py).
   Keep current weather and the short forecast visibly separate from observations, each
   with its own provider and time. The model path currently supplies no hourly wind
   or weather code, despite the [spec](../specs/SPEC-japan-resorts.md#known-limits)
   mentioning model wind speed. Aibetsu returned null for both this hour.
   **486** have coordinates and both heights, including all 127
   unmatched resorts. Verify heights for `takinouecho-sakuragaoka`, `sayama-ski-area`
   and `makino-kogen` before requesting their base and summit. Show “—” for missing fields.

Keep [the two catalogues](../adr/0014-nationwide-catalogue-apart.md) and the existing
[source boundaries](../specs/SPEC-japan-resorts.md#boundaries). A new provider needs
approval. No additional pipeline or nationwide fan-out of forecast requests.

## Baseline and release checks

| Detail sample | Baseline API evidence, 30 December JST |
| --- | --- |
| Goryu | 100 cm from hakubavalley.com. No lift count. The API labelled “Dry Snow” as SURF&SNOW. The response cannot identify which of the two pages supplied it. |
| [Niseko United](https://jp-ski-map.vercel.app/?jp=niseko-united) | Four areas, 150–270 cm. The hourly forecast used Weathernews for the first spot. No resort-wide numeric opening report. |
| [Aibetsu Family](https://jp-ski-map.vercel.app/?jp=aibetsu-family-ski-area) | No spot. One mapped lift and two mapped runs. Operating figures unknown. Open-Meteo returned 24 hours and three ski days. |

Each phase has its own draft PR with updated counts and check results. Stop at green CI
for Lapis. After each merge, verify deployment and that production `buildId` contains
the merge. Then record separate desktop and 390 px browser results on all three
detail pages, in English and Japanese. Check numbers, missing states, labels, source
and time across surfaces. The separate 3D and parchment repairs are outside this check.
