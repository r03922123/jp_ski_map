# Hakuba Snow-Condition Catalogue

> Audited on 2026-12-30 from recorded `hakubavalley.com` fixtures (`2026-12-22`, `2026-12-26`),
> live `/api/weather` output across all ten Hakuba Valley resorts, and SURF&SNOW / Japan Ski Guide
> parsers ([`models.py`](../../services/api/src/hakuba_api/snow/models.py),
> [`surfsnow.py`](../../services/api/src/hakuba_api/snow/surfsnow.py),
> [`weather.py`](../../services/api/src/hakuba_api/snow/weather.py)).

## Classification principles

1. **Single authoritative mapping:** `surface_of()` in `services/api/src/hakuba_api/snow/models.py` classifies directly from `surfaceReport.text` in both English and Japanese (without lossy pre-translation).
2. **Only clean, unambiguous terms receive one of the five chips** (`powder`, `groomed`, `icy`, `wet`, `spring`).
3. **Broad or ambiguous terms stay unmapped (`null`)** so the resort's exact original text stands alone with its source and time rather than displaying a misleading chip.
4. **No model or forecast is ever classified as a snow surface.**

## Verified Hakuba term catalogue

| Category (EN / JA chip) | Verified terms (EN) | Verified terms (JA) | Observed sources |
| --- | --- | --- | --- |
| `powder` (Powder / 粉雪) | `Powder`, `Powder Snow`, `New Snow`, `Fresh Snow` | `パウダースノー`, `パウダー`, `新雪`, `粉雪` | `hakubavalley.com` (Cortina, Kashimayari, Sanosaka, Hakuba47), Japan Ski Guide (Happo-One, Iwatake), SURF&SNOW (Kashimayari, Hakuba47) |
| `groomed` (Groomed / 圧雪) | `Groomed`, `Packed Powder`, `Packed Snow` | `圧雪` | `hakubavalley.com` (Happo-One, Norikura), SURF&SNOW |
| `icy` (Icy / アイスバーン) | `Icy`, `Ice`, `Ice Burn` | `アイスバーン`, `アイス` | `hakubavalley.com` (Hakuba47), SURF&SNOW |
| `wet` (Wet / 湿雪) | `Wet Snow`, `Wet`, `Slush` | `湿雪`, `重い雪`, `シャーベット` | `hakubavalley.com` (Sanosaka), SURF&SNOW |
| `spring` (Spring / 春雪) | `Corn Snow`, `Corn Snow Snow`, `Granular` | `ザラメ`, `ざらめ`, `ザラメ雪`, `春雪` | `hakubavalley.com` (Goryu), SURF&SNOW |

## Intentionally unmapped terms (original text shown alone, no chip)

| Term(s) | Observed source(s) | Why unmapped |
| --- | --- | --- |
| `Dry Snow`, `乾雪` | Japan Ski Guide (Goryu, 2026-12-30), SURF&SNOW (Jigatake, 2026-12-30) | Broad cold/low-moisture snow; can be dry packed piste rather than ungroomed powder. Previously over-classified as `powder`. |
| `Hard Pack` | `hakubavalley.com` (Jigatake, `2026-12-26_jiigatake.html`) | Sits between groomed piste and ice; classifying as `groomed` or `icy` would overstate either way. |
| `Firm`, `硬め` | SURF&SNOW | Ambiguous between groomed and icy. |
| `Machine-Made`, `人工雪` | SURF&SNOW | Snow origin rather than surface texture. |
| Any compound or unseen phrase | Any | Never guess; display verbatim with source and timestamp. |
