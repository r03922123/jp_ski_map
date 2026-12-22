# DESIGN.md

The visual rules for `apps/web`. Phase 2 builds from these tokens; if a screen needs a new value, add it here first.
Background: [Slopes teardown](docs/design/slopes-teardown.md),
[the three detail-page directions](docs/design/phase-2/README.md).

## Type

| Role | Size | Style |
|---|---|---|
| Hero number (one per card) | 40–48px; 32px for a route's total time | 800, tabular numerals |
| Secondary number | 17px | 700, tabular numerals |
| Label | 11px | uppercase, letter-spacing 0.07em |
| Source and time | 11px, `mute` | always directly under its number |
| Body | 15px | 400 |

Japanese has no upper case, so labels there keep their size and spacing only.

## Colour

Text needs a contrast of at least 4.5:1. The last two columns are measured.

| Token | Value | Use | On white | On `panel` |
|---|---|---|---|---|
| `ink` | `#14233b` | text | 15.75 | 13.31 |
| `mute` | `#52617a` | labels, sources | 6.27 | 5.30 |
| `reported` | `#185fc6` | a value a resort reported; primary action | 6.02 | 5.08 |
| `model` | `#4a6987` | a model value, with the word "Model estimate" | 5.74 | 4.85 |
| `panel` | `#e4edf6` | fill under a profile | – | – |
| `run-easy` | `#1c8540` | 初級 | 4.69 | 3.96 |
| `run-intermediate` | `#cd2626` | 中級 | 5.38 | 4.55 |
| `run-advanced` | `#141418` | 上級 | 18.37 | 15.52 |

`run-easy` text goes on white only: on `panel` it is below 4.5:1.

## Data states

| State | Look |
|---|---|
| Reported | solid `reported` blue |
| Model | `model` grey-blue and the words "Model estimate" (模型估計) |
| Stale, older than 90 min | the same colour desaturated, plus a clock icon |
| No data | "—", never 0 |

- Colour never carries a state alone: the source line says it in words.
- A reported depth names its measuring point (黒菱) and is never called base or summit depth.
- Source line format: `Reported · Weathernews · 07:00` or `Model estimate · Open-Meteo · 06:00`.

## Shape and layout

- Cards: 16px radius, translucent white over the map. The map is always full-bleed.
- Touch targets: at least 48px.
- Phone first at 390px. Above 768px, cards float in a 380px column over the map.
- Loading skeletons reserve the final height, so nothing jumps.
