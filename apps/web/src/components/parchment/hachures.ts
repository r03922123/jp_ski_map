import { type Block, boundsOf, EARTH_M, inBlock } from "@/lib/block";
import { type Heights, heightAt } from "@/lib/table-light/heights";
import type { Strokes } from "./ink-data";
import { type Point, SHEET } from "./project";

/**
 * A resort's own sheet: its block, as wide as the paper; what the paper is too short for is cut
 * off evenly at the top and the bottom. The slopes are drawn here, in the browser, by the rules
 * the valley's were (pipeline/src/hakuba_pipeline/parchment.py `hachures`).
 */
const tall = (b: Block) => (b.height / b.width) * SHEET.width;
const cut = (b: Block) => (tall(b) - SHEET.height) / 2;

const place = (b: Block, u: number, v: number): Point => ({
  x: u * SHEET.width,
  y: v * tall(b) - cut(b),
});
export const onSheet = (b: Block, lng: number, lat: number): Point =>
  place(b, ...inBlock(b, [lng, lat]));
/** From a place on the Web Mercator world, 0 to 1 each way. */
export const onSheetFromWorld = (b: Block, x: number, y: number): Point =>
  place(b, (x - b.x) / b.width, (y - b.y) / b.height);

/** The ground under one unit of the sheet, m (Hakuba's sheet has 10). */
export const metresAUnit = (b: Block) => {
  const [, south, , north] = boundsOf(b);
  const lat = (((south + north) / 2) * Math.PI) / 180;
  return (b.width * EARTH_M * Math.cos(lat)) / SHEET.width;
};

const FLAT_DEG = 11;
const STEEP_DEG = 42;
/** Slopes where a stroke gets heavier, degrees. */
const WEIGHTS = [24, 36];
/** The light is in the north-west: a slope facing away is inked as if this much steeper. */
const SHADE_DEG = 9;
/** Units: strokes are kept in squares, so that a browser skips the ones out of view. */
const CELL = 300;
/** The outermost ground has no height beside it. */
const EDGE = 30;

export type Stroke = { from: Point; to: Point; deg: number };

