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

## T1: whose elevation data

GSI's elevation tiles are "basic survey results" (基本測量成果). Its rules, read 2026-12-22:

- Reading its tiles live from its server needs only a credit
  ([tile list](https://maps.gsi.go.jp/development/ichiran.html)).
- Making a different map from its elevation data needs approval under Survey Act article 30: free, about 7–14 days,
  applied for by whoever makes the map ([cases](https://www.gsi.go.jp/LAW/2930-sample.html),
  [Q2-4](https://www.gsi.go.jp/LAW/2930-qa.html), [leaflet](https://www.gsi.go.jp/common/000223838.pdf)). The
  exemption for maps placed in a website leaves out sites that are mainly a map.

So no GSI-derived file enters this public repo or production before that approval. The build takes its elevation
source as an input, so changing the source is a re-run.

### Measured (GSI source, not published)

1156 tiles; the 5 m grid lacks 0.49% of the area, which the 10 m grid fills. MB per zoom, lossless WebP, from up to
40 sampled tiles a zoom:

| Step | z12 (20 tiles) | z13 (63) | z14 (238) | z15 (918) | Total |
|---|---|---|---|---|---|
| 1/256 m | 1.61 | 5.81 | 20.79 | 74.10 | 102.3 |
| 0.25 m | 0.92 | 3.10 | 10.03 | 30.75 | 44.8 |
| 1 m | 0.59 | 1.78 | 5.01 | 14.18 | 21.6 |
