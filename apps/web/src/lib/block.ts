import { queryOptions } from "@tanstack/react-query";
import { BLOCK } from "@/lib/table";
import {
  BLOCK_ORIGIN,
  BLOCK_SPAN,
  type Heights,
  heightAt,
  mercator,
} from "@/lib/table-light/heights";

/**
 * The block of terrain on the table: Hakuba's, or a resort's elsewhere in Japan
 * (SPEC-japan-resorts "In 3D"). A resort's has Hakuba's proportions at another place and size,
 * so whatever is drawn round Hakuba's is moved to it (`moved`). Its files are made by
 * pipeline/src/hakuba_pipeline/resort_blocks.py.
 */
export type Block = {
  /** the resort, or null for Hakuba Valley */
  id: string | null;
  /** its north-west corner and its size on the Web Mercator world, 0 to 1 */
  x: number;
  y: number;
  width: number;
  height: number;
  /** the height the model stands on, m above the sea: its heights count from there */
  floorM: number;
  /** its size over Hakuba's */
  scale: number;
  /** how many times its heights are drawn: 1, or more on a low block (resort_blocks.py `lift_of`) */
  lift: number;
};

type LngLat = [lng: number, lat: number];

export const EARTH_M = 40_075_016.686;
/** Hakuba's block from west to east, m. */
const HAKUBA_M = 25_480;
const VERSION = "v1"; // resort_blocks.py
const FOLDER = `/map/resorts/${VERSION}`;
export const TILE = 256;
/** The ground is made smooth between its heights up to here: 8 m a pixel. */
export const BLOCK_ZOOM = 14;

const degrees = (x: number, y: number): LngLat => [
  x * 360 - 180,
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
];

export const HAKUBA: Block = {
  id: null,
  x: BLOCK_ORIGIN[0],
  y: BLOCK_ORIGIN[1],
  width: BLOCK_SPAN[0],
  height: BLOCK_SPAN[1],
  floorM: 0,
  scale: 1,
  lift: 1,
};

/** A line of resort-blocks.json: west and north edge and width, degrees, the floor, m, and the
 * lift of a low block. */
export function blockOf(
  id: string,
  [west, north, wide, floorM, lift = 1]: readonly number[],
): Block {
  const [x, y] = mercator(west, north);
  const width = wide / 360;
  const height = (width * HAKUBA.height) / HAKUBA.width;
  const [, middle] = degrees(x, y + height / 2);
  const metres = width * EARTH_M * Math.cos((middle * Math.PI) / 180);
  return { id, x, y, width, height, floorM, scale: metres / HAKUBA_M, lift };
}

/** The height above the sea that a height of the model stands for. */
export const realHeight = ({ floorM, lift }: Block, m: number) =>
  floorM + m / lift;

/** A file of a block. Browsers keep it for good, so a lifted one has an address of its own. */
const fileOf = (name: string, lift: number) =>
  `${FOLDER}/${name}${lift === 1 ? "" : `?lift=${lift}`}`;

/** A place in the block's own units: 0 to 1 from its west edge, and from its north edge. */
export function inBlock(b: Block, at: LngLat): [number, number] {
  const [x, y] = mercator(...at);
  return [(x - b.x) / b.width, (y - b.y) / b.height];
}
export const fromBlock = (b: Block, u: number, v: number): LngLat =>
  degrees(b.x + u * b.width, b.y + v * b.height);

export const cosLat = (b: Block) =>
  Math.cos((fromBlock(b, 0.5, 0.5)[1] * Math.PI) / 180);

/** The block's edges, degrees: west, south, east, north. */
export function boundsOf(b: Block): [number, number, number, number] {
  const [west, north] = fromBlock(b, 0, 0);
  const [east, south] = fromBlock(b, 1, 1);
  return [west, south, east, north];
}

/** What stands somewhere round Hakuba's block, at the same place round this one. */
export function moved<T>(b: Block, coordinates: T): T {
  const c = coordinates as unknown;
  if (!Array.isArray(c)) return coordinates;
  if (typeof c[0] !== "number") return c.map((x) => moved(b, x)) as T;
  const at = c as unknown as LngLat;
  // the dark room reaches far beyond every table, and stays
  if (Math.abs(at[0] - BLOCK.west) > 5) return coordinates;
  return fromBlock(b, ...inBlock(HAKUBA, at)) as T;
}

