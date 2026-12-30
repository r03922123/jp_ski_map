"use client";

import { type Query, useQuery } from "@tanstack/react-query";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import {
  ApiError,
  type Coord,
  forecastAgain,
  type JapanForecast,
  type JapanResort,
  type JapanSnow,
  type JourneyResult,
  type Resort,
  type ResortSnow,
  type WeatherSnapshot,
} from "@/lib/api";
import type { components } from "@/lib/api-types";
import { type Block, groundQuery } from "@/lib/block";
import type { BusRuns } from "@/lib/bus-runs";
import { nowInHakuba } from "@/lib/depart-at";
import { landOf, loadTiles } from "./land";

export type LineStops = components["schemas"]["LineStops"];

export type BusFeature = {
  geometry:
    | { type: "LineString"; coordinates: [number, number][] }
    | { type: "Point"; coordinates: [number, number] };
  properties: {
    shapeId?: string;
    routeId?: string;
    stopId?: string;
    name?: string;
    nameJa?: string;
  };
};

/**
 * The network's answer or an error, never a kept one: this page saves nothing on the device
 * and refuses the copy the app's service worker hands out offline. That is why it doesn't use
 * the home page's queries, which do both.
 */
export async function fetchLive<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (response.headers.get("X-Hakuba-Cached") !== null)
    throw new ApiError("offline", 503);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(
      body?.error ?? `http_${response.status}`,
      response.status,
    );
  }
  return response.json() as Promise<T>;
}

const TEN_MINUTES = 10 * 60_000; // as the home page asks again

function useLive<T>(
  name: string,
  /** null: nothing to ask for yet */
  path: string | null,
  everyMs: number | false | ((query: Query<T>) => number),
) {
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ["parchment", name],
    queryFn: () => fetchLive<T>(path ?? ""),
    enabled: path !== null,
    staleTime: everyMs === false ? Number.POSITIVE_INFINITY : 60_000,
    refetchInterval: everyMs,
    gcTime: 0, // a new visit asks again
    retry: 1,
  });
  // a refresh that failed takes the old answer away: it would look like today's
  return { data: isError ? undefined : data, isError, isPending, refetch };
}

export const useLiveResorts = () =>
  useLive<Resort[]>("resorts", "/api/resorts", false);
export const useLiveSnow = () =>
  useLive<ResortSnow[]>("snow", "/api/snow/resorts", TEN_MINUTES);
export const useLiveWeather = () =>
  useLive<WeatherSnapshot>("weather", "/api/weather", TEN_MINUTES);
export const useLiveBusMap = () =>
  useLive<{ features: BusFeature[] }>("bus-map", "/api/bus/map", false);

// the resorts outside the valley (ResortSheet.tsx)
export const useLiveJapan = () =>
  useLive<JapanResort[]>("japan", "/api/japan/resorts", false);
export const useLiveJapanSnow = () =>
  useLive<JapanSnow>("japan-snow", "/api/japan/snow", TEN_MINUTES);
export const useLiveJapanLines = (prefecture: string | null) =>
  useLive<{ features: SkiLineFeature[] }>(
    `japan-lines-${prefecture}`,
    prefecture && `/api/japan/ski-lines/${prefecture}`,
    false,
  );
export const useLiveForecast = (id: string) =>
  useLive<JapanForecast>(
    `forecast-${id}`,
    `/api/japan/resorts/${encodeURIComponent(id)}/forecast`,
    forecastAgain,
  );
/** The ground doesn't change with the day. */
export const useGround = (id: string | null) =>
  useQuery({ ...groundQuery(id ?? ""), enabled: id !== null });

/** Nor do its peaks and water; asked for once the sheet itself is there. */
export const useLand = (block: Block | null) =>
  useQuery({
    queryKey: ["parchment", "land", block?.id],
    queryFn: async ({ signal }) =>
      block && landOf(block, await loadTiles(block, signal)),
    enabled: block !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });

/** The day's timetable, bus by bus; null: no day yet. */
export function useLiveBusRuns(day: string | null) {
  const { data, isError } = useQuery({
    queryKey: ["parchment", "bus-runs", day],
    enabled: day !== null,
    queryFn: () =>
      fetchLive<BusRuns>(
        `/api/bus/runs?at=${encodeURIComponent(`${day}T12:00:00+09:00`)}`,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: 1,
  });
  return { data: isError ? undefined : data };
}

/** One line's stops in order on a day; null when it doesn't run then. */
async function fetchLine(routeId: string, at: string) {
  try {
    return await fetchLive<LineStops>(
      `/api/bus/lines/${encodeURIComponent(routeId)}?at=${encodeURIComponent(at)}`,
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export type LiveTrip = {
  /** the time asked for, "YYYY-MM-DDTHH:mm" in Hakuba */
  at: string;
  result: JourneyResult;
  /** the first journey's lines, for their stops and fares; one that failed is missing */
  lines: Map<string, LineStops>;
};

/**
 * The trips from one resort to another, from now or from a later day's 08:00. Its lines come in the
 * same answer, so the trip is there in one go. Asked once: a rider on the way keeps their trip.
 */
export function useLiveTrip(
  ends: { from: Coord; to: Coord } | null,
  day: string | null,
) {
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["parchment", "trip", ends, day],
    enabled: ends !== null,
    queryFn: async (): Promise<LiveTrip> => {
      if (!ends) throw new Error("no trip chosen");
      const at = day ? `${day}T08:00` : nowInHakuba();
      const when = `${at}:00+09:00`;
      const place = (c: Coord) => `${c.lat},${c.lng}`;
      const result = await fetchLive<JourneyResult>(
        `/api/bus/journeys?from=${place(ends.from)}&to=${place(ends.to)}&at=${encodeURIComponent(when)}`,
      );
      const ids = new Set(result.journeys[0]?.rides.map((r) => r.routeId));
      const lines = await Promise.all(
        [...ids].map((id) => fetchLine(id, when).catch(() => null)),
      );
      return {
        at,
        result,
        lines: new Map(lines.flatMap((l) => (l ? [[l.routeId, l]] : []))),
      };
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: 1,
    // the app's own mode pauses the retry offline: neither an error nor on its way
    networkMode: "always",
    refetchOnReconnect: (query) =>
      query.state.status === "error" ? "always" : false,
  });
  // no old trip while a new one is on its way, or after it failed
  const settled = !isFetching && !isError;
  return {
    data: settled ? data : undefined,
    isError: isError && !isFetching,
    isPending: ends !== null && isFetching,
    refetch,
  };
}

/** One line's stops in order, today; null when it doesn't run today. */
export function useLiveLine(routeId: string | null) {
  return useQuery({
    queryKey: ["parchment", "line", routeId],
    enabled: routeId !== null,
    queryFn: () => fetchLine(routeId ?? "", new Date().toISOString()),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: 1,
  });
}