/** The same hand every time (mulberry32). */
function hand(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The heights without the source's roughness, which would turn the strokes every way. */
function smooth({ width, height, m }: Heights): Heights {
  let from = m;
  for (let round = 0; round < 2; round++) {
    const to = new Float32Array(from.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const left = from[x ? i - 1 : i];
        const right = from[x < width - 1 ? i + 1 : i];
        const up = from[y ? i - width : i];
        const down = from[y < height - 1 ? i + width : i];
        to[i] = (left + right + up + down) / 8 + from[i] / 2;
      }
    from = to;
  }
  return { width, height, m: from };
}

/**
 * Strokes straight down the slope, in rows along the contour lines: close together where it is
 * steep, far apart where it is gentle, none on the flat.
 */
export function hachures(
  block: Block,
  ground: Heights,
  /** `every`: the contours' step, m; `close` and `wide`: units between two strokes */
  { every, close, wide }: { every: number; close: number; wide: number },
  inside?: (p: Point) => boolean,
): Stroke[] {
  const heights = smooth(ground);
  const unit = metresAUnit(block);
  const [H, off] = [tall(block), cut(block)];
  const height = (x: number, y: number) =>
    heightAt(heights, x / SHEET.width, (y + off) / H);
  const reach = SHEET.width / heights.width; // one height to the next, units
  // metres down per metre, towards the east and the south
  const fallX = (x: number, y: number) =>
    (height(x - reach, y) - height(x + reach, y)) / (2 * reach * unit);
  const fallY = (x: number, y: number) =>
    (height(x, y - reach) - height(x, y + reach)) / (2 * reach * unit);
  const holds = (x: number, y: number) =>
    x > EDGE && y > EDGE && x < SHEET.width - EDGE && y < SHEET.height - EDGE;

  const random = hand(1);
  const step = close * 0.8;
  const columns = Math.ceil(SHEET.width / wide) + 1;
  const near: Point[][] = [];
  const strokes: Stroke[] = [];
  for (let row = 0; row < SHEET.height / step; row++)
    for (let col = 0; col < SHEET.width / step; col++) {
      const long = random();
      let [x, y] = [(col + long) * step, (row + random()) * step];
      if (!holds(x, y) || (inside && !inside({ x, y }))) continue;
      // onto the nearest contour
      const level = Math.round(height(x, y) / every) * every;
      let [fx, fy, g] = [0, 0, 0];
      let lost = false;
      for (let i = 0; i < 4; i++) {
        [fx, fy] = [fallX(x, y), fallY(x, y)];
        g = Math.hypot(fx, fy);
        if (g < 0.1 || !holds(x, y)) lost = true;
        if (lost || i === 3) break;
        const k = (height(x, y) - level) / (g * g) / unit;
        x += fx * k;
        y += fy * k;
      }
      const slope = (Math.atan(g) * 180) / Math.PI;
      if (lost || slope < FLAT_DEG) continue;
      const top = height(x, y);
      if (Math.abs(top - level) > every / 8) continue;
      // more where the ground falls to the south-east, less to the north-west
      const deg = slope + (SHADE_DEG * (fx + fy)) / g / Math.SQRT2;
      const t = Math.min(
        1,
        Math.max(0, (deg - FLAT_DEG) / (STEEP_DEG - FLAT_DEG)),
      );
      const apart = wide + (close - wide) * t;
      const [cx, cy] = [Math.floor(x / wide), Math.floor(y / wide)];
      let crowded = false;
      for (let j = cy - 1; j <= cy + 1 && !crowded; j++)
        for (let i = cx - 1; i <= cx + 1 && !crowded; i++)
          crowded = !!near[j * columns + i]?.some(
            (q) => Math.hypot(q.x - x, q.y - y) < apart,
          );
      if (crowded) continue;
      const own = cy * columns + cx;
      near[own] ??= [];
      near[own].push({ x, y });
      // most of the way to the next contour; less where the slope ends sooner, at a stream
      let run =
        Math.min((every / g / unit) * 0.78, wide * 1.5) * (0.85 + 0.3 * long);
      const end = () => ({ x: x + (fx / g) * run, y: y + (fy / g) * run });
      while (run > 1) {
        const e = end();
        if (holds(e.x, e.y) && top - height(e.x, e.y) >= run * unit * g * 0.4)
          break;
        run *= 0.7;
      }
      if (run > 1) strokes.push({ from: { x, y }, to: end(), deg });
    }
  return strokes;
}

/** The strokes as SVG paths, one for each square and weight. */
export function inked(strokes: Stroke[]): Strokes {
  const squares = new Map<
    string,
    { w: number; d: string; x: number; y: number }
  >();
  for (const { from, to, deg } of strokes) {
    const w = WEIGHTS.filter((least) => deg >= least).length;
    const key = `${w} ${Math.floor(from.x / CELL)} ${Math.floor(from.y / CELL)}`;
    let own = squares.get(key);
    if (!own) {
      own = { w, d: "", x: 0, y: 0 };
      squares.set(key, own);
    }
    const [ax, ay] = [Math.round(from.x), Math.round(from.y)];
    const [bx, by] = [Math.round(to.x), Math.round(to.y)];
    if (ax === bx && ay === by) continue;
    own.d += `m${ax - own.x} ${ay - own.y}l${bx - ax} ${by - ay}`;
    own.x = bx;
    own.y = by;
  }
  return [...squares.values()].map(({ w, d }) => ({ w, d }));
}

const SQUARE = 20;
/** Whether a place is near one of the points, on a grid of small squares. */
export function nearTo(points: Point[], reach: number): (p: Point) => boolean {
  const marked = new Set<number>();
  const n = Math.ceil(reach / SQUARE);
  const key = (x: number, y: number) =>
    Math.floor(y / SQUARE) * 1000 + Math.floor(x / SQUARE);
  const done = new Set<number>();
  for (const { x, y } of points) {
    if (done.has(key(x, y))) continue;
    done.add(key(x, y));
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        if (i * i + j * j <= n * n)
          marked.add(key(x + i * SQUARE, y + j * SQUARE));
  }
  return (p) => marked.has(key(p.x, p.y));
}
