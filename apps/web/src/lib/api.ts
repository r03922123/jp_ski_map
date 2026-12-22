import { queryOptions } from "@tanstack/react-query";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import type { components, operations } from "@/lib/api-types";
import { recordCacheTimestamp } from "@/lib/offline";

export type Resort = components["schemas"]["Resort"];
export type Route = components["schemas"]["Route"];
export type RouteSet = components["schemas"]["RouteSet"];
export type Step = components["schemas"]["Step"];
export type Maneuver = Step["maneuver"];
export type Coord = components["schemas"]["Coord"];
export type Place = components["schemas"]["Place"];
export type RankedResort = components["schemas"]["RankedResort"];
export type ResortWeather = components["schemas"]["ResortWeather"];
/** Snow and temperature per resort: the only definition is the API's. */
export type ResortSnow = components["schemas"]["ResortSnow"];
export type RadarLayer = components["schemas"]["RadarLayer"];
export type WeatherSnapshot = components["schemas"]["WeatherSnapshot"];
export type BusResult = components["schemas"]["BusResult"];
export type PlaceBusResult = components["schemas"]["PlaceBusResult"];
export type BusOption = components["schemas"]["BusOption"];
export type NightDeparture = components["schemas"]["NightDeparture"];
export type NightResult = components["schemas"]["NightResult"];
export type StopLines = components["schemas"]["StopLines"];
export type StopLine = components["schemas"]["StopLine"];
export type Suggestion = components["schemas"]["Suggestion"];
export type SortKey = NonNullable<
  NonNullable<
    operations["get_rank_api_rank_get"]["parameters"]["query"]
  >["sort"]
>;
export type Mode = Route["mode"];

/** Error code from the API body (`{"error": "no_route"}`), or the HTTP status. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

async function decodeJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(
      body.error ?? `http_${response.status}`,
      response.status,
    );
  }
  return response.json() as Promise<T>;
}

async function getJson<T>(path: string): Promise<T> {
  return decodeJson<T>(await fetch(path));
}

async function getJsonCached<T>(path: string, cacheKey: string): Promise<T> {
  try {
    const data = await decodeJson<T>(await fetch(path));
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(cacheKey, JSON.stringify(data));
        recordCacheTimestamp();
      } catch {
        // ignore quota errors
      }
    }
    return data;
  } catch (err) {
    if (typeof window !== "undefined") {
      try {
        const cached = window.localStorage.getItem(cacheKey);
        if (cached) return JSON.parse(cached) as T;
      } catch {
        // ignore parse errors
      }
    }
    throw err;
  }
}

const latLng = (c: Coord) => `${c.lat},${c.lng}`;

export const fetchResorts = () =>
  getJsonCached<Resort[]>("/api/resorts", "hakuba:cache:resorts");

/**
 * The catalogue changes with a deploy, not during a visit: fetched once, then shared
 * by every reader (map, ranked list, To box), whenever it mounts (T78).
 */
export const resortsQuery = queryOptions({
  queryKey: ["resorts"],
  queryFn: fetchResorts,
  staleTime: Number.POSITIVE_INFINITY,
});

/**
 * Every run and lift whole (SPEC-ski-runs v1.4): a tap only sees the tile-clipped line.
 * The URL MapLibre fetched for the map, so the browser answers from its cache (one hour).
 */
export const skiLinesQuery = queryOptions({
  queryKey: ["ski-lines"],
  queryFn: () => getJson<{ features: SkiLineFeature[] }>("/api/ski-lines"),
  staleTime: Number.POSITIVE_INFINITY,
  // the default 3 retries keep the resort card on "Loading" for ~7 s before it says it failed
  retry: 1,
});

/** The bus layer's GeoJSON (SPEC-bus-schedules v1.5): the URL MapLibre fetched, so cached. */
export const busMapQuery = queryOptions({
  queryKey: ["bus-map"],
  queryFn: () =>
    getJsonCached<{
      features: {
        geometry: { type: string };
        properties: { routeId?: string; color?: string };
      }[];
    }>("/api/bus/map", "hakuba:cache:bus-map"),
  staleTime: Number.POSITIVE_INFINITY,
  retry: 1,
});

export const weatherQuery = queryOptions({
  queryKey: ["weather"],
  queryFn: () =>
    getJsonCached<WeatherSnapshot>("/api/weather", "hakuba:cache:weather"),
  staleTime: 10 * 60 * 1000,
  retry: 1,
});

export const fetchResortSnow = () => getJson<ResortSnow[]>("/api/snow/resorts");

export const fetchRoute = (mode: Mode, from: Coord, to: Coord) =>
  getJson<Route>(
    `/api/route?mode=${mode}&from=${latLng(from)}&to=${latLng(to)}`,
  );

