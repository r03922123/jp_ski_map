"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ApiError,
  type Resort,
  type ResortSnow,
  type WeatherSnapshot,
} from "@/lib/api";
import type { components } from "@/lib/api-types";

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

function useLive<T>(name: string, path: string, everyMs: number | false) {
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ["parchment", name],
    queryFn: () => fetchLive<T>(path),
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

/** One line's stops in order, today; null when it doesn't run today. */
export function useLiveLine(routeId: string | null) {
  return useQuery({
    queryKey: ["parchment", "line", routeId],
    enabled: routeId !== null,
    queryFn: async () => {
      const at = encodeURIComponent(new Date().toISOString());
      try {
        return await fetchLive<LineStops>(
          `/api/bus/lines/${encodeURIComponent(routeId ?? "")}?at=${at}`,
        );
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: 1,
  });
}
