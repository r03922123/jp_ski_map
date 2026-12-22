# Spec: hakuba-table

> Module of [SPEC.md](SPEC.md). Depends on: web-app, snow-presentation, ski-runs, bus-schedules. Status: in progress
> (Phase 3, 2026-12-22).

The whole valley as one model on a table: a bounded block of terrain the skier walks around while planning. Only the
look and the camera change; every number still comes from the API and stays on a solid card.

## Tickets

| Ticket | What | Done when |
|---|---|---|
| T1 terrain | Terrarium PMTiles of the Hakuba bbox (137.70–137.98 E, 36.55–36.84 N), z12–15, with baked hillshade and ambient occlusion | Size measured and in the PR; the files are in the offline pack; the offline spec draws them |
| T2 table | `setTerrain` 1.5×, sky and fog, pitch about 60°, cut block edges, dark margin, soft shadow; 2.5 s entry, fly to a resort, back to the panorama | Reduced motion, a repeat visit or a low frame rate skips the moves or shows the flat hillshade; nothing redraws when idle |
| T3 projections | New-snow heat, lift status light, bus pulses, sunlight at a chosen hour; one at a time, 300 ms fade | Each reads an existing contract and works out no number of its own |
| T4 modes | Table (default) and Field (flat, big buttons, offline, one hand); choosing a resort or a route opens Field | The mode is in the URL; the user can switch by hand |
| T5 acceptance | Visual baselines (3 views, 390 px, offline terrain), the frame-rate fallback tested, the original 9 e2e pass in Field | All green |

## T1: the terrain files

Source: Copernicus DEM GLO-30, 30 m (owner, 2026-12-22, [PR 246](https://github.com/r03922123/jp_ski_map/pull/246)).
Its licence allows changing and sharing with a fixed notice: `DATA-LICENSES.md`, "Terrain". GSI's 5 m data would need
approval under Survey Act article 30 and is not used; no file made from it enters the repo.

`python -m hakuba_pipeline.terrain` (pipeline/, 80 s) turns two GeoTIFFs into two PMTiles files in
`apps/web/public/map/`. Nothing was installed: Pillow reads the GeoTIFF, numpy does the rest, and
`apps/web/src/lib/pmtiles.ts` reads the files.

| File | Zooms | Size | What |
|---|---|---|---|
| `hakuba-dem-v1.pmtiles` | 8–12 | 1.21 MB | Heights to 0.25 m, zero outside the block, which makes the cut |
| `hakuba-shade-v1.pmtiles` | 8–12 around the valley, 13–14 on the block | 5.55 MB | The shaded ground: three lights and ambient occlusion |

- **6.8 MB, all of it in the offline pack** (it was 2.9 MB of Terrain Tiles). `public/sw.js` keeps the whole files and
  cuts out the bytes the map asks for.
- **Heights stop at zoom 12**, not 15 as first planned: at Hakuba that is 30.6 m a pixel, the source's own detail.
  Zoom 13, 14 and 15 would add about 2.9, 7.1 and 21.9 MB (12 sampled tiles each) of the same data enlarged, which
  the map does by itself.
- A browser keeps the files for good, so a rebuild needs a new version number in their names.
- The elevation profile on a resort's page still reads Terrain Tiles (SRTM), so its heights can differ a little from
  the model's.
