import {
  type SkiLine,
  type SkiLineFeature,
  skiLineOf,
} from "@/components/map/SkiLinesLayer";

type Point = { x: number; y: number };
type Pair = [lng: number, lat: number];

/** Lines this much further off than the nearest can't be told from it, px. */
export const TIE_PX = { finger: 6, mouse: 3 };
/** As many as a phone's card holds without covering the map. */
const MAX_CHOICES = 5;
/** A leg lies on the ground, so between its ends it is no straight line on the screen. */
const PARTS = 4;

/**
 * The runs and lifts a tap may mean, nearest first (SPEC-ski-runs v1.6). Their tap targets
 * are 16 px wide and overlap, and the one drawn on top is often not the one under the finger.
 */
export function linesUnder(
  features: {
    properties: Record<string, unknown> | null;
    geometry: { type: string };
  }[],
  at: Point,
  project: (at: Pair) => Point,
  tiePx: number,
): SkiLine[] {
  const found = new Map<string, { line: SkiLine; px: number }>();
  for (const { properties, geometry } of features) {
    const line = skiLineOf(properties);
    if (!line) continue;
    // a line comes once for every tile it crosses
    const px = Math.min(
      found.get(line.id)?.px ?? Infinity,
      ...pathsOf(geometry).map((path) => distance(path, at, project)),
    );
    found.set(line.id, { line, px });
  }
  const byDistance = [...found.values()].sort((a, b) => a.px - b.px);
  return byDistance
    .filter(({ px }) => px - byDistance[0].px <= tiePx)
    .slice(0, MAX_CHOICES)
    .map(({ line }) => line);
}

/** The strokes of a geometry; a tile's edge can cut one line into several. */
function pathsOf(geometry: { type: string }): Pair[][] {
  const g = geometry as
    | SkiLineFeature["geometry"]
    | { type: "MultiLineString"; coordinates: Pair[][] }
    | { type: "MultiPolygon"; coordinates: Pair[][][] };
  switch (g.type) {
    case "LineString":
      return [g.coordinates];
    case "MultiLineString":
    case "Polygon":
      return g.coordinates;
    case "MultiPolygon":
      return g.coordinates.flat();
    default:
      return [];
  }
}

function distance(path: Pair[], at: Point, project: (at: Pair) => Point) {
  let nearest = Infinity;
  let from: Point | null = null;
  const reach = (lngLat: Pair) => {
    const to = project(lngLat);
    if (from) nearest = Math.min(nearest, toSegment(at, from, to));
    from = to;
  };
  for (const [i, b] of path.entries()) {
    const a = path[i - 1] ?? b;
    for (let k = 1; k <= PARTS; k++)
      reach([
        a[0] + ((b[0] - a[0]) * k) / PARTS,
        a[1] + ((b[1] - a[1]) * k) / PARTS,
      ]);
  }
  return nearest;
}

function toSegment(p: Point, a: Point, b: Point) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along =
    ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
