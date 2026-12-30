import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { PanelMode } from "@/components/ModePanel";
import { lineColors } from "@/components/map/BusLinesLayer";
import {
  type BusOption,
  busMapQuery,
  type Coord,
  fetchBusOptions,
  fetchBusSeason,
  fetchBusToPlace,
  fetchJourneys,
  fetchNightBus,
  fetchPath,
  isOffline,
  type Route,
} from "@/lib/api";
import { nowInHakuba } from "@/lib/depart-at";
import { formatDuration } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { busLineColor } from "@/lib/mode-colors";
import { alightIndexOf } from "@/lib/nav/bus-journey";
import { stopMatchName } from "@/lib/nav/bus-place";
import type { PlaceInput } from "@/lib/saved-places";

type Loadable<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "success"; data: T };

function loadable<T>(q: {
  isEnabled: boolean;
  isPending: boolean;
  isError: boolean;
  data: T | undefined;
  refetch: () => unknown;
}): Loadable<T> {
  if (!q.isEnabled) return { status: "idle" };
  if (q.isPending) return { status: "loading" };
  if (q.isError || q.data === undefined)
    return { status: "error", retry: () => void q.refetch() };
  return { status: "success", data: q.data };
}

/**
 * A phone says it is online before its requests get through, and one sent just before can still
 * fail just after. The reconnect asks only once, so a request that got no answer is asked again,
 * 1, 2 and 4 s later. Offline it fails at once: the panel says so, and the reconnect asks.
 */
const ASK_AGAIN = {
  retry: (failures: number, err: Error) =>
    failures < 3 && navigator.onLine && isOffline(err),
  // without this, going offline between two tries pauses the query on "Finding buses"
  networkMode: "always",
  refetchOnReconnect: true, // "always" above turns it off
} as const;

/**
 * Bus mode's answers: the shuttles to the resorts (or, with a destination that isn't a
 * resort, the way to it), the night buses, the leave-after time, and the chosen bus's ride
 * drawn along the roads.
 */
