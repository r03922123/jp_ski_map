import { queryOptions } from "@tanstack/react-query";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import type { components, operations } from "@/lib/api-types";
import type { BusRuns } from "@/lib/bus-runs";
import type { Locale } from "@/lib/i18n";
import { isStale } from "@/lib/snow-source";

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
export type DailySnow = components["schemas"]["DailySnow"];
export const fetchHistory = () => getJson<DailySnow[]>("/api/snow/history");
export type Brief = components["schemas"]["Brief"];
export type LiftStatus = components["schemas"]["LiftStatus"];
export type ElevationProfile = components["schemas"]["ElevationProfile"];
export type ProfilePoint = components["schemas"]["ProfilePoint"];
export type ResortSkiDays = components["schemas"]["ResortSkiDays"];
export type HourForecast = components["schemas"]["HourForecast"];
export type SkiDay = components["schemas"]["SkiDay"];
export type Surface = NonNullable<ResortWeather["surface"]>;
export type RadarLayer = components["schemas"]["RadarLayer"];
export type WeatherSnapshot = components["schemas"]["WeatherSnapshot"];
export type BusResult = components["schemas"]["BusResult"];
export type PlaceBusResult = components["schemas"]["PlaceBusResult"];
export type BusOption = components["schemas"]["BusOption"];
export type JourneyResult = components["schemas"]["JourneyResult"];
/** One trip door to door; the app shows those that change buses. */
export type ChangeTrip = components["schemas"]["DoorJourney"];
export type NightDeparture = components["schemas"]["NightDeparture"];
export type NightResult = components["schemas"]["NightResult"];
export type StopLines = components["schemas"]["StopLines"];
export type StopLine = components["schemas"]["StopLine"];
export type Suggestion = components["schemas"]["Suggestion"];
/** A resort outside Hakuba Valley (SPEC-japan-resorts). */
export type JapanResort = components["schemas"]["JapanResort"];
export type JapanSnow = components["schemas"]["JapanSnow"];
export type JapanForecast = components["schemas"]["JapanForecast"];
export type ResortReport = components["schemas"]["ResortReport"];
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

/** No answer at all: the network is down, or the service worker says so. A server's error is not that. */
export const isOffline = (err: unknown) =>
  err instanceof ApiError ? err.code === "offline" : err instanceof TypeError;

type Kept<T> = { slot: string; path: string; data: T };

/** How a kept answer is filed and reused; by default one answer, for the same URL only. */
type Keep<T> = {
  /** a new answer replaces the one kept in its slot */
  slot: string;
  /** how many slots stay, newest first */
  slots: number;
  /** the kept answer as it holds for this request, or null */
  reuse: (kept: Kept<T>) => T | null;
};

