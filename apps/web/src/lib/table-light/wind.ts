import type { Heights } from "@/lib/table-light/heights";
import { heightAt } from "@/lib/table-light/heights";
import type { Wind } from "@/lib/table-light/now";

/**
 * The air over the valley this hour (SPEC-hakuba-table T7). The API has the wind at each
 * resort; between them it is worked out the way WindNinja does without its fluid model:
 * spread the known winds out, then change them as little as possible until no air is
 * made or lost (a mass-consistent wind field, after Sherman 1978). The layer of air is thin
 * over a ridge, so the wind quickens there or goes round.
 */

export type Station = { u: number; v: number; wind: Wind | null };
/** m/s to the east and to the south, in cells over the block, row by row from the north-west. */
export type WindField = {
  nx: number;
  ny: number;
  east: Float32Array;
  south: Float32Array;
};

const SPAN_M = [25_480, 33_240] as const;
const NX = 48;
const NY = 64;
/** The top of the layer that moves, over the highest ridge, and its least depth, m. */
const TOP_M = 3_600;
const THINNEST_M = 250;
/** Within this distance of a resort its own wind is most of what there is, m. */
const NEAR_M = 1_500;
const ROUNDS = 300;
/** Solved when no cell's push moves by more than this part of the largest in a round. */
const SOLVED = 1e-4;
/** Successive over-relaxation, the quickest factor for a grid this long (Young 1954). */
const OVER = 2 / (1 + Math.sin(Math.PI / NY));

export function windField(stations: Station[], heights: Heights): WindField {
  const n = NX * NY;
  const field: WindField = {
    nx: NX,
    ny: NY,
    east: new Float32Array(n),
    south: new Float32Array(n),
  };
  if (!stations.some((s) => s.wind)) return field;
  const [dx, dy] = [SPAN_M[0] / NX, SPAN_M[1] / NY];
  const depth = new Float32Array(n);
  const { east, south } = field;
  for (let y = 0; y < NY; y++)
    for (let x = 0; x < NX; x++) {
      const i = y * NX + x;
      const [u, v] = [(x + 0.5) / NX, (y + 0.5) / NY];
      depth[i] = Math.max(THINNEST_M, TOP_M - heightAt(heights, u, v));
      let sum = 0;
      for (const s of stations) {
        const far = Math.hypot((s.u - u) * SPAN_M[0], (s.v - v) * SPAN_M[1]);
        const weight = 1 / (far * far + NEAR_M * NEAR_M);
        sum += weight;
        // a calm resort pulls its surroundings to rest
        if (!s.wind) continue;
        east[i] += weight * s.wind.east * s.wind.speedMs;
        south[i] -= weight * s.wind.north * s.wind.speedMs;
      }
      east[i] /= sum;
      south[i] /= sum;
    }

  // the flux through the faces between cells, and the push (lambda) that balances it;
  // outside the block the air is free: no push there
  const at = (a: Float32Array, x: number, y: number, i: number) =>
    x < 0 || y < 0 || x >= NX || y >= NY ? a[i] : a[y * NX + x];
  const out = new Float32Array(n);
  for (let y = 0; y < NY; y++)
    for (let x = 0; x < NX; x++) {
      const i = y * NX + x;
      const face = (a: Float32Array, ox: number, oy: number) =>
        ((a[i] + at(a, x + ox, y + oy, i)) *
          (depth[i] + at(depth, x + ox, y + oy, i))) /
        4;
      out[i] =
        (face(east, 1, 0) - face(east, -1, 0)) / dx +
        (face(south, 0, 1) - face(south, 0, -1)) / dy;
    }
  // one row and column of still cells all round, and the weights worked out once: the rounds
  // are most of the work, and a phone has to draw meanwhile
  const wide = NX + 2;
  const pushed = new Float32Array(wide * (NY + 2));
  const [toEast, toWest, toSouth, toNorth, all] = Array.from(
    { length: 5 },
    () => new Float32Array(n),
  );
  for (let y = 0; y < NY; y++)
    for (let x = 0; x < NX; x++) {
      const i = y * NX + x;
      const w = (ox: number, oy: number, d: number) =>
        (depth[i] + at(depth, x + ox, y + oy, i)) / (2 * d * d);
      toEast[i] = w(1, 0, dx);
      toWest[i] = w(-1, 0, dx);
      toSouth[i] = w(0, 1, dy);
      toNorth[i] = w(0, -1, dy);
      all[i] = toEast[i] + toWest[i] + toSouth[i] + toNorth[i];
    }
  for (let round = 0; round < ROUNDS; round++) {
    let [moved, most] = [0, 0];
    for (let y = 0; y < NY; y++)
      for (
        let x = 0, i = y * NX, p = (y + 1) * wide + 1;
        x < NX;
        x++, i++, p++
      ) {
        const goal =
          (out[i] +
            toEast[i] * pushed[p + 1] +
            toWest[i] * pushed[p - 1] +
            toSouth[i] * pushed[p + wide] +
            toNorth[i] * pushed[p - wide]) /
          all[i];
        const step = OVER * (goal - pushed[p]);
        pushed[p] += step;
        moved = Math.max(moved, Math.abs(step));
        most = Math.max(most, Math.abs(pushed[p]));
      }
    if (moved <= SOLVED * most) break;
  }
  for (let y = 0; y < NY; y++)
    for (let x = 0; x < NX; x++) {
      const i = y * NX + x;
      const p = (y + 1) * wide + x + 1;
      east[i] += (pushed[p + 1] - pushed[p - 1]) / (2 * dx);
      south[i] += (pushed[p + wide] - pushed[p - wide]) / (2 * dy);
    }
  return field;
}

