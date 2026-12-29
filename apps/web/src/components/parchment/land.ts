import type { Block } from "@/lib/block";
import { readTile, type TileFeature } from "@/lib/vector-tile";
import { onSheetFromWorld } from "./hachures";
import type { Place } from "./ink-data";
import { type Point, SHEET, thin } from "./project";

/**
 * What lies round a resort outside the valley: peaks, huts, water, railway and paths of
 * OpenStreetMap, out of the same tiles as the home page's map (SPEC-parchment-map "Every resort
 * in Japan"). The browser reads the few its sheet lies on, as a map does; none are collected.
 */
export const TILES_URL = "https://tiles.openfreemap.org/planet"; // as style.json's
/** Only the deepest tiles have every peak, hut and path. */
const ZOOM = 14;
const LAYERS = [
  "mountain_peak",
  "poi",
  "water",
  "water_name",
  "waterway",
  "transportation",
] as const;
const HUTS = new Set(["alpine_hut", "wilderness_hut"]);
/** Water is filled this far over its tile's edge, so that no seam shows, tile units. */
const OVER = 8;
/** Points closer than this say no more, units of the sheet. */
const FINE = 1.5;

export type Tile = { x: number; y: number; body: Uint8Array };
type Named = { ja: string; en: string };
export type Land = {
  /** peaks and huts */
  places: Place[];
  /** lakes' and ponds' names, where they stand */
  waters: (Named & { key: string; on: Point })[];
  /** every lake, pond and sea filled, and their shores */
  water: string;
  shore: string;
  rivers: (Named & { key: string; points: Point[] })[];
  river: string;
  stream: string;
  paths: string;
  rail: string;
};

/** The tiles a block's sheet lies on. */
export function tilesOf(b: Block): { z: number; x: number; y: number }[] {
  const n = 2 ** ZOOM;
  const middle = b.y + b.height / 2;
  // the sheet is as wide as the block, and not as tall
  const half = Math.min(
    b.height / 2,
    (b.width * SHEET.height) / SHEET.width / 2,
  );
  const [x0, x1] = [b.x, b.x + b.width].map((v) => Math.floor(v * n));
  const [y0, y1] = [middle - half, middle + half].map((v) => Math.floor(v * n));
  const out = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) out.push({ z: ZOOM, x, y });
  return out;
}

type XY = [number, number];
/** Its part on one side of a line; a cut line falls into pieces. */
function cut(
  part: XY[],
  axis: 0 | 1,
  at: number,
  more: boolean,
  closed: boolean,
): XY[][] {
  const holds = (p: XY) => (more ? p[axis] >= at : p[axis] <= at);
  const out: XY[][] = [[]];
  part.forEach((p, i) => {
    const last = part[i - 1];
    if (last && holds(last) !== holds(p)) {
      const t = (at - last[axis]) / (p[axis] - last[axis]);
      const edge: XY = [
        last[0] + (p[0] - last[0]) * t,
        last[1] + (p[1] - last[1]) * t,
      ];
      edge[axis] = at;
      if (holds(p) && !closed) out.push([]);
      out.at(-1)?.push(edge);
    }
    if (holds(p)) out.at(-1)?.push(p);
  });
  // a ring stays closed, or the next cut wouldn't see its last side
  if (closed && out[0].length > 1) out[0].push(out[0][0]);
  return out.filter((o) => o.length > 1);
}

/** A tile's shapes reach a little beyond it, where the next tile has them too. */
function within(part: XY[], extent: number, over: number, closed = false) {
  const [low, high] = [-over, extent + over];
  let parts = [part];
  for (const axis of [0, 1] as const)
    for (const [at, more] of [
      [low, true],
      [high, false],
    ] as const)
      parts = parts.flatMap((p) => cut(p, axis, at, more, closed));
  return parts;
}

/** A shore without the straight cuts along its tile's edge. */
function shoreOf(ring: XY[], extent: number): XY[][] {
  const onCut = (a: XY, b: XY) =>
    [0, 1].some(
      (i) => a[i] === b[i] && (a[i] === -OVER || a[i] === extent + OVER),
    );
  const out: XY[][] = [[]];
  ring.forEach((p, i) => {
    const last = ring[i - 1];
    if (last && onCut(last, p)) out.push([]);
    out.at(-1)?.push(p);
  });
  return out.filter((o) => o.length > 1);
}

/** As the valley's sheet names things (pipeline parchment.py `_names`). */
function namesOf({ tags }: TileFeature): Named | null {
  const text = (key: string) =>
    typeof tags[key] === "string" && tags[key] ? (tags[key] as string) : null;
  const ja = text("name:ja") ?? text("name");
  const en = text("name:en") ?? text("name:ja-Latn") ?? text("name:latin");
  return ja || en
    ? { ja: ja ?? (en as string), en: en ?? (ja as string) }
    : null;
}

const r = (v: number) => Math.round(v * 10) / 10;
const pathOf = (points: Point[]) =>
  points.map((p, i) => `${i ? "L" : "M"}${r(p.x)} ${r(p.y)}`).join("");
