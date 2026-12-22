import { loadTile } from "@/lib/pmtiles";
import { BLOCK } from "@/lib/table";

/**
 * The block's heights as one grid, for the table's light (SPEC-hakuba-table T6): the same file
 * the map draws, a zoom coarser, so the light falls on the shape that is there.
 */
export type Heights = { width: number; height: number; m: Float32Array };

const DEM = "pmtiles:///map/hakuba-dem-v1.pmtiles";
const ZOOM = 11; // 61 m a pixel
const TILE = 256;

/** Web mercator, 0 to 1 across the world. */
export const mercator = (lng: number, lat: number): [number, number] => [
  (lng + 180) / 360,
  (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2,
];
const [WEST, NORTH] = mercator(BLOCK.west, BLOCK.north);
const [EAST, SOUTH] = mercator(BLOCK.east, BLOCK.south);
export const BLOCK_ORIGIN = [WEST, NORTH] as const;
export const BLOCK_SPAN = [EAST - WEST, SOUTH - NORTH] as const;
/** A place in the block's own units: 0 to 1 from its west edge, and from its north edge. */
export const inBlock = (lng: number, lat: number): [number, number] => {
  const [x, y] = mercator(lng, lat);
  return [(x - WEST) / BLOCK_SPAN[0], (y - NORTH) / BLOCK_SPAN[1]];
};

/** Terrarium: metres from a pixel's colour. */
export const metres = (r: number, g: number, b: number): number =>
  r * 256 + g + b / 256 - 32_768;

/** The height at a place in the block, between the four pixels around it. */
export function heightAt({ width, height, m }: Heights, u: number, v: number) {
  const x = Math.min(width - 1, Math.max(0, u * width - 0.5));
  const y = Math.min(height - 1, Math.max(0, v * height - 0.5));
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [x1, y1] = [Math.min(width - 1, x0 + 1), Math.min(height - 1, y0 + 1)];
  const [fx, fy] = [x - x0, y - y0];
  const row = (y: number) =>
    m[y * width + x0] * (1 - fx) + m[y * width + x1] * fx;
  return row(y0) * (1 - fy) + row(y1) * fy;
}

/**
 * Whether the page reads back what it drew: some browsers add noise, to stop tracking, and one
 * step of red is 256 m. They leave an even patch alone, so each pixel here differs from the next.
 */
export function readsTrue(
  ctx: Pick<
    CanvasRenderingContext2D,
    "createImageData" | "putImageData" | "getImageData"
  >,
): boolean {
  const drawn = ctx.createImageData(64, 64);
  for (let i = 0; i < drawn.data.length; i++)
    drawn.data[i] = i % 4 === 3 ? 255 : (i * 73 + (i >> 8) * 151) % 256;
  ctx.putImageData(drawn, 0, 0);
  const read = ctx.getImageData(0, 0, 64, 64).data;
  return read.every((c, i) => c === drawn.data[i]);
}

export async function loadHeights(signal: AbortSignal): Promise<Heights> {
  const n = 2 ** ZOOM;
  const [x0, y0] = [Math.floor(WEST * n), Math.floor(NORTH * n)];
  const [x1, y1] = [Math.floor(EAST * n - 1e-6), Math.floor(SOUTH * n - 1e-6)];
  const canvas = document.createElement("canvas");
  canvas.width = (x1 - x0 + 1) * TILE;
  canvas.height = (y1 - y0 + 1) * TILE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d canvas");
  if (!readsTrue(ctx))
    throw new Error("the browser changes what a canvas holds");
  const jobs: Promise<void>[] = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      jobs.push(
        (async () => {
          const data = await loadTile(`${DEM}/${ZOOM}/${x}/${y}`, signal);
          const image = await createImageBitmap(new Blob([data]), {
            colorSpaceConversion: "none",
            premultiplyAlpha: "none",
          });
          ctx.drawImage(image, (x - x0) * TILE, (y - y0) * TILE);
          image.close();
        })(),
      );
  await Promise.all(jobs);
  const left = Math.round((WEST * n - x0) * TILE);
  const top = Math.round((NORTH * n - y0) * TILE);
  const width = Math.round(BLOCK_SPAN[0] * n * TILE);
  const height = Math.round(BLOCK_SPAN[1] * n * TILE);
  const { data } = ctx.getImageData(left, top, width, height);
  const m = new Float32Array(width * height);
  for (let i = 0; i < m.length; i++)
    m[i] = Math.max(0, metres(data[4 * i], data[4 * i + 1], data[4 * i + 2]));
  return { width, height, m };
}

/** How open to the light each place is, 0 (dark) to 255. */
export type Shadows = { width: number; height: number; open: Uint8Array };

/**
 * How much of a low light reaches each pixel, 0 to 1: walks from it towards the light and
 * finds how far the highest ridge on the way stands over the ray. A wide lamp, so the edge of a
 * shadow softens with its distance from the ridge.
 */
export function castShadows(
  h: Heights,
  toLight: { east: number; north: number; rise: number },
  spanM: readonly [number, number],
): Shadows {
  const { width, height, m } = h;
  // half as fine as the heights: a quarter of the work, and its edges are soft anyway
  const [w, d] = [Math.ceil(width / 2), Math.ceil(height / 2)];
  const stepM = spanM[0] / width;
  const [dx, dy] = [toLight.east, -toLight.north];
  const out = new Uint8Array(w * d);
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      const from = m[y * width + x];
      let open = 1;
      for (let i = 2; i < 110; i += i < 24 ? 1 : 3) {
        const [sx, sy] = [Math.round(x + dx * i), Math.round(y + dy * i)];
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) break;
        const far = i * stepM;
        const over = m[sy * width + sx] - from - far * toLight.rise;
        open = Math.min(open, 1 - (over / far) * 9);
        if (open <= 0) break;
      }
      out[(y / 2) * w + x / 2] = 255 * Math.max(0, Math.min(1, open));
    }
  return { width: w, height: d, open: out };
}

