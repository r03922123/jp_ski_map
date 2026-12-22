import type { ElevationProfile, ProfilePoint } from "@/lib/api";

/**
 * The geometry of the slope drawing (SPEC-snow-presentation): summit on the left, base on the
 * right, and labels that never cover each other, the ground or another label's line.
 */
export const WIDTH = 390;
const LEFT = 16;
const RIGHT = WIDTH - 16;

export type XY = { x: number; y: number };

export type Frame = { top: number; bottom: number };

type Scale = { x: (distanceM: number) => number; y: (m: number) => number };

function scaleOf(profile: ElevationProfile, frame: Frame): Scale {
  const heights = [
    ...profile.points.map((p) => p.elevationM),
    ...(profile.ridges ?? []).flat(),
  ];
  const low = Math.min(...profile.points.map((p) => p.elevationM));
  const high = Math.max(...heights);
  const length = profile.points[profile.points.length - 1].distanceM || 1;
  const span = Math.max(high - low, 1);
  return {
    x: (d) => RIGHT - (d / length) * (RIGHT - LEFT),
    y: (m) => frame.bottom - ((m - low) / span) * (frame.bottom - frame.top),
  };
}

/** The line from the left edge to the right edge, summit first. */
export function slopeLine(profile: ElevationProfile, frame: Frame): XY[] {
  const at = scaleOf(profile, frame);
  const pts = profile.points
    .map((p) => ({ x: at.x(p.distanceM), y: at.y(p.elevationM) }))
    .reverse();
  return [
    { x: 0, y: pts[0].y },
    ...pts,
    { x: WIDTH, y: pts[pts.length - 1].y },
  ];
}

export function ridgeLines(profile: ElevationProfile, frame: Frame): XY[][] {
  const at = scaleOf(profile, frame);
  return (profile.ridges ?? []).map((ridge) => {
    const pts = ridge
      .map((m, i) => ({
        x: at.x(profile.points[i].distanceM),
        // ground lower than the base would hang below the slope
        y: Math.min(at.y(m), frame.bottom),
      }))
      .reverse();
    return [
      { x: 0, y: pts[0].y },
      ...pts,
      { x: WIDTH, y: pts[pts.length - 1].y },
    ];
  });
}

/** Where on the slope a height is reached, climbing from the base; the summit if never. */
export function distanceAt(points: ProfilePoint[], elevationM: number): number {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (b.elevationM >= elevationM && b.elevationM !== a.elevationM) {
      const f = (elevationM - a.elevationM) / (b.elevationM - a.elevationM);
      return a.distanceM + Math.max(0, f) * (b.distanceM - a.distanceM);
    }
  }
  return points[points.length - 1].distanceM;
}

/** The place on the drawing of a height on the slope. */
export function pinAt(
  profile: ElevationProfile,
  elevationM: number,
  frame: Frame,
): XY {
  const x = scaleOf(profile, frame).x(distanceAt(profile.points, elevationM));
  return { x, y: heightOver(slopeLine(profile, frame), x) };
}

function heightOver(line: XY[], x: number): number {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (x <= b.x)
      return b.x === a.x ? b.y : a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
  }
  return line[line.length - 1].y;
}

export type Label = { at: XY; width: number };
export type Placed = {
  /** which side of its line the text stands */
  anchor: "start" | "end";
  left: number;
  top: number;
};

export const LABEL_HEIGHT = 34;
const GAP = 8;

/**
 * Where each label goes, in the order given.
 *
 * A label stands to the right of its line where there is room before the next left-standing
 * label's line (or the edge), else to the left. Right-standing ones are placed first, from
 * the right-hand pin leftward; then left-standing ones, from the left; each below those it
 * would cover. So a line only comes down to its own label and never cuts through another.
 */
export function placeLabels(labels: Label[], line: XY[]): Placed[] {
  const rightward = labels
    .map((_, i) => i)
    .sort((i, j) => labels[j].at.x - labels[i].at.x || j - i);
  const done: Placed[] = labels.map(() => ({
    anchor: "start",
    left: 0,
    top: 0,
  }));
  let limit = RIGHT - 12;
  for (const i of rightward) {
    const { at, width } = labels[i];
    const fits = at.x + GAP + width <= limit;
    if (fits) done[i].left = at.x + GAP;
    else {
      done[i].anchor = "end";
      done[i].left = Math.max(0, at.x - GAP - width);
      limit = at.x - GAP / 2;
    }
  }
  const order = [
    ...rightward.filter((i) => done[i].anchor === "start"),
    ...rightward.filter((i) => done[i].anchor === "end").reverse(),
  ];
  const settled: number[] = [];
  for (const i of order) {
    const { at, width } = labels[i];
    const [from, to] = [done[i].left, done[i].left + width];
    const ground = Math.max(
      ...[from, to, at.x].map((x) => heightOver(line, x)),
      ...line.filter((p) => p.x >= from && p.x <= to).map((p) => p.y),
    );
    let top = ground + GAP;
    for (const j of settled) {
      // another's text, or the line down to it
      const oFrom = Math.min(done[j].left, labels[j].at.x) - GAP / 2;
      const oTo =
        Math.max(done[j].left + labels[j].width, labels[j].at.x) + GAP / 2;
      if (from < oTo && to > oFrom)
        top = Math.max(top, done[j].top + LABEL_HEIGHT + 4);
    }
    done[i].top = top;
    settled.push(i);
  }
  return done;
}

/** Whether every label stands clear of the edges, the others and their lines. */
export function allClear(labels: Label[], placed: Placed[]): boolean {
  return placed.every((p, i) => {
    const [from, to] = [p.left, p.left + labels[i].width];
    if (from < 0 || to > WIDTH) return false;
    // a label pushed off its line's side by the left edge
    if (p.anchor === "end" && to > labels[i].at.x) return false;
    return placed.every((q, j) => {
      if (i === j) return true;
      const above = p.top + LABEL_HEIGHT <= q.top;
      const below = q.top + LABEL_HEIGHT <= p.top;
      const beside = to <= q.left || q.left + labels[j].width <= from;
      const cut = labels[j].at.x > from && labels[j].at.x < to && above;
      return (above || below || beside) && !cut;
    });
  });
}
