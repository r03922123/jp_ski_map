import type { components } from "@/lib/api-types";
import { BLOCK } from "@/lib/table";

export type BusRuns = components["schemas"]["BusRuns"];
type BusRun = components["schemas"]["BusRun"];

const JST_MS = 9 * 3_600_000; // Japan keeps no summer time

/** The day and the second of it in Hakuba. */
export function hakubaClock(ms: number): { day: string; s: number } {
  const there = ms + JST_MS;
  return {
    day: new Date(there).toISOString().slice(0, 10),
    s: (there / 1000) % 86_400,
  };
}

/**
 * The buses on the road at this second, each at its place along its line, 0 to 1. A straight
 * walk between two stop times: where the timetable puts a bus, not where it is.
 */
export function busesAt(
  runs: BusRun[],
  s: number,
): { run: BusRun; along: number }[] {
  return runs.flatMap((run) => {
    const next = run.stops.findIndex((stop) => stop.atS > s);
    if (next < 1) return []; // not left yet, or arrived
    const [a, b] = [run.stops[next - 1], run.stops[next]];
    const part = (s - a.atS) / (b.atS - a.atS);
    return [{ run, along: a.along + part * (b.along - a.along) }];
  });
}

/** The next bus to set out after this second. */
export const nextRun = (runs: BusRun[], s: number): BusRun | undefined =>
  runs.find((r) => r.stops[0].atS > s); // the API sorts them by it

export const clockOf = (atS: number): string =>
  `${Math.floor(atS / 3600)}`.padStart(2, "0") +
  `:${`${Math.floor(atS / 60) % 60}`.padStart(2, "0")}`;

/** A line's points with the distance to each, so that a place on it can be found. */
export function measured(coords: number[][]): (along: number) => number[] {
  const flat = Math.cos((36.7 * Math.PI) / 180); // a degree east is shorter than one north
  const done = [0];
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]];
    done.push(done[i - 1] + Math.hypot((b[0] - a[0]) * flat, b[1] - a[1]));
  }
  const length = done[done.length - 1];
  return (along) => {
    const d = along * length;
    const i = Math.max(
      1,
      done.findIndex((x) => x >= d),
    );
    const f = (d - done[i - 1]) / (done[i] - done[i - 1] || 1);
    const [a, b] = [coords[i - 1], coords[i]];
    return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
  };
}

type Road = { color?: string; at: (along: number) => number[] };
type BusMap = {
  features: {
    geometry: { type: string; coordinates?: unknown };
    properties: { shapeId?: string; color?: string };
  }[];
};

/** The bus map's lines by shape, so that a run finds its road. */
export const roadsOf = (map: BusMap): Map<string, Road> =>
  new Map(
    map.features.flatMap(({ geometry, properties: { shapeId, color } }) =>
      geometry.type === "LineString" && shapeId
        ? [
            [
              shapeId,
              { color, at: measured(geometry.coordinates as number[][]) },
            ] as const,
          ]
        : [],
    ),
  );

/** The lines run on beyond the table's edge; the lights stop at it. */
export const onBlock = ([lng, lat]: number[]) =>
  lng > BLOCK.west &&
  lng < BLOCK.east &&
  lat > BLOCK.south &&
  lat < BLOCK.north;

/** The buses with a place on the table at this second: the lights, and the number of them. */
export const busesOnTable = (
  runs: BusRun[],
  roads: Map<string, Road>,
  s: number,
) =>
  busesAt(runs, s).flatMap(({ run, along }) => {
    const road = roads.get(run.shapeId);
    const place = road?.at(along);
    return place && onBlock(place)
      ? [{ line: run.routeId.toUpperCase(), color: road?.color, place }]
      : [];
  });
