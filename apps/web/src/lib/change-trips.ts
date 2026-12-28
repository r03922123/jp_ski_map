import type { BusOption, ChangeTrip, JourneyResult } from "@/lib/api";

const MAX_SHOWN = 3;

/** At the door, by the walk time the rest of the app shows. */
export const arrivalOfTrip = (trip: ChangeTrip) => {
  const off = Date.parse(trip.rides[trip.rides.length - 1].arrives.at);
  return new Date(off + (trip.walkToPlace.durationS ?? 0) * 1000).toISOString();
};

/**
 * The trips with a change worth showing beside the direct buses: all of them when there is
 * no direct bus, else only those that arrive before the soonest one.
 */
export function changeTrips(
  result: JourneyResult,
  direct: Pick<BusOption, "arrivesAt" | "doorArrivesAt">[],
): ChangeTrip[] {
  const soonest = Math.min(
    ...direct.flatMap((o) => {
      const at = o.doorArrivesAt ?? o.arrivesAt;
      return at ? [Date.parse(at)] : [];
    }),
  );
  return result.journeys
    .filter((j) => j.changes > 0 && Date.parse(arrivalOfTrip(j)) < soonest)
    .slice(0, MAX_SHOWN);
}