// --- matrices, column by column as WebGL has them ---

export function multiply(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}

/** Gauss-Jordan; null when there is no inverse. */
export function invert(m: ArrayLike<number>): number[] | null {
  const a = Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 8 }, (_, c) =>
      c < 4 ? m[c * 4 + r] : c - 4 === r ? 1 : 0,
    ),
  );
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++)
      if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (a[p][c] === 0) return null;
    [a[c], a[p]] = [a[p], a[c]];
    const by = a[c][c];
    for (let k = 0; k < 8; k++) a[c][k] /= by;
    for (let r = 0; r < 4; r++) {
      const f = a[r][c];
      if (r === c || f === 0) continue;
      for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k];
    }
  }
  return Array.from({ length: 16 }, (_, i) => a[i % 4][4 + Math.floor(i / 4)]);
}

/** Where a ray through the screen (-1 to 1) meets the model: its place in the block, or null. */
export function pick(
  inverse: ArrayLike<number>,
  h: Heights,
  x: number,
  y: number,
): [number, number] | null {
  const at = (z: number) => {
    const p = [0, 1, 2, 3].map(
      (r) =>
        inverse[r] * x +
        inverse[4 + r] * y +
        inverse[8 + r] * z +
        inverse[12 + r],
    );
    return [p[0] / p[3], p[1] / p[3], p[2] / p[3]];
  };
  const [near, far] = [at(-1), at(1)];
  const down = far[2] - near[2];
  if (down >= 0) return null;
  // only between the highest summit and the table
  const [from, to] = [
    Math.max(0, (3200 - near[2]) / down), // the camera may be lower than that
    (0 - near[2]) / down,
  ];
  for (let i = 0; i <= 160; i++) {
    const t = from + ((to - from) * i) / 160;
    const [u, v, z] = near.map((n, k) => n + (far[k] - n) * t);
    if (u < 0 || v < 0 || u > 1 || v > 1) continue;
    if (z <= heightAt(h, u, v)) return [u, v];
  }
  return null;
}
