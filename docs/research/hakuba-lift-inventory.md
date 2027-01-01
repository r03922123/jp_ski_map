# Hakuba lift reports and map lines, Phase 0

All ten resorts publish individual lift rows. Use **per-lift** status only for confirmed one-to-one matches.
The names support 76 of 92 map lines. Leave the other 16 unknown.
The pages give an update time but no verified interval for the next report. Resolve that before lighting any line.

## What the source actually says

Read the ten English detail pages below on 2026-12-30 at 14:25 JST against main `608820fd`.
Each lift table has `lift name`, `current status` and `remarks`. The status cell reads
`OPEN` or `CLOSED` in this sample; `HOLD` and `STAND BY` came up on 2027-01-01. Its own `p.detail_date` has an ID starting with
`y-updateDateLift-`. For example, Happo-One's `y-updateDateLift-229` said
`2026/12/29 08:07 Update`. Even though Adam Gondola said `OPEN`, its status was unknown on the 30th.

Rows count every lift-table body row. Keys count distinct names after the adapter's grouping,
including one empty key at Happo-One, before checking the date. Lines count static features.
Pairs count unique source rows with one identifiable line, regardless of report age.

| Resort and source | Lift update JST | Rows | Keys | Lines | Pairs |
|---|---|---:|---:|---:|---:|
| [jigatake](https://www.hakubavalley.com/en/weather_en/detail_jiigatake_en/) | 12/30 14:08 | 6 | 6 | 5 | 5 |
| [kashimayari](https://www.hakubavalley.com/en/weather_en/detail_kashimayari_en/) | 12/30 08:54 | 5 | 5 | 5 | 5 |
| [sanosaka](https://www.hakubavalley.com/en/weather_en/detail_sanosaka_en/) | 12/30 14:08 | 4 | 4 | 4 | 4 |
| [goryu](https://www.hakubavalley.com/en/weather_en/detail_goryu_en/) | 12/30 08:08 | 14 | 11 | 11 | 6 |
| [hakuba47](https://www.hakubavalley.com/en/weather_en/detail_hakuba47_en/) | 12/30 07:02 | 5 | 5 | 6 | 4 |
| [happo-one](https://www.hakubavalley.com/en/weather_en/detail_happo_en/) | 12/29 08:07 | 20 | 20 | 22 | 16 |
| [iwatake](https://www.hakubavalley.com/en/weather_en/detail_iwatake_en/) | 12/30 07:56 | 10 | 10 | 9 | 8 |
| [tsugaike](https://www.hakubavalley.com/en/weather_en/detail_tsugaike_en/) | 12/30 14:08 | 17 | 16 | 15 | 13 |
| [norikura](https://www.hakubavalley.com/en/weather_en/detail_norikura_en/) | 12/30 14:08 | 9 | 9 | 9 | 9 |
| [cortina](https://www.hakubavalley.com/en/weather_en/detail_cortina_en/) | 12/30 14:09 | 6 | 6 | 6 | 6 |
| **Total** | | 96 | 92 | 92 | 76 |

## Where the names disappear

- [The adapter](../../services/api/src/hakuba_api/snow/hakubavalley.py) already fetches the whole page.
  `_table` reads the timestamp above the lift table separately from snow. `parse_lifts` requires today's
  JST date and rejects an unfamiliar status or incomplete table. It strips everything from the first
  `（`, counts a key as open if any row for it is open, then discards names, variants, remarks and individual
  states. A blank name can still count. At Goryu the ordinary Sky Four row was open and both special sessions closed.
- Replaying those pages through `parse_lifts` returned, in table order,
  `3/6, 4/5, 4/4, 9/11, 5/5, None, 5/10, 7/16, 6/9, 5/6`.
  [reported.py](../../services/api/src/hakuba_api/snow/reported.py) also rejects pre-08:00 lift stamps
  at resorts flagged for automatic timestamp changes. [report.py](../../services/api/src/hakuba_api/snow/report.py)
  exposes `lifts.{open,total,asOf,source}` with source `Reported by the resort (hakubavalley.com)`.
- [Today](../../apps/web/src/components/SnowToday.tsx) uses that fraction. The 3D table already has
  a [Lifts projection](../../apps/web/src/components/map/ProjectionLayers.tsx) that gives a whole resort
  [one state](../../apps/web/src/lib/projection.ts) based on the fraction.
  [Parchment](../../apps/web/src/components/parchment/InkLayers.tsx) draws lift lines without individual status.
  The [table spec](../specs/SPEC-hakuba-table.md) and existing legend assume only counts exist. Correct both
  when implementing the new behavior.

## Conditions for the next phase

Keep geometry static. Extend the existing snow response with named records from the same report as the fraction.
Preserve source and lift asOf on each record. Count all valid reported lifts for Today, including ones without
geometry. Never distribute that fraction across lines. Never derive status from time, forecasts or models.

Require a documented reporting cycle per resort. A page timestamp alone cannot establish that cycle.
Until verified, keep the affected lines unknown. Test missing and future stamps, JST midnight, a missed
same-day cycle, automatic restamping and a cached page aging while open. An old report must never light a line.
Keep both surfaces on one freshness decision. The nationwide [inventory](japan-detail-inventory.md) gives
no basis for extending this work outside Hakuba.

## How to read and repeat the inventory

Filter [ski lines](../../data/ski_lines.json) by `properties.kind == "lift"`. Compare
`(resortId, id[:7])` with `(resort, id)` for lifts in [parchment ski data](../../apps/web/src/components/parchment/ink/lines.json).
Both sets contain the same 92 unique keys. The short IDs below identify full IDs uniquely in this snapshot.
Use the original bilingual names because some contain extra commas. Fetch each linked page, read the first
two cells of every lift row and compare within that resort. Recheck names after any geometry refresh.

These are hand-reviewed identity matches, allowing case, punctuation, number formats, translation and
unambiguous spelling variants. Use the Japanese label to check conflicting English names such as Kurobishi 3.
A dash marks an unmatched map line. Unmatched source rows follow each table. Never join by row position.

- Goryu combines Alps 2 and 4. Its Alps 1 candidate belongs to Hakuba47 in the data. Express versus
  Telecabine and Iwatake's Gondla versus Noah need independent confirmation. Keep special sessions
  and the two EVE section reports separate until their scope is clear.
- Hakuba47 reports A and B together and draws one combined feature. That is a group, so it stays out
  of the individual matches. Happo-One splits Kokusai 3 and Nakiyama 3 into A/B lines and labels
  Nakiyama 2 as A only. Its blank row gives no identity.
- Tsugaike's T3 could refer to Han-no-ki No.3. The number alone is insufficient.
  Tsuga No.1 and Tsugaike No.1 are distinct source entries.

### jigatake

| Map ID | Map name | Source name |
|---|---|---|
| `0e5e62d` | 第４ペアリフト, Number 4 Pair Lift | 4th Pair Lift |
| `65c7570` | スノーエスカレーター, Snow Escalator | Snow escalator |
| `aeb6c6c` | 第２ペアリフト, Number 2 Lift | 2nd Pair Lift |
| `b4896d2` | 第一ペアリフト, Number 1 Pair Lift | 1st Pair Lift |
| `d416e55` | 第３ペアリフト, Number 3 Pair Lift | 3rd Pair Lift |

Unmatched source rows — TOROIKA.

### kashimayari

| Map ID | Map name | Source name |
|---|---|---|
| `35bbd83` | 第２ペアリフト, 2nd Pair Lift | 2nd Pair Lift |
| `3715271` | 第７ペアリフト, 7th Pair Lift | 7th Pair Lift |
| `5551eeb` | 第１クワッドリフト, 1st Quad Lift | 1st Quad Lift |
| `7ea0774` | 第６クワッドリフト, 6th Quad Lift | 6th Quad Lift |
| `87c17f4` | 第５ペアリフト, 5th Pair Lift | 5th Pair Lift |

Unmatched source rows — none.

### sanosaka

| Map ID | Map name | Source name |
|---|---|---|
| `0a5bb23` | 第２クワッド, Number 2 Quad | 2nd Quad Lift |
| `656a5c2` | 第３クワッド, Number 3 Quad | 3rd Quad Lift |
| `8746c7c` | 第６ペア, Number 6 Pair | 6th Pair Lift |
| `9e80251` | 第５ペア, Number 5 Pair | 5th Pair Lift |

Unmatched source rows — none.

### goryu

| Map ID | Map name | Source name |
|---|---|---|
| `1f73cc9` | とうみ第１ペア, Toomi 1st | Toomi 1st Chair Lift |
| `7013711` | 五竜テレキャビン, Goryu Telecabine | — |
| `767626d` | ミルキーフォー, Milky Four Lift | ミルキーフォーリフト |
| `779b713` | いいもり第１高速ペア, Iimori 1st Chair Lift | いいもり第1高速ペアリフト |
| `89a72e8` | とうみスカイフォー, Toomi Sky 4 | — |
| `c0c90ad` | とうみ第２ペア, Toomi 2nd | — |
| `c1805bf` | アルプス第２ペア, Alps Second Chairlift | — |
| `c2f66a6` | アルプス第４ペア, Alps Four Chair Lift | — |
| `f01fdfe` | コスモフォー, Cosmo Four Lift | LAND ROVER コスモフォーリフト |
| `f70db2f` | いいもり第６, Iimori 6th Chair Lift | いいもり第6ペアリフト |
| `fb1c973` | アルプス第３ペア, Alps No. 3 Pair | Alps 3rd Chair Lift |

Unmatched source rows — Goryu Express, Alps 1st Chair Lift, Alps 2nd・4th Chair Lift, Toomi Sky Four Lift, Toomi Sky Four Lift（Sunrise Ski）, Toomi Sky Four Lift（Night Ski）, Tomi 2nd Chair Lift, Tomi 2nd Chair Lift（Night Ski）.

### hakuba47

| Map ID | Map name | Source name |
|---|---|---|
| `08cb8fd` | 高速ペアリフト Line E, High Speed Chair Lift Line E | Pair Lift LineE (High-speed) |
| `1751eb5` | クワッドリフト Line C, Quad Lift Line C | Quad Lift Line-C |
| `24d6828` | ゴンドラリフトLine8, Gondola Lift Line 8 | Gondola  Line-8 |
| `34c710b` | アルプス第１ペア, Panarama Course Alps 1st Chair Lift | — |
| `d2f7ad0` | ペアリフト Line A,B, Chair Lift Line A,B | — |
| `ff43119` | ペアリフト Line D, Chair Lift Line D | Pair Lift LineD |

Unmatched source rows — Pair Line-A・B.

### happo-one

| Map ID | Map name | Source name |
|---|---|---|
| `170cc2b` | 国際第１ペア, Kokusai 1 | Kokusai 1 |
| `1f61a1e` | 咲花第3トリプル, Sakka 3 | Sakka 3 |
| `23bc45b` | Jumping Stadium Chair | — |
| `2b2b965` | パノラマペア, Panorama Pair | Panorama |
| `310d57e` | 兎平ペア, UsagiDaira | Usagidaira |
| `48698ae` | 黒菱第2クワッド, Kurobishi Quad | Kurobishi Quad |
| `4cc2c4e` | 北尾根第3ペア, Kita One No.3 Pair | Kitaone 3 |
| `59b9a9e` | アルペンクワッドリフト, Alpen Quad | Alpen Quad |
| `5f7e146` | 黒菱第3ペア, Kurobishi No.3 Quad | Kurobishi 3 |
| `61d14e4` | 咲花北尾根クワッド, Sakka Kita One Quad | Sakka Kitaone Quad |
| `6be1adf` | 名木山第3トリプルリフトA線, Nakiyama No 3 Triple A Line | — |
| `76f1186` | 国際第3ペア(B線), Kokusai No.3 (B Line) | — |
| `7fe0715` | 八方ゴンドラリフト「アダム」, Gondola Adam | Adam Gondola |
| `8347fc0` | 白樺第1ペア, Shirababa 1 | Shirakaba 1 |
| `95f482f` | 国際第3ペア(A線), Kokusai No.3 (A Line) | — |
| `964d501` | 名木山第3トリプルリフトB線, Nakiyama No 3 Triple B Line | — |
| `a086e0a` | グラートクワッドリフト, Grat Quad | Grat Quad |
| `c69805e` | 名木山第2ペアリフトA線, Nakiyama No 2 Pair Lift | — |
| `c7b2b0f` | 八方リーセンクワッド, Happo Riesen Quad | Happo Riesen Quad |
| `dd409e1` | 白樺第2ペア, Shirababa 2 | Shirakaba 2 |
| `ef9b89e` | 咲花第2ペア, Sakka 2 | Sakka 2 |
| `f91e15b` | スカイライン2, Skyline 2 | Skyline 2 |

Unmatched source rows — Kokusai 3, Nakiyama 3, Nakiyama 2, (blank name).

### iwatake

| Map ID | Map name | Source name |
|---|---|---|
| `5fd8de0` | ノア, Noah | — |
| `6f27cfb` | 中央高速, Chuou Kousoku | Chuou Kousoku |
| `860addb` | ３線ノース, 3 Sen North | 3sen North |
| `9709dc1` | らいペア, Rai Pair | Rai Pair |
| `9a02b86` | ４線イースト, 4 Sen East | 4sen East |
| `a91c520` | ５線サウス, 5 Sen South | 5sen South |
| `aa11098` | ビュー２, View 2 | View2 |
| `cfca5f0` | 沢リフト, Sawa Lift | Sawa |
| `ffc19ab` | かも１, Kamo 1 | Kamo 1 |

Unmatched source rows — Gondla Lift, Paradise Triple.

### tsugaike

| Map ID | Map name | Source name |
|---|---|---|
| `0797a8a` | ハンの木高速ペア, Han-no-ki High-Speed Pair | Han-no-ki High Speed Pair |
| `0edc967` | 白樺クワッド, Shirakaba Quad | Shirakaba Quad |
| `1281dad` | ハンの木第３クワッド, Han-no-ki No.3 Quad Lift | — |
| `17f5846` | からまつ高速ペア, Karamatsu High-Speed Pair | Karamatsu High Speed Pair |
| `2d228d8` | 栂池中央トリプル, Tsugaike Central Triple | Tsugaike Central Triple |
| `34a35c4` | つが第２ペア, Tsuga No.2 Pair | Tsuga No.2 Pair |
| `35f165b` | ハンの木第１クワッド, Han-no-ki No.1 Quad Lift | Han-no-ki No.1 Quad |
| `3cd51e8` | ロマンスリフト, Romance Lift | Kane-no-naru-oka Romance |
| `4279b28` | 鐘の鳴る丘スカイライナーII, Kane-no-naru-oka Sky Liner 2 | Kane-no-naru-oka Skyliner Ⅱ |
| `753f719` | 丸山第一クワッドリフト, Maruyama No.1 Quad Lift | Maruyama No.1 Quad |
| `7c03b39` | 栂池ロープウェイ, Tsugaike Ropeway, つがいけろーぷうぇい | Tsugaike Ropeway |
| `9a983ac` | チャンピオンクワッド, Champion Quad | Champion Quad |
| `a30c773` | 栂池第１ペア, Tsugaike No.1 Pair | Tsugaike No.1 Pair |
| `ba987da` | Eve Gondola | — |
| `e226305` | 鐘の鳴る丘スカイライナーIII, Kane-no-naru-oka Sky Liner 3 | Kane-no-naru-oka Skyliner Ⅲ |

Unmatched source rows — EVE Gondola, EVE Gondola（Sta.Shirakaba-Sta.Tsuga-no-mori）, Tsuga No.1 Pair, T3.

### norikura

| Map ID | Map name | Source name |
|---|---|---|
| `1386d00` | アルプス第10ペアリフト, Alps Number 10 Pair Lift | Alps No.10 Pair |
| `268f045` | アルプス第8ペアリフト, Alps Number 8 Pair Lift | Alps No.8 Pair |
| `38118e7` | アルプス第5高速ペアリフト, Alps Number 5 High Speed Pair Lift | Alps No.5 High speed Pair |
| `544b225` | アルプス第4ペアリフト, Alps Number 4 Pair Lift | Alps No.4 Pair |
| `54e3731` | アルプス第１ペアリフト, Alps Number 1 Pair Lift | Alps No.1 Pair |
| `5733bac` | アルプス第3高速ペアリフト, Alps Number 3 High Speed Pair Lift | Alps No.3 High speed Pair |
| `7eccbbc` | アルプス第6高速ペアリフト, Alps Number 6 High Speed Pair Lift | Alps No.6 Pair |
| `d22b492` | アルプス第11ペアリフト山岳観光リフト, Mountain Sightseeing Lift Alps No.11 Pair Lift | Alps No.11 Pair |
| `f12dc96` | アルプス第9ペアリフト, Alps Number 9 Lift | Alps No.9 Pair |

Unmatched source rows — none.

### cortina

| Map ID | Map name | Source name |
|---|---|---|
| `19d89d3` | コルチナ第3クワッドリフト, Cortina Number 3 Quad Lift | Cortina 3rd Quad Lift |
| `2c8fa67` | コルチナ第６ペアリフト, Cortina Number 6 Pair Lift | Cortina 6th Pair Lift |
| `3133866` | コルチナ第4ペアリフト, Cortina Number 4 Pair Lift | Cortina 4th Pair Lift |
| `47d1390` | コルチナ第１ペアリフト, Cortina Number 1 Pair Lift | Cortina 1st Pair Lift |
| `d8b0702` | コルチナ第5ペアリフト, Cortina No.5 Pair Lift | Cortina 5th Pair Lift |
| `e129a4d` | コルチナ第２クワッドリフト, Cortina Number 2 Quad Lift | Cortina 2nd Quad Lift |

Unmatched source rows — none.
