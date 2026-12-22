import { useQuery } from "@tanstack/react-query";
import { type BusResult, type Coord, fetchBusOptions } from "@/lib/api";
import { nowInHakuba } from "@/lib/depart-at";
import { useNow } from "@/lib/use-now";

/**
 * The next shuttles to every resort from a place, leaving now. The home board and the
 * ranking's bus cells share the one request.
 */
export function useNearbyBuses(origin: Coord | null, placeName: string | null) {
  const nowMs = useNow(30_000).getTime(); // the epoch until the clock is read after mount
  // asked again every five minutes, so a screen left open keeps finding later buses
  const departAt =
    nowMs > 0
      ? nowInHakuba(new Date(Math.floor(nowMs / 300_000) * 300_000))
      : "";
  const buses = useQuery({
    queryKey: ["right-now-bus", origin?.lat, origin?.lng, departAt],
    queryFn: () => fetchBusOptions(origin as Coord, departAt, placeName, false),
    enabled: departAt !== "" && origin !== null,
    // the last answer stays up while the next loads, but never another start's
    placeholderData: (last, query) =>
      query?.queryKey[1] === origin?.lat && query?.queryKey[2] === origin?.lng
        ? last
        : undefined,
    staleTime: 60_000,
    retry: false,
  });
  return { buses, departAt, nowMs };
}

/** Each resort's ride, in seconds, on the first shuttle still to come. */
export function nextRides(
  result: BusResult | undefined,
  nowMs: number,
): Map<string, number> {
  const rides = new Map<string, number>();
  if (result?.status !== "ok") return rides;
  for (const { resortId, options } of result.resorts) {
    const next = options
      .filter((o) => o.rideS !== null && Date.parse(o.departsAt) >= nowMs)
      .sort((a, b) => Date.parse(a.departsAt) - Date.parse(b.departsAt))[0];
    if (next?.rideS != null) rides.set(resortId, next.rideS);
  }
  return rides;
}