function readKept<T>(cacheKey: string): Kept<T>[] {
  try {
    const kept = JSON.parse(window.localStorage.getItem(cacheKey) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return []; // unreadable storage is an empty one
  }
}

/**
 * Fetches, keeps the answer on the device, and gives a kept one back only when there is no
 * network.
 */
async function getJsonCached<T>(
  path: string,
  cacheKey: string,
  { slot, slots, reuse }: Keep<T> = {
    slot: "",
    slots: 1,
    reuse: (kept) => (kept.path === path ? kept.data : null),
  },
): Promise<T> {
  try {
    const response = await fetch(path);
    const data = await decodeJson<T>(response);
    // the service worker's saved copy: neither newly fetched nor newly kept
    if (response.headers.get("X-Hakuba-Cached") !== null) return data;
    try {
      const others = readKept<T>(cacheKey).filter((k) => k.slot !== slot);
      window.localStorage.setItem(
        cacheKey,
        JSON.stringify([{ slot, path, data }, ...others].slice(0, slots)),
      );
    } catch {
      // ignore quota errors
    }
    return data;
  } catch (err) {
    if (isOffline(err)) {
      const kept = readKept<T>(cacheKey).find((k) => k.slot === slot);
      const usable = kept && reuse(kept);
      if (usable) return usable;
    }
    throw err;
  }
}

/**
 * Offline, a kept bus answer still holds for a later time that day from the same start: the
 * buses not yet gone, with the wait counted from the new time. The last few starts are kept
 * (the home screen's, the hotel's).
 */
function laterBuses(path: string): Keep<BusResult> {
  const params = new URLSearchParams(path.split("?")[1]);
  const at = params.get("at") ?? "";
  params.delete("at");
  return {
    slot: params.toString(),
    slots: 4,
    reuse: (kept) => {
      const keptAt =
        new URLSearchParams(kept.path.split("?")[1]).get("at") ?? "";
      if (
        keptAt.slice(0, 10) !== at.slice(0, 10) ||
        Date.parse(keptAt) > Date.parse(at)
      )
        return null;
      const waitS = (o: BusOption) =>
        (Date.parse(o.departsAt) - Date.parse(at)) / 1000 - o.walkS;
      const resorts = kept.data.resorts
        .map((r) => ({
          ...r,
          options: r.options
            .filter((o) => waitS(o) >= 0)
            .map((o) => ({ ...o, waitS: Math.round(waitS(o)) })),
        }))
        .filter((r) => r.options.length > 0);
      return resorts.length > 0 ? { ...kept.data, resorts } : null;
    },
  };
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

/** Every resort outside the valley; it changes with a deploy, like the ten. */
export const japanResortsQuery = queryOptions({
  queryKey: ["japan-resorts"],
  queryFn: () => getJson<JapanResort[]>("/api/japan/resorts"),
  staleTime: Number.POSITIVE_INFINITY,
  retry: 1,
});

/** What those resorts report: runs open and depth. */
export const japanSnowQuery = queryOptions({
  queryKey: ["japan-snow"],
  queryFn: () => getJson<JapanSnow>("/api/japan/snow"),
  staleTime: 10 * 60_000,
  refetchInterval: 10 * 60_000, // while the page is in view
  retry: 1,
});

/** One prefecture's runs and lifts, "JP-01". */
export const japanLinesQuery = (prefecture: string) =>
  queryOptions({
    queryKey: ["japan-lines", prefecture],
    queryFn: () =>
      getJson<{ features: SkiLineFeature[] }>(
        `/api/japan/ski-lines/${prefecture}`,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });

const WAIT_MS = 4000;
/** How often a query had been answered when its last whole forecast came. */
const wholeAt = new WeakMap<object, number>();
/** When a forecast is asked for again: soon while a source is late for it, a few times, and
 * otherwise as the weather is, while the page is in view. */
export const forecastAgain = (query: {
  state: {
    data?: JapanForecast;
    dataUpdateCount: number;
    errorUpdateCount: number;
  };
}) => {
  const { data, dataUpdateCount, errorUpdateCount } = query.state;
  const answers = dataUpdateCount + errorUpdateCount;
  if (!data?.waiting) wholeAt.set(query, answers);
  return data?.waiting && answers - (wholeAt.get(query) ?? 0) < 5
    ? WAIT_MS
    : 10 * 60_000;
};
/** One resort's snow by ski day and its next 24 hours. While a source is late, the answer comes
 * without it, and it is asked again a few times. */
export const japanForecastQuery = (resortId: string) =>
  queryOptions({
    queryKey: ["japan-forecast", resortId],
    queryFn: () =>
      getJson<JapanForecast>(
        `/api/japan/resorts/${encodeURIComponent(resortId)}/forecast`,
      ),
    staleTime: 10 * 60_000,
    refetchInterval: forecastAgain,
    retry: 1,
  });

/** Every bus run of a day in Hakuba, "2026-12-29", with its place on the road at each stop. */
export const busRunsQuery = (day: string) =>
  queryOptions({
    queryKey: ["bus-runs", day],
    queryFn: () =>
      getJson<BusRuns>(
        `/api/bus/runs?at=${encodeURIComponent(`${day}T12:00:00+09:00`)}`,
      ),
    staleTime: Number.POSITIVE_INFINITY, // a day's timetable changes with a deploy
  });

/** The bus layer's GeoJSON (SPEC-bus-schedules v1.5): the URL MapLibre fetched, so cached. */
export const busMapQuery = queryOptions({
  queryKey: ["bus-map"],
  queryFn: () =>
    getJsonCached<{
      features: {
        geometry: { type: string; coordinates?: unknown };
        properties: { shapeId?: string; routeId?: string; color?: string };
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
  refetchInterval: 10 * 60 * 1000, // while the page is in view
  refetchOnReconnect: "always", // what was kept offline counts as just fetched
  retry: 1,
});

/**
 * Who is open is said only from an answer of the last 90 minutes. With no network the kept
 * answer comes back whatever its age, and would call a resort closed that has opened since.
 */
export const withoutOldStatus = (
  weather: WeatherSnapshot | undefined,
  now: Date,
): WeatherSnapshot | undefined =>
  weather && isStale(weather.asOf, now)
    ? {
        ...weather,
        resorts: weather.resorts.map((w) => ({ ...w, isOpen: null })),
      }
    : weather;

/** Every resort's slope, base to summit; the ground doesn't change. */
/** One resort's outside the valley; null where no lift is mapped. */
export const japanProfileQuery = (resortId: string) =>
  queryOptions({
    queryKey: ["japan-profile", resortId],
    queryFn: () =>
      getJson<ElevationProfile | null>(
        `/api/japan/resorts/${encodeURIComponent(resortId)}/profile`,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });

export const elevationProfilesQuery = queryOptions({
  queryKey: ["elevation-profiles"],
  queryFn: () => getJson<ElevationProfile[]>("/api/elevation-profiles"),
  staleTime: Number.POSITIVE_INFINITY,
});

/** Snow by ski day and the next 24 hours, every resort. */
export const skiDaysQuery = queryOptions({
  queryKey: ["ski-days"],
  queryFn: () => getJson<ResortSkiDays[]>("/api/snow/ski-days"),
  staleTime: 10 * 60_000,
  refetchInterval: 10 * 60_000,
});

export async function fetchResortSnow(): Promise<ResortSnow[]> {
  return (await fetchSnowAnswer()).items;
}

/** The snow, and whether it is the service worker's saved copy and not a new answer. */
export async function fetchSnowAnswer() {
  const response = await fetch("/api/snow/resorts");
  return {
    items: await decodeJson<ResortSnow[]>(response),
    saved: response.headers.get("X-Hakuba-Cached") !== null,
  };
}

export const fetchRoute = (mode: Mode, from: Coord, to: Coord) =>
  getJson<Route>(
    `/api/route?mode=${mode}&from=${latLng(from)}&to=${latLng(to)}`,
  );

/** Primary route plus up to two alternates. */
export const fetchRoutes = (
  mode: Mode,
  from: Coord,
  to: Coord,
  lang: Locale = "en",
) =>
  getJson<RouteSet>(
    `/api/routes?mode=${mode}&from=${latLng(from)}&to=${latLng(to)}${lang === "en" ? "" : `&lang=${lang}`}`,
  );

/** One route through ordered points (e.g. a bus ride's stops). */
export async function fetchPath(
  mode: Mode,
  points: Coord[],
  {
    stopAtPoints = false,
    lang = "en",
  }: { stopAtPoints?: boolean; lang?: Locale } = {},
): Promise<Route> {
  const response = await fetch("/api/route/path", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // stopAtPoints: the middle points are a trip's stops, not a bus line's pass-throughs
    body: JSON.stringify({
      mode,
      points,
      stopAtPoints,
      ...(lang !== "en" && { lang }),
    }),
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
  /** the resorts outside the valley too */
  japan = false,
) =>
  getJson<Suggestion[]>(
    `/api/places/suggest?q=${encodeURIComponent(q)}${near ? `&near=${latLng(near)}` : ""}${category ? `&category=${encodeURIComponent(category)}` : ""}${japan ? "&japan=true" : ""}`,
  );

export type Bbox = { south: number; west: number; north: number; east: number };

export const fetchLodging = ({ south, west, north, east }: Bbox) =>
  getJson<Place[]>(
    `/api/places/lodging?bbox=${south},${west},${north},${east}`,
  );

type RankQuery = {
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
  const path = `/api/bus/options?from=${latLng(from)}&at=${jst(departAt)}${name}${freeOnly ? "&freeOnly=true" : ""}`;
  return getJsonCached<BusResult>(
    path,
    "hakuba:cache:bus-options",
    laterBuses(path),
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

/** Trips door to door with their changes of bus, by the same rules as `fetchBusToPlace`. */
export function fetchJourneys(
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
  return getJson<JourneyResult>(
    `/api/bus/journeys?from=${latLng(from)}&to=${latLng(to)}&at=${jst(departAt)}${names}${freeOnly ? "&freeOnly=true" : ""}`,
  );
}

/** How far each of a resort's entrances is on foot, by the engine that draws the route. */
export const fetchEntranceWalks = async (
  origin: Coord,
  entrances: Resort["accessPoints"],
) =>
  decodeJson<components["schemas"]["MatrixCell"][]>(
    await fetch("/api/matrix", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "walk",
        origin,
        targets: entrances.map(({ id, coord }) => ({ id, ...coord })),
      }),
    }),
  );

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
