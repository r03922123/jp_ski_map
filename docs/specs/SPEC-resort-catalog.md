# Spec: resort-catalog

> Status: current.
> Module of [SPEC.md](SPEC.md). Depends on: — . Consumed by: snow-conditions, bus-schedules, resort-ranking, web-app.

## Objective
The static reference data that every other module joins on: the resorts, the access points where you start skiing, and the shuttle bus stops. It changes rarely, is edited by hand, and is validated by Pydantic.

## Data (in `data/`)

`resorts.json`: list of (stats parsed from https://www.hakubavalley.com/en/ski_resort_info_en/; access points = lower lift terminals from OSM)
```jsonc
{
  "id": "happo-one",
  "name": { "en": "Hakuba Happo-One Snow Resort", "ja": "白馬八方尾根スキー場" },
  "region": "hakuba-valley",
  "website": "https://www.happo-one.jp/en/",
  "accessPoints": [                // where you park / start skiing; routing target
    { "id": "happo-one-adam-gondola", "name": { "en": "Adam Gondola", "ja": "八方ゴンドラ「アダム」" },
      "coord": { "lat": 36.70179, "lng": 137.83683 }, "coordSource": "osm:way/31895856 (lower lift terminal)" }
  ],
  "stats": { "baseElevationM": 760, "topElevationM": 1831, "verticalM": 1071,
             "gondolas": 1, "chairLifts": 22, "runs": 16, "longestRunM": 8000, "totalRunsM": 23300, "areaHa": 220,
             "terrainPct": { "beginner": 30, "intermediate": 50, "advanced": 20 },
             "nightSkiing": null, "dayTicketJpy": 9800 },
  "hakubaValleyPass": true,
  "statsSource": "https://… (URL + date checked)"
}
```
No summit coordinate: snow-conditions queries Open-Meteo at the primary access point with `elevation` = base / top elevation (decided 2026-10-29).

`dayTicketJpy` is the adult 1-day lift ticket for the current season's main period, bought at the ticket window, in yen, without any refundable IC-card deposit; if a resort publishes only an online price for that ticket, it is that price, marked "online" in `statsSource` ([ADR-0003](../adr/0003-day-ticket-price.md), decided 2026-11-06).

How ADR-0003 applies in five cases (settled 2026-11-06). Rules 1–3 settle cases it left open; rules 4–5 restate what it decided, so this SPEC alone has them. Each keeps the values comparable and makes any choice visible in `statsSource`.

1. **Regular over peak.** If a resort sells a regular rate and a separate, higher peak rate (holidays, year-end) for the adult 1-day ticket, use the regular rate, because it covers the most days of the season. Days decide, not the page's labels. Leave out discounts first, as ADR-0003 does: a rate the page calls a discount stays a discount (Jigatake's 平日割引). Of the rates left outside early season and spring, the main period is the one that applies on the most days, whatever the page calls it: Happo-One's ハイシーズン (12/19–3/22) is 94 of its 156 days, so it is the main period, and a shorter holiday or year-end rate is a peak rate even if the page calls it high season. None of the 9 priced pages lists a peak rate (checked 2026-11-06).
2. **Joint tickets.** A ticket that also covers a neighbouring resort counts if it is the only standard adult 1-day ticket the resort's own page sells for the main period, leaving aside the Hakuba Valley pass for all 10 resorts. Its `statsSource` entry says "joint with <resort>": Goryu and Hakuba47 (with each other), Norikura (with Cortina). The partner resort still needs its own page to get a value, so Cortina stays `null`.
3. **Name the period.** "Plain" in ADR-0003's `statsSource` format means the page's price matches the definition with no choice beyond what the definition rules out (discounts, online prices): Jigatake, Kashimayari, Sanosaka. If the value is one period's price, chosen over early-season or spring rates, the note names that period with the page's dates: Happo-One (high season 12/19–3/22), Tsugaike (12/12–3/22), Goryu (12/16–3/14), Hakuba47 (12/16–3/14), Norikura (12/19–3/14). Where a page's English version gives other dates than its Japanese one, the note uses the Japanese one, the resort's own wording (Hakuba47's English page puts the window spring rate after Mar 10; its Japanese page says 3/15から, as Goryu's page does for the same ticket). Iwatake's note gives its 通常 basis instead (rule 4); its news post lists no period rates.
4. **通常 prices.** 通常 (regular) names the standard price, not a sales channel, so a 通常 price that says neither window nor online counts as the window price. If it comes from a post other than the rates page, it counts only until the rates page shows the current season; then the rates page's price replaces it at the next check. Today that is Iwatake: the 通常 ¥7,500 in its 2026–27 early-bird news, while its rates page still shows 2025–26.
5. **Online fallback.** The definition line above includes ADR-0003's online-only rule, so a reader of this SPEC alone has it. None of the 9 priced resorts needs it in 2026–27.

