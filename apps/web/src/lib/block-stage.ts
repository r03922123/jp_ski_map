import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  RasterTileSource,
} from "maplibre-gl";
import {
  BLOCK_ZOOM,
  type Block,
  boundsOf,
  groundTiles,
  moved,
  shadeUrl,
} from "@/lib/block";

export const BLOCK_SHADE = "block-shade";
/** As the layer `table-top` has it (style.json). */
const ROOM_FLOOR = "#07090d";
/** Drawn by the ground's height: on a smaller model the same looks lie lower. */
const BY_HEIGHT = ["table-tint", "table-contours"];
/** Lines as wide as the ground they lie on: on a smaller model a zoom or more later. */
const BY_ZOOM: [layer: string, paint: string][] = [
  ["table-cut", "line-width"],
  ["table-crest", "line-width"],
  ["table-crest", "line-offset"],
  ["table-crest", "line-blur"],
];

/** `["interpolate", how, input, stop, value, …]` with each stop put through `f`. */
export const withStops = (
  expression: unknown,
  f: (stop: number) => number,
): ExpressionSpecification =>
  (expression as unknown[]).map((v, i) =>
    i >= 3 && i % 2 === 1 ? f(v as number) : v,
  ) as ExpressionSpecification;

type Data = Parameters<GeoJSONSource["setData"]>[0] & {
  features: { geometry: { coordinates: unknown } }[];
};
type Options = { tiles: string[]; bounds?: number[]; maxzoom?: number };

/** The ground the map stands on. MapLibre can change a source's tiles, but not their bounds. */
function setGround(map: MapLibreMap, next: Options): Options {
  const source = map.getSource("terrain") as RasterTileSource;
  const { tiles, bounds, maxzoom } = source._options as Options;
  source.setSourceProperty(() => {
    Object.assign(source._options, next);
    Object.assign(source, { tiles: next.tiles, maxzoom: next.maxzoom });
  });
  return { tiles, bounds, maxzoom };
}

/**
 * Puts a resort's own block on the table instead of the valley's (SPEC-japan-resorts "In 3D"):
 * its ground, its shading, and the table's frame round it. Returns the way back.
 */
export function layBlock(map: MapLibreMap, block: Block): () => void {
  const { id, scale } = block;
  if (!id) return () => {};
  const undo: (() => void)[] = [];
  const [west, south, east, north] = boundsOf(block);
  const was = setGround(map, {
    tiles: [groundTiles(id)],
    bounds: [west, south, east, north],
    maxzoom: BLOCK_ZOOM,
  });
  undo.push(() => setGround(map, was));

  const table = map.getSource("table") as GeoJSONSource;
  const data = map.getStyle().sources.table as unknown as {
    data: Data;
  };
  const before = data.data;
  table.setData({
    ...before,
    features: before.features.map((f: Data["features"][number]) => ({
      ...f,
      geometry: {
        ...f.geometry,
        coordinates: moved(block, f.geometry.coordinates),
      },
    })),
  } as Data);
  undo.push(() => table.setData(before));

  const repaint = (layer: string, name: string, f: (s: number) => number) => {
    const old = map.getPaintProperty(layer, name as "line-width");
    map.setPaintProperty(layer, name as "line-width", withStops(old, f));
    undo.push(() => map.setPaintProperty(layer, name as "line-width", old));
  };
  for (const layer of BY_HEIGHT)
    repaint(layer, "color-relief-color", (m) => m * scale);
  for (const [layer, name] of BY_ZOOM)
    repaint(layer, name, (z) => z - Math.log2(scale));

  map.addSource(BLOCK_SHADE, {
    type: "image",
    url: shadeUrl(block),
    coordinates: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
  });
  map.addLayer(
    {
      id: BLOCK_SHADE,
      type: "raster",
      source: BLOCK_SHADE,
      // as the valley's, which lies at 0.8 over a white ground
      paint: { "raster-fade-duration": 0, "raster-brightness-min": 0.2 },
    },
    "shade-far",
  );
  undo.push(() => {
    map.removeLayer(BLOCK_SHADE);
    map.removeSource(BLOCK_SHADE);
  });
  // the floor's tiles come after the block: a white ground would flash through until then
  const ground = map.getPaintProperty("background", "background-color");
  map.setPaintProperty("background", "background-color", ROOM_FLOOR);
  undo.push(() =>
    map.setPaintProperty("background", "background-color", ground),
  );
  // a block beside the valley lies under a part of the valley's own picture
  for (const layer of ["shade-far", "shade"]) {
    map.setLayoutProperty(layer, "visibility", "none");
    undo.push(() => map.setLayoutProperty(layer, "visibility", "visible"));
  }
  return () => {
    // the map may be gone already, or its style be on its way back (use-table-stage.ts)
    if (map.style?._loaded) for (const f of undo.reverse()) f();
  };
}