/** Primary route plus up to two alternates. */
export const fetchRoutes = (mode: Mode, from: Coord, to: Coord) =>
  getJson<RouteSet>(
    `/api/routes?mode=${mode}&from=${latLng(from)}&to=${latLng(to)}`,
  );

/** One route through ordered points (e.g. a bus ride's stops). */
export async function fetchPath(
  mode: Mode,
  points: Coord[],
  { stopAtPoints = false }: { stopAtPoints?: boolean } = {},
): Promise<Route> {
  const response = await fetch("/api/route/path", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // stopAtPoints: the middle points are a trip's stops, not a bus line's pass-throughs
    body: JSON.stringify({ mode, points, stopAtPoints }),
  });
  return decodeJson<Route>(response);
}

/**
 * The place a search result's id names, for restoring a route link's names after a reload;
 * null when the API doesn't know it (the link then keeps its coordinate-only label).
 */
export async function resolvePlace(
  id: string,
  at: Coord | null,
): Promise<Suggestion | null> {
  const params = new URLSearchParams({ id });
  if (at) params.set("at", latLng(at));
  const response = await fetch(`/api/places/resolve?${params}`);
  if (response.status === 404) return null;
  return decodeJson<Suggestion>(response);
}

export type SearchCategory = "resorts" | "stops" | "food" | "stays" | "onsen";

/** Search-as-you-type: local index first, Photon when it comes up short, links handled. */
export const fetchSuggestions = (
  q: string,
  near: Coord | null,
  category: SearchCategory | null = null,
) =>
  getJson<Suggestion[]>(
    `/api/places/suggest?q=${encodeURIComponent(q)}${near ? `&near=${latLng(near)}` : ""}${category ? `&category=${encodeURIComponent(category)}` : ""}`,
  );

export type Bbox = { south: number; west: number; north: number; east: number };

export const fetchLodging = ({ south, west, north, east }: Bbox) =>
  getJson<Place[]>(
    `/api/places/lodging?bbox=${south},${west},${north},${east}`,
  );

export type RankQuery = {
  sort: SortKey;
  maxWalkMin: number | null;
  nightSkiing: boolean;
  hvPass: boolean;
};

export function fetchRank(from: Coord, q: RankQuery) {
  const params = new URLSearchParams({ from: latLng(from), sort: q.sort });
  if (q.maxWalkMin) params.set("maxWalkMin", String(q.maxWalkMin));
  if (q.nightSkiing) params.set("nightSkiing", "true");
  if (q.hvPass) params.set("hakubaValleyPass", "true");
  return getJson<RankedResort[]>(`/api/rank?${params}`);
}

/** `departAt` is local Hakuba time, "YYYY-MM-DDTHH:mm". */
const jst = (departAt: string) => encodeURIComponent(`${departAt}:00+09:00`);

/** `placeName`: the searched hotel/place, so its own pickup stop counts as walk 0. */
export function fetchBusOptions(
  from: Coord,
  departAt: string,
  placeName: string | null = null,
  freeOnly = false,
) {
  const name = placeName ? `&name=${encodeURIComponent(placeName)}` : "";
  return getJsonCached<BusResult>(
    `/api/bus/options?from=${latLng(from)}&at=${jst(departAt)}${name}${freeOnly ? "&freeOnly=true" : ""}`,
    "hakuba:cache:bus-options",
  );
}

/** The next direct shuttles to a place. Each name lets that end's own stop count as walk 0. */
export function fetchBusToPlace(
  from: Coord,
  to: Coord,
  departAt: string,
  placeName: string | null = null,
  toName: string | null = null,
  freeOnly = false,
) {
  const names = `${placeName ? `&name=${encodeURIComponent(placeName)}` : ""}${
    toName ? `&toName=${encodeURIComponent(toName)}` : ""
  }`;
  return getJson<PlaceBusResult>(
    `/api/bus/to-place?from=${latLng(from)}&to=${latLng(to)}&at=${jst(departAt)}${names}${freeOnly ? "&freeOnly=true" : ""}`,
  );
}

export const fetchNightBus = (from: Coord, departAt: string) =>
  getJson<NightResult>(
    `/api/bus/night?from=${latLng(from)}&at=${jst(departAt)}`,
  );

/** The lines that stop at one stop, with their next times from `at` (an ISO time). */
export const fetchStopLines = (stopId: string, at: string) =>
  getJson<StopLines>(
    `/api/bus/stops/${encodeURIComponent(stopId)}/lines?at=${encodeURIComponent(at)}`,
  );

export const fetchBusSeason = () =>
  getJson<{ start: string; end: string } | null>("/api/bus/season");