`bus_stops.json`: list of
```jsonc
{ "id": "stop-jr-hakuba-station",
  "name": { "en": "JR Hakuba Station", "ja": "JR白馬駅" },
  "coord": { "lat": 0, "lng": 0 },
  "servesResortId": null,                 // or "happo-one" if the stop is at a resort
  "aliases": ["JR Hakuba Station"],       // exact strings as printed in timetables (EN)
  "coordSource": "osm:node/123 | manual" }
```

## Interface
- Python: `catalog.get_resorts() -> list[Resort]`, `catalog.get_resort(id)`, `catalog.get_stops()`, `catalog.stop_by_alias(name) -> BusStop | None`.
- HTTP: `GET /api/resorts` → `Resort[]`. `GET /api/bus-stops` → `BusStop[]`.

## Acceptance Criteria
- [ ] All 10 Hakuba Valley resorts are present. Each has at least one access point with real coordinates, checked against OSM or the resort map.
- [ ] Every stop name that appears in any Hakuba Valley shuttle timetable is an alias of exactly one `BusStop`.
- [ ] Goryu has two access points (Escal Plaza, Iimori) and Happo-One has its main base areas. Multi-base resorts are modeled as multiple access points, not as multiple resorts.
- [ ] `python -m hakuba_api.validate` fails on: duplicate ids, missing EN or JA name, coordinates outside the Hakuba bounding box (lat 36.55–36.90, lng 137.75–137.95), terrain % not summing to 100.
- [ ] Every stat has a `statsSource`. Unknown stats are `null`, not guessed. For `nightSkiing` and `dayTicketJpy`, a value needs the resort's or its operator's own page that states it; for `dayTicketJpy`, that page and its basis go in `statsSource` as ADR-0003 and the five cases under Data say.

## Boundaries
- Resorts outside Hakuba Valley don't belong in `resorts.json`: they are in a catalogue of their own ([SPEC-japan-resorts](SPEC-japan-resorts.md), 2026-12-29). Ask first before moving one here.
- Never: invent stats or coordinates. Use `null` and list them under Open Questions.

## Open Questions
- Which stats can be found reliably for the small resorts (Jigatake, Sanosaka)? Missing values are left `null`. The ranking module must handle `null`.
- Do Hakuba47, Happo-One, Iwatake, Norikura and Cortina run night skiing in 2026–27? Their own pages still don't say (re-checked 2026-11-06), so `nightSkiing` stays `null` and the night-skiing filter leaves them out. Re-check in December ([follow-up 2](../ARCHITECTURE.md#follow-ups)).
- What is Cortina's 2026–27 day-ticket price? What `dayTicketJpy` means is settled in [ADR-0003](../adr/0003-day-ticket-price.md), and the other 9 resorts have a value. Cortina's own site shows a maintenance page (checked 2026-11-06), so its `dayTicketJpy` stays `null`, and the web keeps the price sort hidden until it has one. Re-check in December.

### Adult prices on resort cards (owner request, 2026-12-31)

Keep the ADR-0003 ranking field unchanged. Show the operator’s posted adult day amount, deposit terms, joint coverage, verified time limits, half-day and night options, web conditions, source, date and purchase destination. A ticket is no evidence of live operation. Select the current period in Japan. Keep unsupported and expired offers unknown.

The manual snapshot in `apps/web/src/lib/adult-tickets.ts` covers nine Hakuba resorts. Recheck Jigatake and Iwatake by March 14 because their pages lack closing dates. Jigatake’s former price path returned 404, so use the approved resort homepage. Cortina is under maintenance. Norikura’s advance shop had no products. The nationwide catalogue has no approved adult fares.