const longOf = (points: Point[]) =>
  points.reduce(
    (sum, p, i) =>
      i ? sum + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0,
    0,
  );

export function landOf(block: Block, tiles: Tile[]): Land {
  const n = 2 ** ZOOM;
  const places = new Map<string, Place>();
  const waters = new Map<string, Land["waters"][number]>();
  const rivers = new Map<string, Land["rivers"][number]>();
  const d = {
    water: "",
    shore: "",
    river: "",
    stream: "",
    paths: "",
    rail: "",
  };

  for (const tile of tiles) {
    const layers = readTile(tile.body, LAYERS);
    const each = (name: (typeof LAYERS)[number], extentOf = 4096) => {
      const layer = layers.get(name);
      const extent = layer?.extent ?? extentOf;
      const sheet = ([x, y]: XY) =>
        onSheetFromWorld(
          block,
          (tile.x + x / extent) / n,
          (tile.y + y / extent) / n,
        );
      return { features: layer?.features ?? [], extent, sheet };
    };
    /** a named point of this tile's own, on the sheet */
    const points = (name: (typeof LAYERS)[number]) => {
      const { features, extent, sheet } = each(name);
      return features.flatMap((f) => {
        const names = namesOf(f);
        const at = f.kind === "point" ? f.parts[0]?.[0] : undefined;
        if (!names || !at || at.some((v) => v < 0 || v >= extent)) return [];
        const on = sheet(at);
        const seen =
          on.x > 0 && on.y > 0 && on.x < SHEET.width && on.y < SHEET.height;
        return seen ? [{ f, names, on }] : [];
      });
    };
    const lines = (f: TileFeature, layer: ReturnType<typeof each>) =>
      f.parts.flatMap((part) =>
        within(part, layer.extent, 0).map((p) =>
          thin(p.map(layer.sheet), FINE),
        ),
      );

    const place = (kind: "peak" | "hut", layer: "mountain_peak" | "poi") => {
      for (const { f, names, on } of points(layer)) {
        if (kind === "hut" && !HUTS.has(String(f.tags.subclass))) continue;
        if (kind === "peak" && f.tags.class === "saddle") continue;
        const id = `${kind}:${names.ja}:${Math.round(on.x / 20)}:${Math.round(on.y / 20)}`;
        const m = Number(f.tags.ele);
        places.set(id, {
          id,
          kind,
          ...names,
          ...on,
          ...(kind === "peak" && Number.isFinite(m) && { m: Math.round(m) }),
        });
      }
    };
    place("peak", "mountain_peak");
    place("hut", "poi");

    for (const { names, on } of points("water_name"))
      waters.set(names.ja, { ...names, key: names.ja, on });
    const water = each("water");
    for (const f of water.features) {
      if (f.kind !== "area" || f.tags.class === "swimming_pool") continue;
      for (const ring of f.parts)
        for (const p of within(ring, water.extent, OVER, true)) {
          d.water += `${pathOf(thin(p.map(water.sheet), FINE / 2))}Z`;
          for (const s of shoreOf(p, water.extent))
            d.shore += pathOf(thin(s.map(water.sheet), FINE / 2));
        }
    }
    const ways = each("waterway");
    for (const f of ways.features) {
      if (f.kind !== "line" || f.tags.brunnel === "tunnel") continue;
      const main = f.tags.class === "river";
      if (!main && f.tags.class !== "stream") continue; // a ditch or a drain
      const names = main ? namesOf(f) : null;
      for (const p of lines(f, ways)) {
        d[main ? "river" : "stream"] += pathOf(p);
        // its name stands on its longest piece
        if (names && longOf(p) > longOf(rivers.get(names.ja)?.points ?? []))
          rivers.set(names.ja, { ...names, key: names.ja, points: p });
      }
    }
    const roads = each("transportation");
    for (const f of roads.features) {
      if (f.kind !== "line" || f.tags.brunnel === "tunnel") continue;
      const path = f.tags.class === "path" && f.tags.subclass === "path";
      const rail = f.tags.class === "rail" && !f.tags.service;
      if (!path && !rail) continue;
      for (const p of lines(f, roads)) d[path ? "paths" : "rail"] += pathOf(p);
    }
  }
  return {
    ...d,
    places: [...places.values()].sort((a, b) => (b.m ?? 0) - (a.m ?? 0)),
    waters: [...waters.values()],
    rivers: [...rivers.values()],
  };
}

/** The tiles under a sheet. One that is missing fails them all: a hole would look like no peak. */
export async function loadTiles(
  block: Block,
  signal?: AbortSignal,
): Promise<Tile[]> {
  const ask = async (url: string) => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`no map tile: ${response.status}`);
    return response;
  };
  const { tiles } = (await (await ask(TILES_URL)).json()) as {
    tiles: string[];
  };
  return Promise.all(
    tilesOf(block).map(async ({ z, x, y }) => {
      const url = tiles[0]
        .replace("{z}", `${z}`)
        .replace("{x}", `${x}`)
        .replace("{y}", `${y}`);
      const body = new Uint8Array(await (await ask(url)).arrayBuffer());
      return { x, y, body };
    }),
  );
}
