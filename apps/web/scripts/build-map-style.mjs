// Rebuilds public/map/style.json: OpenFreeMap's Liberty style in our winter palette, with the
// terrain under water, roads and labels. Run it to take an upstream change, then look at the
// diff. To try a look by hand, open the JSON in Maputnik (https://maputnik.github.io) and copy
// what you keep into PALETTE, or the next run loses it.
//   node scripts/build-map-style.mjs
import { writeFileSync } from "node:fs";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
const TERRAIN =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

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
  else if (id === "landcover_ice") paint(layer, { "fill-color": PALETTE.ice });
  else if (type === "fill" && /^(landcover|landuse|park)/.test(id))
    paint(layer, {
      "fill-color": /wood/.test(id) ? PALETTE.forest : PALETTE.open,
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
style.sources.terrain = {
  type: "raster-dem",
  tiles: [TERRAIN],
  encoding: "terrarium",
  tileSize: 256,
  // ~31 m a pixel, the source's own detail here (SRTM, 30 m): z13 only adds a pebbled noise
  maxzoom: 12,
};
// above land cover, under water, roads and labels
const at = style.layers.findIndex((l) => l.id === "waterway_tunnel");
if (at < 0) throw new Error("Liberty has no waterway_tunnel layer any more");
style.layers.splice(at, 0, {
  id: "hillshade",
  type: "hillshade",
  source: "terrain",
  paint: {
    "hillshade-illumination-direction": 315,
    "hillshade-exaggeration": 0.45,
    "hillshade-shadow-color": "#5b7ea3",
    "hillshade-highlight-color": "#ffffff",
    "hillshade-accent-color": "#8fb0cd",
  },
});

writeFileSync(
  new URL("../public/map/style.json", import.meta.url),
  `${JSON.stringify(style, null, 2)}\n`,
);