#### Spring review, 2026-12-31

Reviewed 10 records for 2026–27 against the December 31 snapshot at 645ae6c5. The proxy refused all ten rate checks (CONNECT 403), so zero were independently reverified. Retain nine previously verified day prices and seven purchase destinations. Product availability remains unchecked. Unknown ages, sale dates, deposits and eligibility stay unknown. Dates below are inclusive JST use periods. Amounts are yen. Review dates are editorial deadlines. Changing one cannot extend any offer.

| Operator and rate source | Adult window and coverage | Refundable deposit | Sale and online terms | Purchase | Gap and next review |
|---|---|---|---|---|---|
| [Cortina](https://www.hgp.co.jp/cortina/ski/) | Unknown | ? | ? | ? | Prior maintenance, retry Jan 1. Norikura cannot establish Cortina's own fare |
| [Jigatake](https://www.jiigatake.com/) | 5500 standard, 4900 weekday subject to exclusions | ? | ? | ? | No end date or shop verified, review Mar 14 |
| [Iwatake](https://iwatake-mountain-resort.com/2026/10/25/2026-2027%e6%97%a9%e5%89%b2%e3%83%aa%e3%83%95%e3%83%88%e5%88%b8%e3%80%80%e8%b2%a9%e5%a3%b2%e4%b8%ad%ef%bc%81) | 7500 standard from advance notice | +1000 | Advance 6500 with My Number and xID, 6800 elsewhere. Sale end unknown | [xID](https://ticket.nippon-ski.com/ja/iwatake-xid-1.html) | No closing date, review Mar 14 |
| [Goryu](https://www.hakubagoryu.jp/ski/pricing/lift-tickets/) | 23–64 joint with 47, 9000 through Dec 15 then 10000 through Mar 14 | 500 included | Same-day window. Regular web 9500 new or 8200 reload | [Joint](https://goryu47.com/online-liftpass.html) | Review Mar 7 before night 6500 expires. Spring and conflicting web dates withheld |
| [Hakuba47](https://hakuba47.co.jp/ja/lift-tickets/) | 23–64 joint with Goryu, same periods and amounts | 500 included | Same-day window. Same regular web terms | [Joint](https://goryu47.com/online-liftpass.html) | Review Mar 7 together, no inferred night ticket |
| [Norikura](https://www.hakunori.com/ticket/?id=lift) | Dec 12–18 5500, Dec 19–Mar 14 joint with Cortina 6500 excluding Cortina nights, Mar 15–Apr 4 5500, Wakaguri only from Mar 22 | ? | ? | Previously empty | Retry Jan 1 |
| [Kashimayari](https://www.kashimayari.net/snow/tickets/) | University age up, Dec 12–Mar 22 6200 | +1000 | Nagano 4700 with address photo ID | [Shop](https://www.asoview.com/channel/tickets/pRH8SJjLMr/) | Review by Mar 22 for later rates |
| [Sanosaka](https://sanosaka.jp/lift/) | Dec 18–Mar 22 5700 | ? | Advance 5300 | [Shop](https://www.asoview.com/channel/tickets/fjihv71LY4/) | Review [night](https://sanosaka.jp/nightski/) 3800 by Feb 28 |
| [Happo-One](https://www.happo-one.jp/ticket/) | 18–64 Dec 1–18 6400, Dec 19–Mar 22 9800, Mar 23–May 5 6400 | ? | IC reload 6200 or 9500 regular | [Shop](https://www.happo-one.jp/ticket/onlineticket) | Review spring by Mar 22 |
| [Tsugaike](https://www.tsugaike.gr.jp/snow/price) | 8000 through Dec 11, Dec 12–Mar 22 9800, Mar 23–May 5 8000 | ? | My Number and xID, new/reload 7000/6800, Nagano 6900/6700, max three per account per order | [Shop](https://tsugaike.nippon-ski.com/ja/lift-ticket.html) | Review spring by Mar 22 |

Stop showing Jigatake and Iwatake after March 14 unless new evidence supports a period. This is a conservative display limit. Goryu and Hakuba47 have a published regular end date. In both cases show unknown from March 15.
