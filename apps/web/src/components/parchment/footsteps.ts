import type { Point } from "./project";

const STEP_S = 0.3;
const PAUSE_S = 1.4; // at a stop
const CHANGE_S = 3.5; // where one bus is left for another
/** Prints on the ground at once: three pairs. */
export const PRINTS = 6;

/** The distance along the path to each of its points. */
export function distances(points: Point[]): number[] {
  let total = 0;
  return points.map((p, i) => {
    const last = points[i - 1];
    if (last) total += Math.hypot(p.x - last.x, p.y - last.y);
    return total;
  });
}

/** How far along the path each stop is, in the stops' order: the walk never turns back. */
export function stopsAlong(points: Point[], stops: Point[]): number[] {
  const along = distances(points);
  let from = 0;
  return stops.map((stop) => {
    let best = from;
    let least = Number.POSITIVE_INFINITY;
    for (let i = from; i < points.length; i++) {
      // a loop passes a place twice: of two equally near points, the next one
      const off =
        Math.hypot(points[i].x - stop.x, points[i].y - stop.y) +
        0.02 * (along[i] - along[from]);
      if (off < least) {
        least = off;
        best = i;
      }
    }
    from = best;
    return along[best];
  });
}

export type Print = { keyPoints: string; opacity: string };
export type Walk = { seconds: number; keyTimes: string; prints: Print[] };

/**
 * A walk as SMIL key times. A print stays where it was set down and fades until its foot is
 * needed again, `PRINTS` steps later; at a stop the next step waits, and longer at a change.
 */
export function walk(
  length: number,
  stops: number[],
  stride: number,
  changes: number[] = [],
): Walk | null {
  if (!(length > 0)) return null;
  const inside = [
    ...new Set([...stops, ...changes].filter((d) => d >= 0 && d <= length)),
  ];
  // whole strides, but for the last before a stop: that one ends at the stop
  const halts = [...new Set([0, ...inside, length])].sort((a, b) => a - b);
  const steps: { at: number; halt: boolean }[] = [];
  halts.forEach((halt, i) => {
    const next = halts[i + 1];
    steps.push({ at: halt, halt: inside.includes(halt) || next === undefined });
    if (next === undefined) return;
    const n = Math.max(1, Math.round((next - halt) / stride));
    for (let k = 1; k < n; k++)
      steps.push({ at: halt + ((next - halt) * k) / n, halt: false });
  });
  const times: number[] = [];
  let seconds = 0;
  for (const s of steps) {
    times.push(seconds);
    const pause = changes.includes(s.at) ? CHANGE_S : PAUSE_S;
    seconds += STEP_S + (s.halt ? pause : 0);
  }
  const prints = Array.from({ length: PRINTS }, (_, foot) => {
    const ages = steps.map((_, k) => (k - foot + PRINTS) % PRINTS);
    return {
      keyPoints: ages
        .map((age, k) => ((steps[k - age]?.at ?? 0) / length).toFixed(4))
        .join(";"),
      opacity: ages
        .map((age, k) => (k < age ? "0" : (1 - age / (PRINTS + 1)).toFixed(2)))
        .join(";"),
    };
  });
  return {
    seconds: Number(seconds.toFixed(2)),
    keyTimes: times.map((s) => (s / seconds).toFixed(5)).join(";"),
    prints,
  };
}
