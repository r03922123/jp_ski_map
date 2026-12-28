import type { Point } from "./project";
import type { Frame } from "./view";

/** Which side of its point a name stands on, best first. */
export type Side = "right" | "left" | "above" | "below" | "middle";

export type Name = {
  key: string;
  text: string;
  /** where the point is in the frame, px */
  at: Point;
  size: number; // px
  gap: number; // from the point, px
  sides: readonly Side[];
  /** the box round a resort's name */
  pad?: number;
  /** px to add for what stands beside the text */
  extra?: number;
  /** a name that may also stand a little higher or lower on its side */
  slides?: boolean;
  /** other points of the same thing, for when there is no room at the first */
  or?: Point[];
  /** what it had better not hide, if there is a choice */
  spare?: Rect[];
  /** a name that is drawn even where there is no room for it */
  always?: boolean;
};
export type Rect = [left: number, top: number, right: number, bottom: number];
export type Placed = { side: Side; dx: number; dy: number };

const WIDE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** A little more than the text takes, so a guess never makes two names touch. */
export const widthOf = (text: string, size: number) =>
  [...text].reduce((w, c) => w + (WIDE.test(c) ? 1.02 : 0.53), 0) * size;

export function offsetOf(side: Side, gap: number, height: number): Point {
  if (side === "right") return { x: gap, y: 0 };
  if (side === "left") return { x: -gap, y: 0 };
  if (side === "above") return { x: 0, y: -gap - height / 2 };
  if (side === "below") return { x: 0, y: gap + height / 2 };
  return { x: 0, y: 0 };
}

const covers = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Names on the map, the first of the list first: each goes on the first side where it lies on
 * nothing and stays in the frame, and is left out if there is none.
 */
export function placeNames(
  names: Name[],
  frame: Frame,
  taken: Rect[] = [],
): Map<string, Placed> {
  const boxes = [...taken];
  const out = new Map<string, Placed>();
  for (const n of names) {
    const points = [n.at, ...(n.or ?? [])].filter(
      (p) => p.x >= 0 && p.y >= 0 && p.x <= frame.width && p.y <= frame.height,
    );
    const pad = n.pad ?? 1;
    const w = widthOf(n.text, n.size) + (n.extra ?? 0) + 2 * pad;
    const h = n.size * 1.25 + 2 * Math.min(pad, 2);
    let best: {
      cost: number;
      hides: number;
      placed: Placed;
      rect: Rect;
    } | null = null;
    const shifts = n.slides ? [0, -0.6, 0.6, -1.1, 1.1, -1.7, 1.7] : [0];
    const tries = points.flatMap((p) =>
      shifts.flatMap((shift) => n.sides.map((side) => ({ p, shift, side }))),
    );
    for (const { p, shift, side } of tries) {
      const o = offsetOf(side, n.gap, h);
      const [x, y] = [p.x + o.x, p.y + o.y + shift * h];
      const left = side === "right" ? x : side === "left" ? x - w : x - w / 2;
      const rect: Rect = [left, y - h / 2, left + w, y + h / 2];
      const inside =
        rect[0] >= 6 &&
        rect[1] >= 6 &&
        rect[2] <= frame.width - 6 &&
        rect[3] <= frame.height - 6;
      const cost =
        boxes.reduce((sum, b) => sum + covers(rect, b), 0) + (inside ? 0 : 1e5);
      const hides = (n.spare ?? []).reduce(
        (sum, b) => sum + covers(rect, b),
        0,
      );
      if (
        best === null ||
        cost < best.cost ||
        (cost === best.cost && hides < best.hides)
      )
        best = {
          cost,
          hides,
          rect,
          // from the name's own point, whichever point it stands at
          placed: { side, dx: x - n.at.x, dy: y - n.at.y },
        };
      if (cost === 0 && hides === 0) break;
    }
    if (!best || (best.cost > 0 && !n.always)) continue;
    boxes.push(best.rect);
    out.set(n.key, best.placed);
  }
  return out;
}
