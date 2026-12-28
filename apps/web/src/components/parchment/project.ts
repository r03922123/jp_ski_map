import type { Coord, Resort } from "@/lib/api";

/** The sheet's own units. Every layer is drawn on it, whatever its size on screen. */
export const SHEET = { width: 600, height: 1000 } as const;

export type Point = { x: number; y: number };

/** Where the resorts go. South of them there is room for the lines that leave for Omachi. */
const RESORTS_IN = { left: 150, right: 450, top: 125, bottom: 790 } as const;

const scale = (low: number, high: number, from: number, to: number) =>
  high === low
    ? () => (from + to) / 2
    : (v: number) => from + ((v - low) / (high - low)) * (to - from);

/** A resort's point: the one its label has on the home page's map. */
export const pointOf = (resort: Resort): Coord | null =>
  resort.accessPoints[0]?.coord ?? null;

/**
 * North up, the resorts filling the sheet. East to west is drawn wider than it is, or the
 * valley (24 km by 8 km) would be a thin strip: hence "not to scale".
 */
export function projector(coords: Coord[]): (c: Coord) => Point {
  const lats = coords.map((c) => c.lat);
  const lngs = coords.map((c) => c.lng);
  const x = scale(
    Math.min(...lngs),
    Math.max(...lngs),
    RESORTS_IN.left,
    RESORTS_IN.right,
  );
  const y = scale(
    Math.max(...lats),
    Math.min(...lats),
    RESORTS_IN.top,
    RESORTS_IN.bottom,
  );
  return (c) => ({ x: x(c.lng), y: y(c.lat) });
}

/** A road path without the points too close together to see. */
export function thin(points: Point[], gap = 2.5): Point[] {
  const out: Point[] = [];
  points.forEach((p, i) => {
    const last = out.at(-1);
    if (
      !last ||
      i === points.length - 1 ||
      Math.hypot(p.x - last.x, p.y - last.y) >= gap
    )
      out.push(p);
  });
  return out;
}

export const pathOf = (points: Point[]) =>
  points
    .map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join("");
