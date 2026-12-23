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

// The table (SPEC-hakuba-table T2), hidden until the page shows it: a dark glass top with a
// lit frame, a room beyond it, and the block of terrain on it as a projection: dark ground
// brightening to the peaks, contour lines, a bright line along the cut. The light is warm
// white and amber, not a war room's cyan. Ticks only, no figures: numbers stay in cards.
const [west, south, east, north] = BLOCK;
const TABLE_MARGIN = [0.036, 0.029]; // degrees around the block, as in src/lib/table.ts
const block = [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
/** The table's outline, `share` of its margin out from the block, with round corners. */
const outline = (share) => {
  const [mx, my] = TABLE_MARGIN.map((m) => m * share);
  const [rx, ry] = [0.026 * share, 0.0208 * share];
  const corners = [
    [east + mx - rx, north + my - ry, 0],
    [west - mx + rx, north + my - ry, 90],
    [west - mx + rx, south - my + ry, 180],
    [east + mx - rx, south - my + ry, 270],
  ];
  const points = corners.flatMap(([x, y, from]) =>
    Array.from({ length: 10 }, (_, i) => {
      const a = ((from + i * 10) * Math.PI) / 180;
      return [x + rx * Math.cos(a), y + ry * Math.sin(a)].map((v) =>
        Number(v.toFixed(5)),
      );
    }),
  );
  // closed halfway along a side: a line's offset leaves a notch where a ring meets itself
  const middle = [
    (points[0][0] + points.at(-1)[0]) / 2,
    (points[0][1] + points.at(-1)[1]) / 2,
  ];
  return [middle, ...points, middle];
};
/**
 * Light fading outward: rings side by side, each its own solid colour (`at`, 0 to 1). A blurred
 * line would be cut off where its tile ends, and faint layers over each other round to nothing.
 */
const fading = (part, steps, from, to, hole) => {
  const edge = (i) => outline(from + (to - from) * (i / steps) ** 1.5);
  return Array.from({ length: steps }, (_, i) =>
    feature(
      part,
      "Polygon",
      [edge(i + 1), (i === 0 ? hole : edge(i)).toReversed()],
      { at: i / (steps - 1) },
    ),
  );
};
/** Fill colours for the rings of `fading`: pairs of `at` and colour. */
const fade = (...stops) => ["interpolate", ["linear"], ["get", "at"], ...stops];
const FRAME = 0.84; // the frame's inner edge, and the skirt's outer one, in margins
const SKIRT = 1.3;
/** Marks along the four sides, every eighth one long, like a drawing table's. */
const ticks = Array.from({ length: 57 }, (_, i) => {
  const long = i % 8 === 0 ? 0.009 : 0.004;
  const x = west + ((east - west) * i) / 56;
  const y = south + ((north - south) * i) / 56;
  const [mx, my] = TABLE_MARGIN.map((m) => m * 0.79);
  return [
    [
      [x, south - my],
      [x, south - my + long * 0.8],
    ],
    [
      [x, north + my],
      [x, north + my - long * 0.8],
    ],
    [
      [west - mx, y],
      [west - mx + long, y],
    ],
    [
      [east + mx, y],
      [east + mx - long, y],
    ],
  ];
}).flat();
const feature = (part, type, coordinates, more) => ({
  type: "Feature",
  properties: { part, ...more },
  geometry: { type, coordinates },
});
style.sources.table = {
  type: "geojson",
  buffer: 512, // the cut's lines are offset; at 128 a tile's edge shows in them close up
  data: {
    type: "FeatureCollection",
    features: [
      feature("room", "Polygon", [
        [
          [120, 25],
          [155, 25],
          [155, 48],
          [120, 48],
          [120, 25],
        ],
        outline(1).toReversed(),
      ]),
      ...fading("glow", 28, SKIRT, 3, outline(SKIRT)),
      feature("glass", "Polygon", [outline(1), block.toReversed()]),
      ...fading("shine", 16, 0, 0.8, block),
      feature("band", "Polygon", [outline(1), outline(FRAME).toReversed()]),
      feature("skirt", "Polygon", [outline(SKIRT), outline(1).toReversed()]),
      feature("rim", "LineString", outline(1)),
      feature("inner", "LineString", outline(FRAME)),
      feature("foot", "LineString", outline(SKIRT)),
      feature("ticks", "MultiLineString", ticks),
      feature("edge", "LineString", block),
    ],
  },
};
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
/** The same up to zoom 12, where a region begins: closer, a fine edge would be a road. */
const edge = (at10) => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  8,
  at10 / 4,
  12,
  at10 * 4,
];
const hidden = { visibility: "none" };
const fill = (id, part, color) => ({
  id,
  type: "fill",
  source: "table",
  filter: ["==", ["get", "part"], part],
  layout: hidden,
  paint: {
    "fill-color": color,
    "fill-antialias": false,
  },
});
const line = (id, part, color, width, rest = {}) => ({
  id,
  type: "line",
  source: "table",
  filter: ["==", ["get", "part"], part],
  layout: { ...hidden, "line-join": "round" },
  paint: { "line-color": color, "line-width": width, ...rest },
});
const byHeight = (id, stops, byZoom) => ({
  id,
  type: "color-relief",
  source: "terrain",
  layout: hidden,
  paint: {
    "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...stops],
    ...(byZoom && {
      "color-relief-opacity": ["interpolate", ["linear"], ["zoom"], ...byZoom],
    }),
  },
});
const CONTOUR = "255,236,205";
const contours = [0, `rgba(${CONTOUR},0)`];
for (let m = 800; m < 3000; m += 200) {
  const lit = `rgba(${CONTOUR},${m % 1000 === 0 ? 0.75 : 0.42})`;
  const dark = `rgba(${CONTOUR},0)`;
  contours.push(m - 9, dark, m - 2, lit, m + 2, lit, m + 9, dark);
}
const insertAt = (id, layers) => {
  const index = style.layers.findIndex((l) => l.id === id);
  if (index < 0) throw new Error(`Liberty has no ${id} layer`);
  style.layers.splice(index, 0, ...layers);
};
insertAt("waterway_tunnel", [
  byHeight("table-tint", [
    0,
    "rgba(19,24,34,0.8)",
    600,
    "rgba(19,24,34,0.74)",
    1000,
    "rgba(27,35,50,0.56)",
    1700,
    "rgba(56,68,90,0.28)",
    2300,
    "rgba(255,255,255,0)",
    3000,
    "rgba(255,255,255,0.25)",
  ]),
  // a contour is as wide as 18 m of height: close up that is a smear on gentle ground
  byHeight("table-contours", contours, [12, 1, 13.5, 0.15]),
]);
insertAt("waterway_line_label", [
  fill("table-top", "room", "#07090d"),
  fill("table-glow", "glow", fade(0, "#0f1a20", 0.35, "#0e232b", 1, "#07090d")),
  fill("table-glass", "glass", "#111824"),
  // the block's own light on the glass around it
  fill("table-shine", "shine", fade(0, "#3b424e", 1, "#111824")),
  line("table-ticks", "ticks", "#aeeef7", 1.2, { "line-opacity": 0.6 }),
  fill("table-frame", "band", "#2b3340"),
  fill("table-skirt", "skirt", "#151a22"),
  line("table-foot", "foot", "#1f8fa3", 1.6, { "line-opacity": 0.8 }),
  line("table-inner", "inner", "#7fe3f0", 1, { "line-opacity": 0.6 }),
  line("table-rim", "rim", "#8ff3ff", 2.5, { "line-blur": 0.5 }),
  // the wall takes its colour from the strip of ground at its top
  line("table-cut", "edge", "#12242c", ground(4)),
  line("table-crest", "edge", "#e4fdff", edge(1.4), {
    "line-offset": edge(-2.6),
    "line-blur": edge(0.4),
    "line-opacity": 0.95,
  }),
]);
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
