import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { PanelMode, RouteState } from "@/components/ModePanel";
import {
  ApiError,
  type Coord,
  fetchEntranceWalks,
  fetchPath,
  fetchRoutes,
  type Mode,
  type Resort,
  type Route,
} from "@/lib/api";
import { type Locale, useI18n } from "@/lib/i18n";

/** The route between the trip's ends, through its stops; shared by the panel and the mode tabs. */
function routesQuery(
  routeMode: Mode,
  origin: Coord | null,
  target: Coord | null | undefined,
  viaStops: Coord[],
  lang: Locale,
) {
  return {
    queryKey: ["routes", routeMode, origin, target, viaStops, lang],
    queryFn: async () => {
      if (!origin || !target)
        throw new Error("route query ran without both ends");
      return viaStops.length > 0
        ? {
            primary: await fetchPath(routeMode, [origin, ...viaStops, target], {
              stopAtPoints: true,
              lang,
            }),
            alternates: [],
          }
        : fetchRoutes(routeMode, origin, target, lang);
    },
    enabled: Boolean(origin && target),
    retry: false,
  };
}

export type NearestEntrance = {
  /** null: not known, or the resort has one entrance */
  id: string | null;
  /** still being asked for: no route yet, or its time would change under the reader */
  waiting: boolean;
};

/**
 * The entrance a walk to a resort ends at: the nearest on foot from this start. It has its own
 * question, because the ranking leaves out the resorts its filters hide. A failed answer
 * means the first entrance.
 */
export function useNearestEntrance(
  origin: Coord | null,
  resort: Resort | undefined,
): NearestEntrance {
  const entrances = resort?.accessPoints ?? [];
  const query = useQuery({
    queryKey: ["nearest-entrance", origin, resort?.id],
    queryFn: async () => {
      const walks = await fetchEntranceWalks(origin!, entrances);
      const known = walks.flatMap(({ id, durationS }) =>
        durationS === null ? [] : [{ id, durationS }],
      );
      known.sort((a, b) => a.durationS - b.durationS);
      return known[0]?.id ?? null;
    },
    enabled: origin !== null && entrances.length > 1,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY, // neither end moves
    // with the start cleared the flag stays at the entrance it was at, and so does the map
    placeholderData: (last, asked) =>
      origin === null && asked?.queryKey[2] === resort?.id ? last : undefined,
  });
  return { id: query.data ?? null, waiting: query.isLoading };
}

const TAB_MODES: Mode[] = ["walk"];

/**
 * Each mode's travel time for its tab (v1.24, Google's mode row): the primary route's
 * seconds, once known. Same query as the panel's, so the open tab costs no extra request.
 */
export function useModeDurations({
  origin,
  target,
  viaStops,
}: {
  origin: Coord | null;
  /** null: no destination yet (a resort waiting for its entrance) */
  target: Coord | null | undefined;
  viaStops: Coord[];
}): Partial<Record<Mode, number>> {
  const { locale } = useI18n();
  const results = useQueries({
    queries: TAB_MODES.map((m) =>
      routesQuery(m, origin, target, viaStops, locale),
    ),
  });
  return Object.fromEntries(
    TAB_MODES.flatMap((m, i) => {
      const s = results[i].data?.primary.durationS;
      return s === undefined ? [] : [[m, s]];
    }),
  );
}

/**
 * The planner's route between the trip's ends: the options, the one chosen, and the step
 * highlighted on the map. With stops it is one trip through them, with no alternates.
 */
export function useRoutes({
  mode,
  routeMode,
  origin,
  target,
  targetWaiting,
  viaStops,
}: {
  mode: PanelMode;
  /** in bus mode, "walk": the route shown is the walk to the boarding stop */
  routeMode: Exclude<PanelMode, "bus">;
  origin: Coord | null;
  target: Coord | null | undefined;
  /** the target is on its way, so the route counts as loading */
  targetWaiting: boolean;
  viaStops: Coord[];
}) {
  const { locale } = useI18n();
  const routeQuery = useQuery(
    routesQuery(routeMode, origin, target, viaStops, locale),
  );
  // Primary first, then alternates; the bus tab shows only the walk to the stop.
  const routes = useMemo<Route[]>(() => {
    const set = routeQuery.data;
    if (!set) return [];
    return mode === "bus" ? [set.primary] : [set.primary, ...set.alternates];
  }, [routeQuery.data, mode]);
  const [activeRoute, setActiveRoute] = useState(0);
  const [highlight, setHighlight] = useState<[number, number] | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every new route set
  useEffect(() => setActiveRoute(0), [routes]);

  const routeState: RouteState = !routeQuery.isEnabled
    ? { status: targetWaiting ? "loading" : "idle" }
    : routeQuery.isPending
      ? { status: "loading" }
      : routeQuery.isError
        ? {
            status: "error",
            error:
              routeQuery.error instanceof ApiError
                ? routeQuery.error.code
                : "unknown",
          }
        : { status: "success", data: routes[activeRoute] ?? routes[0] };

  return {
    routes,
    routeState,
    /** the walk to the bus stop is still being asked for */
    isPending: routeQuery.isPending,
    activeRoute,
    setActiveRoute,
    highlight,
    setHighlight,
  };
}