export type Ground = { block: Block; heights: Heights };

/**
 * The heights out of a resort's file, m above the floor as drawn (`lift`); resort_blocks.py
 * `encode` says how they are packed. No canvas on the way: some browsers change what a page reads
 * back from one, to stop tracking, and had no 3D table or parchment slopes.
 */
export async function heightsOf(file: ArrayBuffer): Promise<Heights> {
  const head = new DataView(file);
  const [width, height] = [head.getUint16(0, true), head.getUint16(2, true)];
  const n = width * height;
  const packed = new Response(new Uint8Array(file, 4)).body as ReadableStream<
    Uint8Array<ArrayBuffer>
  >;
  const unpacked = packed.pipeThrough(new DecompressionStream("deflate"));
  const bytes = new Uint8Array(await new Response(unpacked).arrayBuffer());
  if (n === 0 || bytes.length !== 2 * n)
    throw new Error(`${bytes.length} bytes for ${width} x ${height} heights`);
  const m = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const zigzag = bytes[i] + bytes[n + i] * 256;
    const off = zigzag & 1 ? -(zigzag + 1) / 2 : zigzag / 2;
    const west = i % width > 0;
    const north = i >= width;
    m[i] =
      off +
      (west ? m[i - 1] : 0) +
      (north ? m[i - width] : 0) -
      (west && north ? m[i - width - 1] : 0);
  }
  return { width, height, m };
}

async function loadGround(id: string, signal?: AbortSignal): Promise<Ground> {
  const index = await import("./resort-blocks.json");
  const line = (index.default as Record<string, number[]>)[id];
  if (!line) throw new Error(`no ground for ${id}`);
  const block = blockOf(id, line);
  const file = await fetch(fileOf(`${id}.bin`, block.lift), { signal });
  if (!file.ok) throw new Error(`no ground for ${id}: ${file.status}`);
  return { block, heights: await heightsOf(await file.arrayBuffer()) };
}

const grounds = new Map<string, Promise<Ground>>();
/** A resort's block and its heights; kept, for the map's tiles ask for them many times. */
export function groundOf(id: string): Promise<Ground> {
  let found = grounds.get(id);
  if (!found) {
    found = loadGround(id);
    found.catch(() => grounds.delete(id)); // the next one asks again
    grounds.set(id, found);
  }
  return found;
}
export const groundQuery = (id: string) =>
  queryOptions({
    queryKey: ["ground", id],
    queryFn: () => groundOf(id),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });

export const shadeUrl = ({ id, lift }: Block) =>
  fileOf(`${id}-shade.webp`, lift);

/** One pixel's height in Terrarium's colours. */
const paint = (out: Uint8ClampedArray, i: number, metres: number) => {
  const v = Math.round((metres + 32_768) * 256);
  out[i] = v >> 16;
  out[i + 1] = (v >> 8) & 255;
  out[i + 2] = v & 255;
  out[i + 3] = 255;
};

/** A map tile of the block's heights, 0 beside it: the ground ends in a straight cut. */
export function groundTile(
  { block, heights }: Ground,
  z: number,
  x: number,
  y: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(TILE * TILE * 4);
  const n = TILE * 2 ** z;
  const across = Array.from(
    { length: TILE },
    (_, i) => ((x * TILE + i + 0.5) / n - block.x) / block.width,
  );
  for (let row = 0; row < TILE; row++) {
    const v = ((y * TILE + row + 0.5) / n - block.y) / block.height;
    for (let col = 0; col < TILE; col++) {
      const u = across[col];
      const on = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      paint(out, (row * TILE + col) * 4, on ? heightAt(heights, u, v) : 0);
    }
  }
  return out;
}

/** The blocks of these resorts, without their heights. */
export const blocksQuery = queryOptions({
  queryKey: ["blocks"],
  queryFn: async () => {
    const index = await import("./resort-blocks.json");
    return new Map(
      Object.entries(index.default as Record<string, number[]>).map(
        ([id, line]) => [id, blockOf(id, line)],
      ),
    );
  },
  staleTime: Number.POSITIVE_INFINITY,
});

/** `shadeUrl`'s picture with a soft edge (block-tiles.ts). */
export const reliefUrl = (block: Block) => `relief://${shadeUrl(block)}`;

export const groundTiles = (id: string) => `ground://${id}/{z}/{x}/{y}`;
