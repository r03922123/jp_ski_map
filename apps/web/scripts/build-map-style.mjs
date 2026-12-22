// Rebuilds public/map/style.json: OpenFreeMap's Liberty style in our winter palette, over the
// valley's baked shading (SPEC-hakuba-table T1). Run it to take an upstream change, then look at the
// diff. To try a look by hand, open the JSON in Maputnik (https://maputnik.github.io) and copy
// what you keep into PALETTE, or the next run loses it.
//   node scripts/build-map-style.mjs
import { writeFileSync } from "node:fs";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
// built by pipeline/src/hakuba_pipeline/terrain.py; public/sw.js saves both for offline
const DEM = "pmtiles:///map/hakuba-dem-v1.pmtiles/{z}/{x}/{y}";
const SHADE = "pmtiles:///map/hakuba-shade-v1.pmtiles/{z}/{x}/{y}";
// that file's BLOCK and SURROUND: west, south, east, north
const BLOCK = [137.70263671875, 36.54494944, 137.98828125, 36.8444608];
// (a hair inside, so that no tile beyond the last one is asked for)
const SURROUND = [137.3731, 36.386, 138.3397, 36.9498];

const PALETTE = {
  ground: "#f3f7fb",
  forest: "#d9e6e4",
  open: "#eaf1f5",
  ice: "#ffffff",
  water: "#a5cbe6",
  road: "#ffffff",
  roadCasing: "#b9c6d3",
  mainRoad: "#fbeecb",
  mainRoadCasing: "#c3b48c",
  rail: "#8c9aaa",
  building: "#dfe6ed",
  label: "#26364d",
  halo: "#ffffff",
  table: "#272e39",
  cut: "#82776b",
};

const style = await (await fetch(LIBERTY)).json();
const paint = (layer, values) => {
  layer.paint = { ...layer.paint, ...values };
};

for (const layer of style.layers) {
  const { id, type } = layer;
  if (type === "background")
    paint(layer, { "background-color": PALETTE.ground });
  else if (id === "water") paint(layer, { "fill-color": PALETTE.water });
  else if (/^waterway_/.test(id) && type === "line")
    paint(layer, { "line-color": PALETTE.water });
  else if (type === "fill" && /^(landcover|landuse|park)/.test(id))
    // thin, so the ground's shading shows through
    paint(layer, {
      "fill-color": /ice/.test(id)
        ? PALETTE.ice
        : /wood/.test(id)
          ? PALETTE.forest
          : PALETTE.open,
      "fill-opacity": 0.3,
    });
  else if (id === "building") paint(layer, { "fill-color": PALETTE.building });
  else if (id === "building-3d")
    paint(layer, { "fill-extrusion-color": PALETTE.building });
  else if (type === "line" && /rail/.test(id))
    paint(layer, { "line-color": PALETTE.rail });
  else if (type === "line" && /^(road|bridge|tunnel)_/.test(id)) {
    const main = /motorway|trunk|secondary/.test(id);
    const casing = /casing/.test(id);
    paint(layer, {
      "line-color": casing
        ? main
          ? PALETTE.mainRoadCasing
          : PALETTE.roadCasing
        : /path/.test(id)
          ? PALETTE.roadCasing
          : main
            ? PALETTE.mainRoad
            : PALETTE.road,
    });
  } else if (type === "symbol" && /^(label_|highway-name|poi_)/.test(id))
    paint(layer, {
      "text-color": PALETTE.label,
      "text-halo-color": PALETTE.halo,
      "text-halo-width": 1.6,
      "text-halo-blur": 0,
    });
}

style.name = "Hakuba winter";
// heights, only for 3D: zero outside the block
style.sources.terrain = {
  type: "raster-dem",
  tiles: [DEM],
  encoding: "terrarium",
  tileSize: 256,
  minzoom: 8,
  maxzoom: 12, // 30.6 m a pixel, the source's own detail
  // wider than the block, for the zeros beside it
  bounds: [137.6, 36.47, 138.08, 36.92],
};
const shade = { type: "raster", tiles: [SHADE], tileSize: 256 };
style.sources["shade-far"] = {
  ...shade,
  minzoom: 8,
  maxzoom: 12,
  bounds: SURROUND,
};
style.sources.shade = { ...shade, minzoom: 13, maxzoom: 14, bounds: BLOCK };
// the ground itself: right on the background, under land cover, water, roads and labels
const at = style.layers.findIndex((l) => l.id === "background") + 1;
style.layers.splice(
  at,
  0,
  ...["shade-far", "shade"].map((source) => ({
    id: source,
    type: "raster",
    source,
    paint: { "raster-opacity": 0.8, "raster-fade-duration": 0 },
  })),
);

// The table (SPEC-hakuba-table T2), hidden until the page shows it: everything beyond the
// block covered, the block's shadow, and the band the cut wall takes its colour from.
// Over the land, water and roads, under every label.
const [west, south, east, north] = BLOCK;
const ring = [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
style.sources.table = {
  type: "geojson",
  data: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { part: "top" },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [120, 25],
              [155, 25],
              [155, 48],
              [120, 48],
              [120, 25],
            ],
            ring.toReversed(),
          ],
        },
      },
      {
        type: "Feature",
        properties: { part: "edge" },
        geometry: { type: "LineString", coordinates: ring },
      },
    ],
  },
};
const part = (name) => ["==", ["get", "part"], name];
// a width on the ground: doubles with each zoom
const ground = (at10) => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  8,
  at10 / 4,
  16,
  at10 * 64,
];
const hidden = { visibility: "none" };
const above = style.layers.findIndex((l) => l.id === "waterway_line_label");
if (above < 0) throw new Error("Liberty has no waterway_line_label layer");
style.layers.splice(
  above,
  0,
  {
    id: "table-top",
    type: "fill",
    source: "table",
    filter: part("top"),
    layout: hidden,
    paint: { "fill-color": PALETTE.table, "fill-antialias": false },
  },
  {
    id: "table-shadow",
    type: "line",
    source: "table",
    filter: part("edge"),
    layout: { ...hidden, "line-join": "round" },
    paint: {
      "line-color": "#06080c",
      "line-opacity": 0.75,
      "line-width": ground(44),
      "line-offset": ground(20),
      "line-blur": ground(38),
    },
  },
  {
    id: "table-cut",
    type: "line",
    source: "table",
    filter: part("edge"),
    layout: { ...hidden, "line-join": "miter" },
    paint: {
      "line-color": PALETTE.cut,
      "line-width": 10,
      "line-offset": 5,
    },
  },
);
// MapLibre keeps what it has drawn onto the terrain until a tile, the zoom or the set of
// visible layers changes; a paint change alone shows nothing. ProjectionLayers.tsx turns this
// empty layer on and off to have the drape drawn again.
style.layers.splice(1, 0, {
  id: "table-redraw",
  type: "background",
  layout: hidden,
  paint: { "background-opacity": 0 },
});

writeFileSync(
  new URL("../public/map/style.json", import.meta.url),
  `${JSON.stringify(style, null, 2)}\n`,
);
