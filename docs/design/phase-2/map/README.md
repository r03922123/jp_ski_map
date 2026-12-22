# Map style: before and after

The style is `apps/web/public/map/style.json`, made from OpenFreeMap's Liberty by
`apps/web/scripts/build-map-style.mjs`. It opens in [Maputnik](https://maputnik.github.io) as it is. Baselines of the
three viewpoints: `apps/web/e2e/map-look.spec.ts`.

| Viewpoint | Before | After |
|---|---|---|
| Happo summit | ![before](summit-before.jpg) | ![after](summit-after.jpg) |
| Goryu | ![before](goryu-before.jpg) | ![after](goryu-after.jpg) |
| Village | ![before](village-before.jpg) | ![after](village-after.jpg) |

## Terrain tiles and what they weigh

AWS Terrain Tiles (Terrarium PNG, 256 px) over the app's Hakuba box, W137.75 S36.55 E137.95 N36.90, every tile
downloaded on 2026-12-22:

| Zoom | Tiles | MB | Running total, MB |
|---|---|---|---|
| 8 | 4 | 0.42 | 0.42 |
| 9 | 4 | 0.38 | 0.81 |
| 10 | 6 | 0.52 | 1.33 |
| 11 | 8 | 0.55 | 1.87 |
| **12 (used)** | 18 | 0.98 | **2.85** |
| 13 | 66 | 2.81 | 5.66 |
| 14 | 210 | 24.43 | 30.09 |
| 15 | 779 | 80.61 | 110.70 |

**We stop at zoom 12.** All 40 tiles are saved for offline once the page is idle (`apps/web/public/sw.js`), unless the
phone is on data saver. The source here is a 30 m survey (SRTM) and zoom 12 is already about 31 m a pixel; zoom 13
doubled the size and added only a pebbled noise.

**What we give up:** the Mapterhorn tiles used before come from Japan's GSI and show sharper ridges (6.83 MB for the
same zooms, at twice the detail). Left AWS, right Mapterhorn, same style: ![comparison](dem-aws-vs-gsi.jpg)
Phase 3 replaces the AWS tiles with GSI's own data.
