# Resort card evidence · 2026-12-31

Nine of ten Hakuba operators confirm an adult day price for today.
Iwatake reports three courses we can match with confidence, but this morning’s report has expired.
Niseko United and Moiwa have separate verified fares.

## Hakuba · 2026–27

Amounts are posted adult window prices in yen. The [ticket records](../apps/web/src/lib/adult-tickets.ts) contain exact source and purchase URLs, age conditions, web requirements and date boundaries. Blank conditions remain unknown. Recheck changed offers before publishing.

| Resort | Day | Half | Night | Online day | Buy link | Next check (JST) |
|---|---:|---:|---:|---|---|---|
| Jigatake | 5,500 | — | — | — | No | Mar 14. Homepage replaces the missing rates page. No confirmed checkout. |
| Kashimayari | 6,200 | None sold | — | — | Yes | Mar 22. Extra 1,000 deposit. |
| Sanosaka | 5,700 | — | 3,800 | 5,300 | Yes | Feb 28 night, Mar 22 day. Three and five hours sold separately. |
| Goryu | 10,000 | 8,500 | 6,500 | 9,500 new | Yes | Mar 8 night, Mar 10 web, Mar 15 window. |
| Hakuba47 | 10,000 | 8,500 | — | 9,500 new | Yes | Mar 10 web, Mar 15 window. |
| Happo-One | 9,800 | 8,100 | — | 9,500 reload | Yes | Mar 23 spring change. |
| Iwatake | 7,500 | — | — | 6,500 xID | Yes | Mar 14. Extra 1,000 deposit. |
| Tsugaike | 9,800 | 7,800 | — | 7,000 xID | Yes | Mar 23 spring change. |
| Norikura | 6,500 | — | — | — | No | Jan 7. Empty advance shop. Joint Cortina pass, four hours sold separately. |
| Cortina | — | — | — | — | No | Jan 7. Operator site under maintenance. |

Goryu and Hakuba47 include a refundable 500 deposit. Both Japanese rate tables list 9,000 from March 15 through closing. The web spring dates disagree, so suppress web quotes from March 10. Recheck by March 31, a publication cutoff only. Goryu spring night tickets are 2,500 from March 8 until night operations end. Stop quoting after March 14 pending review. No fare confirms operation.

## Course report pilot

Read the [Iwatake course table](https://iwatake-mountain-resort.com/winter/course_lift) separately from the lift table. On Dec 31 at 07:40 JST East and North were marked open and White Ribbon closed. Their mapped lengths were 361, 781 and 967 m versus published 330, 700 and 1,100 m. East and North follow the corresponding lift corridors. White Ribbon matches the village side. Leave the other 30 unknown, including the partially open Back Bowl. Never extend a report from lift hours.

While the Iwatake card is open, query the read-only web route every 15 minutes. The shared cache lasts 15 minutes. The [parser](../apps/web/src/lib/iwatake.ts) matches exact names and area IDs. A change in the official markup needs a new fixture check. The 90-minute limit follows the snow report warning threshold. Without a timely report the official link and mapped filters remain available. Kashimayari and Jigatake also have dated tables. Happo-One’s approved trail guide lacks a dated individual report.

## Nationwide evidence inventory

Of 488 distinct [catalogue](../data/japan_resorts.json) IDs, 2 have approved day prices, 1 a web discount and 1 a verified purchase destination. No separately priced half-day or night tickets were confirmed. No approved fares have expired. The table below counts the 486 outstanding entries.

- [Niseko United](https://www.niseko.ne.jp/en/lift/) covers four areas. Its peak day costs 13,500. Early-season online sales are excluded. Stop quoting after April 4 because the last rate table lacks a clear period label.
- [Moiwa](https://niseko-moiwa.jp/lift-pass/) covers one area. The regular day costs 13,000 or 11,700 online. March 1 and 2 have no stated period. The shop requested browser verification, so link only to the official rate page.

| Prefecture | Approval needed | Missing URL |
|---|---:|---:|
| Hokkaido | 91 | 27 |
| Aomori | 15 | 0 |
| Iwate | 13 | 4 |
| Miyagi | 10 | 0 |
| Akita | 15 | 8 |
| Yamagata | 20 | 8 |
| Fukushima | 19 | 5 |
| Tochigi | 3 | 0 |
| Gunma | 21 | 1 |
| Saitama | 1 | 0 |
| Niigata | 48 | 4 |
| Toyama | 7 | 1 |
| Ishikawa | 6 | 0 |
| Fukui | 4 | 1 |
| Yamanashi | 3 | 0 |
| Nagano | 69 | 2 |
| Gifu | 17 | 1 |
| Shizuoka | 2 | 0 |
| Aichi | 1 | 0 |
| Mie | 1 | 0 |
| Shiga | 8 | 0 |
| Hyogo | 15 | 1 |
| Nara | 1 | 0 |
| Tottori | 7 | 0 |
| Shimane | 3 | 0 |
| Okayama | 3 | 2 |
| Hiroshima | 10 | 1 |
| Yamaguchi | 1 | 0 |
| Tokushima | 1 | 0 |
| Ehime | 3 | 0 |
| Saga | 0 | 1 |
| Oita | 1 | 0 |
| Total | 419 | 67 |
