import type { ChangeTrip } from "@/lib/api";
import { distances, stopsAlong } from "./footsteps";
import type { LineStops, LiveTrip } from "./live";
import type { Point } from "./project";

export type Ride = ChangeTrip["rides"][number];
export type Shape = { shapeId: string; routeId: string; points: Point[] };
/** One ride's part of its line's road, and the stops on it in order, its two ends included. */
export type Leg = { points: Point[]; stops: Point[] };
/** Getting off one bus and onto the next. */
export type Change = { ride: Ride; walkS: number; waitMin: number };

/**
 * The road of a line in one direction. A shape's id also carries the season's variant
 * (line-v-v2-peak-south), and all variants of a direction have the same road. The dash matters:
 * `south` is not `south-via-jr`.
 */
export const shapeOf = (shapes: Shape[], routeId: string, direction: string) =>
  shapes.find(
    (s) => s.routeId === routeId && s.shapeId.endsWith(`-${direction}`),
  ) ?? null;

/**
 * A ride's part of the road, or null if it can't be told: it is then only in words. Never a
 * straight line. The stops between count too: a road passes some places twice, and only the
 * line's own order says which pass is meant.
 */
export function legOf(
  ride: Ride,
  line: LineStops | null,
  shapes: Shape[],
  stopAt: (stopId: string) => Point | undefined,
): Leg | null {
  const shape = shapeOf(shapes, ride.routeId, ride.directionId);
  const order = line?.directions.find((d) => d.id === ride.directionId)?.stops;
  if (!shape || !order) return null;
  const known = order.flatMap(({ stopId }) => {
    const at = stopAt(stopId);
    return at ? [{ stopId, at }] : [];
  });
  // a loop stops twice at one place: the shortest way from the one stop to the other
  const ends = known
    .flatMap((a, i) =>
      a.stopId === ride.board.id
        ? known.flatMap((b, j) =>
            j > i && b.stopId === ride.alight.id ? [[i, j]] : [],
          )
        : [],
    )
    .sort((a, b) => a[1] - a[0] - (b[1] - b[0]))[0];
  if (!ends) return null;
  const along = distances(shape.points);
  const places = stopsAlong(
    shape.points,
    known.map((s) => s.at),
  );
  const [from, to] = ends.map((i) => places[i]);
  const points = shape.points.filter(
    (_, i) => along[i] >= from && along[i] <= to,
  );
  if (points.length < 2) return null;
  return {
    points,
    stops: known.slice(ends[0], ends[1] + 1).map((s) => s.at),
  };
}

/** The changes of a trip. A walk between two stops is a range: its slow end, so the shorter wait. */
export const changesOf = (rides: Ride[]): Change[] =>
  rides.slice(1).map((ride, i) => {
    const gapS =
      (Date.parse(ride.departs.at) - Date.parse(rides[i].arrives.at)) / 1000;
    const walkS =
      ride.board.id === rides[i].alight.id ? 0 : Math.max(0, ride.walk.slowS);
    return {
      ride,
      walkS,
      waitMin: Math.max(0, Math.floor((gapS - walkS) / 60)),
    };
  });

/** Why there is no trip to show, by the API's own account. */
export type NoTrip = "awaiting" | "noService" | "noneLeft" | "noTrip";
export function whyNone({ status, code }: LiveTrip["result"]): NoTrip {
  if (status === "awaiting_review") return "awaiting";
  if (status !== "ok") return "noService";
  return code === "SERVICE_ENDED" ? "noneLeft" : "noTrip";
}
