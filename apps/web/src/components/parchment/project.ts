import type { Coord, Resort } from "@/lib/api";

/**
 * The sheet's own units: north up and true to scale, one unit is ten metres. The ink files are
 * drawn on the same sheet (pipeline/src/hakuba_pipeline/parchment.py; the tests compare).
 */
export const SHEET = { width: 2393, height: 2996 } as const;
export const ORIGIN = {
  west: 137.712,
  north: 36.806,
  perLng: 8928,
  perLat: 11097,
} as const;

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };

/** A resort's point: the one its label has on the home page's map. */
export const pointOf = (resort: Resort): Coord | null =>
  resort.accessPoints[0]?.coord ?? null;

export const toSheet = ({ lat, lng }: Coord): Point => ({
  x: (lng - ORIGIN.west) * ORIGIN.perLng,
  y: (ORIGIN.north - lat) * ORIGIN.perLat,
});

/** A road path without the points too close together to see. */
export function thin(points: Point[], gap = 1.5): Point[] {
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

export function boxOf(points: Point[]): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}
