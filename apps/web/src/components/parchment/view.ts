import { type Box, type Point, SHEET } from "./project";

/** What the frame shows: the sheet's point at its centre, and pixels a unit. */
export type View = { x: number; y: number; k: number };
export type Frame = { width: number; height: number };

export const LEVELS = ["valley", "area", "resort"] as const;
export type Level = (typeof LEVELS)[number];

/** Pixels a unit from which more is drawn and named: 42 and 78 px a kilometre. */
const FROM = { area: 0.42, resort: 0.78 } as const;
/** Where a level's own button goes. */
export const GO = { area: 0.55, resort: 1.1 } as const;
export const MAX_K = 5;

export const levelOf = (k: number): Level =>
  k >= FROM.resort ? "resort" : k >= FROM.area ? "area" : "valley";

/** The sheet always covers the frame: there is no table to see beside it. */
export const minK = (frame: Frame) =>
  Math.max(frame.width / SHEET.width, frame.height / SHEET.height);

export function clampView(view: View, frame: Frame): View {
  const k = Math.min(MAX_K, Math.max(minK(frame), view.k));
  const inside = (v: number, size: number, sheet: number) =>
    Math.min(sheet - size / k / 2, Math.max(size / k / 2, v));
  return {
    x: inside(view.x, frame.width, SHEET.width),
    y: inside(view.y, frame.height, SHEET.height),
    k,
  };
}

/** Room to leave at the frame's edges, px. */
export type Room = Box;

/** A box of the sheet in the middle of what the room leaves of the frame. */
export function fit(
  box: Box,
  frame: Frame,
  room: Room,
  limits: { min?: number; max?: number } = {},
): View {
  const width = Math.max(40, frame.width - room.left - room.right);
  const height = Math.max(40, frame.height - room.top - room.bottom);
  const k = Math.min(
    limits.max ?? MAX_K,
    Math.max(
      limits.min ?? 0,
      Math.min(
        width / Math.max(1, box.right - box.left),
        height / Math.max(1, box.bottom - box.top),
      ),
    ),
  );
  return clampView(
    {
      x: (box.left + box.right) / 2 + (room.right - room.left) / 2 / k,
      y: (box.top + box.bottom) / 2 + (room.bottom - room.top) / 2 / k,
      k,
    },
    frame,
  );
}

export const toScreen = (p: Point, view: View, frame: Frame): Point => ({
  x: (p.x - view.x) * view.k + frame.width / 2,
  y: (p.y - view.y) * view.k + frame.height / 2,
});

/** A chosen pin is 9 px round, and a little more keeps the sum clear of rounding. */
const PIN_PX = 10;

/** As `fit`, with more room at the right or the bottom, whichever stays closer, where the pin would
 * lie in the frame's lower right corner: the zoom buttons are there. */
export function fitClear(
  box: Box,
  pin: Point,
  frame: Frame,
  room: Room,
  corner: Frame,
  limits?: { min?: number; max?: number },
): View {
  const clear = (v: View) => {
    const p = toScreen(pin, v, frame);
    return (
      p.x <= frame.width - corner.width || p.y <= frame.height - corner.height
    );
  };
  const plain = fit(box, frame, room, limits);
  if (clear(plain)) return plain;
  const others = [
    { ...room, right: corner.width + PIN_PX },
    { ...room, bottom: corner.height + PIN_PX },
  ]
    .map((r) => fit(box, frame, r, limits))
    .filter(clear)
    .sort((a, b) => b.k - a.k);
  return others[0] ?? plain;
}

/** `factor` times closer, with the sheet's point under `at` staying there. */
export function zoomAt(
  view: View,
  frame: Frame,
  at: Point,
  factor: number,
): View {
  const k = Math.min(MAX_K, Math.max(minK(frame), view.k * factor));
  const dx = at.x - frame.width / 2;
  const dy = at.y - frame.height / 2;
  return clampView(
    {
      x: view.x + dx / view.k - dx / k,
      y: view.y + dy / view.k - dy / k,
      k,
    },
    frame,
  );
}

/** Part of the way from one view to another; the zoom by equal ratios. */
export const between = (a: View, b: View, t: number): View => {
  const k = a.k * (b.k / a.k) ** t;
  // the centre moves with the zoom, so the target grows from where it stands
  const s =
    Math.abs(b.k - a.k) < 1e-6 ? t : (1 / k - 1 / a.k) / (1 / b.k - 1 / a.k);
  return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, k };
};