export function useBusTrip({
  mode,
  origin,
  originName,
  busPlace,
  busEnd,
  busChoice,
  busStop,
  showNight,
}: {
  mode: PanelMode;
  origin: Coord | null;
  originName: string | null;
  /** where the trip goes, as lib/trip-places shows it */
  busPlace: PlaceInput | null;
  /** the place, or the resort the list is narrowed to */
  busEnd: PlaceInput | null;
  busChoice: BusOption | null;
  busStop: Coord | null;
  showNight: boolean;
}) {
  const { locale } = useI18n();
  const [departAt, setDepartAt] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  useEffect(() => setDepartAt(nowInHakuba()), []); // client clock only, avoids SSR mismatch

  const busSeason = useQuery({
    queryKey: ["bus-season"],
    queryFn: fetchBusSeason,
    enabled: mode === "bus",
    staleTime: Number.POSITIVE_INFINITY,
    // kept for the whole visit, so one failed fetch (a cold start, Vercel's bot check)
    // would leave "Leave after" without the season's limits until a reload
    retry: 2,
  });

  const busPlaceName = stopMatchName(busPlace?.name);
  const busEnabled = mode === "bus" && origin !== null && departAt !== "";
  const bus = useQuery({
    queryKey: ["bus", origin, departAt, originName, freeOnly],
    queryFn: () => fetchBusOptions(origin!, departAt, originName, freeOnly),
    enabled: busEnabled && !showNight && busPlace === null,
    ...ASK_AGAIN,
  });
  const busToPlace = useQuery({
    queryKey: [
      "bus-to-place",
      origin,
      busPlace?.coord,
      departAt,
      originName,
      busPlaceName,
      freeOnly,
    ],
    queryFn: () =>
      fetchBusToPlace(
        origin!,
        busPlace!.coord,
        departAt,
        originName,
        busPlaceName,
        freeOnly,
      ),
    enabled: busEnabled && !showNight && busPlace !== null,
    ...ASK_AGAIN,
  });
  // The lists above hold direct buses only; these are the trips that change
  const journeys = useQuery({
    queryKey: [
      "bus-journeys",
      origin,
      busEnd?.coord,
      departAt,
      originName,
      busPlaceName,
      freeOnly,
    ],
    queryFn: () =>
      fetchJourneys(
        origin!,
        busEnd!.coord,
        departAt,
        originName,
        busPlaceName,
        freeOnly,
      ),
    enabled: busEnabled && !showNight && busEnd !== null,
    ...ASK_AGAIN,
  });
  const night = useQuery({
    queryKey: ["night-bus", origin, departAt],
    queryFn: () => fetchNightBus(origin!, departAt),
    enabled: busEnabled && showNight,
    ...ASK_AGAIN,
  });
  // The bus ride, drawn along the roads between its located stops (approximate).
  // To the stop where you get off (as the journey list), with names for the map.
  const rideStopMarks = useMemo(
    () =>
      busChoice
        ? busChoice.rideStops
            .slice(0, alightIndexOf(busChoice) + 1)
            .flatMap((s) => (s.coord ? [{ coord: s.coord, name: s.name }] : []))
        : [],
    [busChoice],
  );
  const rideStops = useMemo(
    () => rideStopMarks.map((m) => m.coord),
    [rideStopMarks],
  );
  const busMap = useQuery({
    ...busMapQuery,
    enabled: mode === "bus",
  });
  const routeColors = useMemo(() => lineColors(busMap.data), [busMap.data]);

  const ride = useQuery({
    queryKey: [
      "ride",
      busChoice?.routeId,
      busChoice?.trip,
      busChoice?.boardStopId,
      busChoice?.alightStopId,
    ],
    queryFn: () => fetchPath("bus", rideStops),
    enabled: busStop !== null && rideStops.length >= 2,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  // Fallback polyline through ordered stops so bus mode always draws a route line
  // even while Valhalla is loading or unavailable (e.g. offline).
  const fallbackRideRoute = useMemo<Route | null>(() => {
    if (!busChoice || rideStops.length < 2) return null;
    return {
      mode: "bus",
      durationS: busChoice.rideS ?? 0,
      distanceM: 0,
      isEstimate: true,
      summary: busChoice.routeId.toUpperCase(),
      geometry: {
        type: "LineString",
        coordinates: rideStops.map((c) => [c.lng, c.lat]),
      },
      steps: [],
    };
  }, [busChoice, rideStops]);

  const effectiveRideRoute = ride.data ?? fallbackRideRoute;

  // Memoised: MapView re-fits the map when this changes, so it must not be a new
  // object on every render (that re-fit after each pan looped under reduced motion).
  const rideLeg = useMemo(
    () =>
      busStop !== null && busChoice && effectiveRideRoute
        ? {
            route: effectiveRideRoute,
            stops: rideStopMarks,
            color: busLineColor(busChoice.routeId, routeColors),
            routeId: busChoice.routeId,
            label:
              busChoice.rideS != null
                ? formatDuration(busChoice.rideS, locale)
                : null,
          }
        : null,
    [
      busStop,
      busChoice,
      effectiveRideRoute,
      rideStopMarks,
      routeColors,
      locale,
    ],
  );

  return {
    /** the chosen bus's ride along the roads, once known */
    rideRoute: effectiveRideRoute,
    rideLeg,
    results: {
      bus: loadable(bus),
      toPlace: loadable(busToPlace),
      journeys: loadable(journeys),
      night: loadable(night),
    },
    /** whether the shown buses come from this season's timetable or last season's */
    basis: ((busPlace ? busToPlace.data : bus.data)?.basis === "expected"
      ? "expected"
      : "published") as "expected" | "published",
    departAt,
    setDepartAt,
    seasonSpan: busSeason.data ?? null,
    freeOnly,
    setFreeOnly,
  };
}