/** The wind at a place in the block, between the four cells around it. */
export function windAt(
  { nx, ny, east, south }: WindField,
  u: number,
  v: number,
): [east: number, south: number] {
  const x = Math.min(nx - 1, Math.max(0, u * nx - 0.5));
  const y = Math.min(ny - 1, Math.max(0, v * ny - 0.5));
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [x1, y1] = [Math.min(nx - 1, x0 + 1), Math.min(ny - 1, y0 + 1)];
  const [fx, fy] = [x - x0, y - y0];
  const read = (a: Float32Array) =>
    (a[y0 * nx + x0] * (1 - fx) + a[y0 * nx + x1] * fx) * (1 - fy) +
    (a[y1 * nx + x0] * (1 - fx) + a[y1 * nx + x1] * fx) * fy;
  return [read(east), read(south)];
}

/** One path of the air: where it is after each equal piece of time. */
export type Streamline = { points: [u: number, v: number][]; speedMs: number };

/** A second on the table is this long in the valley: a breeze crosses it in half a minute. */
export const HASTE = 300;
export const STEP_S = 0.5;
/** Slower than this nothing is drawn: it is calm. */
const CALM_MS = 0.4;

/** Follows the air from a place on (the midpoint method), until it leaves the block or rests. */
export function streamline(
  field: WindField,
  from: [number, number],
  steps: number,
): Streamline {
  const points: [number, number][] = [from];
  let [u, v] = from;
  let sum = 0;
  const move = STEP_S * HASTE;
  for (let i = 0; i < steps; i++) {
    const [a, b] = windAt(field, u, v);
    const [e, s] = windAt(
      field,
      u + (a * move) / 2 / SPAN_M[0],
      v + (b * move) / 2 / SPAN_M[1],
    );
    const speed = Math.hypot(e, s);
    if (speed < CALM_MS) break;
    u += (e * move) / SPAN_M[0];
    v += (s * move) / SPAN_M[1];
    if (u < 0 || v < 0 || u > 1 || v > 1) break;
    points.push([u, v]);
    sum += speed;
  }
  return { points, speedMs: points.length > 1 ? sum / (points.length - 1) : 0 };
}

/** Paths from all over the block, evenly spread but not in rows. */
export function streamlines(
  field: WindField,
  count: number,
  steps: number,
  random: () => number,
): Streamline[] {
  const columns = Math.round(Math.sqrt((count * SPAN_M[0]) / SPAN_M[1]));
  const rows = Math.round(count / columns);
  const lines: Streamline[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const line = streamline(
        field,
        [(x + random()) / columns, (y + random()) / rows],
        steps,
      );
      if (line.points.length > 3) lines.push(line);
    }
  return lines;
}

/** How much air a cell makes or loses, m/s over its depth: for the tests, near 0 when solved. */
export function imbalance(
  { nx, ny, east, south }: WindField,
  heights: Heights,
): number {
  const [dx, dy] = [SPAN_M[0] / nx, SPAN_M[1] / ny];
  const depth = (x: number, y: number) =>
    Math.max(
      THINNEST_M,
      TOP_M - heightAt(heights, (x + 0.5) / nx, (y + 0.5) / ny),
    );
  let [sum, cells] = [0, 0];
  for (let y = 2; y < ny - 2; y++)
    for (let x = 2; x < nx - 2; x++) {
      const flux = (a: Float32Array, ax: number, ay: number) =>
        a[ay * nx + ax] * depth(ax, ay);
      const made =
        (flux(east, x + 1, y) - flux(east, x - 1, y)) / (2 * dx) +
        (flux(south, x, y + 1) - flux(south, x, y - 1)) / (2 * dy);
      sum += Math.abs(made);
      cells++;
    }
  return sum / cells;
}
