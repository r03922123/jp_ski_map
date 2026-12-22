"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  type Resort,
  type ResortWeather,
  resortsQuery,
  type WeatherSnapshot,
  weatherQuery,
} from "@/lib/api";

/**
 * Frozen snow contract (owned by fix/data-search — consume, never redefine).
 */
export interface ResortSnow {
  resortId: string;
  baseDepthCm: number | null;
  summitDepthCm: number | null;
  newSnowCm: number | null;
  temperatureC: number | null;
  elevationM: number | null; // elevation the temperature refers to
  source: string; // e.g. "Open-Meteo model"
  asOf: string; // ISO timestamp
}

const SNOW_CACHE_KEY = "hakuba:snow-contract:v1";
const SNOW_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes: 3 reloads within 10 min never change values

type CachedSnow = {
  savedAt: number;
  items: ResortSnow[];
};

function readSnowCache(): CachedSnow | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SNOW_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSnow;
    if (!Array.isArray(parsed.items) || typeof parsed.savedAt !== "number")
      return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSnowCache(items: ResortSnow[]): void {
  if (typeof window === "undefined") return;
  try {
    const payload: CachedSnow = { savedAt: Date.now(), items };
    window.localStorage.setItem(SNOW_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // quota or private mode
  }
}

/**
 * Deterministic mock fallback matching the exact ResortSnow contract shape
 * when neither /api/snow nor /api/weather is available yet.
 */
const MOCK_AS_OF = "2026-12-22T06:00:00+09:00";

const MOCK_SNOW: Record<
  string,
  Pick<
    ResortSnow,
    "baseDepthCm" | "summitDepthCm" | "newSnowCm" | "temperatureC"
  >
> = {
  "happo-one": {
    baseDepthCm: 115,
    summitDepthCm: 235,
    newSnowCm: 24,
    temperatureC: -7,
  },
  tsugaike: {
    baseDepthCm: 130,
    summitDepthCm: 250,
    newSnowCm: 28,
    temperatureC: -6,
  },
  goryu: {
    baseDepthCm: 110,
    summitDepthCm: 220,
    newSnowCm: 20,
    temperatureC: -6,
  },
  hakuba47: {
    baseDepthCm: 105,
    summitDepthCm: 215,
    newSnowCm: 19,
    temperatureC: -6,
  },
  iwatake: {
    baseDepthCm: 95,
    summitDepthCm: 185,
    newSnowCm: 16,
    temperatureC: -4,
  },
  cortina: {
    baseDepthCm: 145,
    summitDepthCm: 270,
    newSnowCm: 34,
    temperatureC: -5,
  },
  norikura: {
    baseDepthCm: 135,
    summitDepthCm: 245,
    newSnowCm: 30,
    temperatureC: -5,
  },
  kashimayari: {
    baseDepthCm: 85,
    summitDepthCm: 170,
    newSnowCm: 14,
    temperatureC: -4,
  },
  jigatake: {
    baseDepthCm: 75,
    summitDepthCm: 140,
    newSnowCm: 12,
    temperatureC: -3,
  },
  sanosaka: {
    baseDepthCm: 70,
    summitDepthCm: 135,
    newSnowCm: 10,
    temperatureC: -3,
  },
};

function isResortSnow(x: unknown): x is ResortSnow {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.resortId === "string" &&
    "baseDepthCm" in o &&
    "summitDepthCm" in o &&
    "newSnowCm" in o &&
    "temperatureC" in o &&
    "elevationM" in o &&
    typeof o.source === "string" &&
    typeof o.asOf === "string"
  );
}

/**
 * Adapt legacy WeatherSnapshot into the frozen ResortSnow contract,
 * deterministically using resort elevations and reported/model fields.
 */
export function adaptWeatherToSnow(
  weather: WeatherSnapshot | null | undefined,
  resorts: Resort[],
): ResortSnow[] {
  const byId = new Map<string, ResortWeather>(
    weather?.resorts.map((w) => [w.resortId, w]) ?? [],
  );
  const resortList =
    resorts.length > 0
      ? resorts
      : Object.keys(MOCK_SNOW).map(
          (id) =>
            ({
              id,
              stats: { topElevationM: null, baseElevationM: null },
            }) as unknown as Resort,
        );

  return resortList.map((r) => {
    const w = byId.get(r.id);
    const mock = MOCK_SNOW[r.id];
    const topM = r.stats?.topElevationM ?? null;
    const baseM = r.stats?.baseElevationM ?? null;
    if (w) {
      const hasSummitTemp = w.summitTempC != null;
      const temp = hasSummitTemp ? w.summitTempC : (w.baseTempC ?? null);
      const elev = hasSummitTemp ? topM : baseM;
      return {
        resortId: r.id,
        baseDepthCm: null,
        summitDepthCm: w.snowDepthCm ?? null,
        newSnowCm: w.snowfallNext24HCm ?? null,
        temperatureC: temp != null ? Math.round(temp * 10) / 10 : null,
        elevationM: elev,
        source:
          w.snowDepthCm != null
            ? "Resort report / Open-Meteo model"
            : "Open-Meteo model",
        asOf: w.asOf ?? weather?.asOf ?? MOCK_AS_OF,
      };
    }
    return {
      resortId: r.id,
      baseDepthCm: mock?.baseDepthCm ?? null,
      summitDepthCm: mock?.summitDepthCm ?? null,
      newSnowCm: mock?.newSnowCm ?? null,
      temperatureC: mock?.temperatureC ?? null,
      elevationM: topM,
      source: "Open-Meteo model (mock)",
      asOf: MOCK_AS_OF,
    };
  });
}

async function fetchContractSnow(): Promise<ResortSnow[] | null> {
  // Check fresh local cache first so reloads within 10 min never drift
  const cached = readSnowCache();
  if (cached && Date.now() - cached.savedAt < SNOW_CACHE_TTL_MS) {
    return cached.items;
  }
  try {
    const res = await fetch("/api/snow");
    if (!res.ok) return null;
    const data = await res.json();
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.resorts)
        ? data.resorts
        : null;
    if (list && list.length > 0 && list.every(isResortSnow)) {
      writeSnowCache(list);
      return list;
    }
    return null;
  } catch {
    return cached?.items ?? null;
  }
}

/**
 * Single source of truth for snow/temperature across all UI surfaces:
 * map markers, ranked list, "Right now" home, resort detail, and search cards.
 */
export function useResortSnow() {
  const resorts = useQuery(resortsQuery);
  const weather = useQuery(weatherQuery);
  const contractQuery = useQuery({
    queryKey: ["snow-contract"],
    queryFn: fetchContractSnow,
    staleTime: SNOW_CACHE_TTL_MS,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });

  const items = useMemo<ResortSnow[]>(() => {
    if (contractQuery.data && contractQuery.data.length > 0) {
      return contractQuery.data;
    }
    const cached = readSnowCache();
    if (cached && Date.now() - cached.savedAt < SNOW_CACHE_TTL_MS) {
      return cached.items;
    }
    const adapted = adaptWeatherToSnow(weather.data, resorts.data ?? []);
    if (weather.data && adapted.length > 0) {
      writeSnowCache(adapted);
    }
    return adapted;
  }, [contractQuery.data, weather.data, resorts.data]);

  const byResort = useMemo(
    () => new Map(items.map((s) => [s.resortId, s])),
    [items],
  );

  return {
    items,
    byResort,
    isLoading:
      weather.isLoading && contractQuery.isLoading && items.length === 0,
  };
}

/** Format a nullable metric: null renders as "—". */
export function fmtCm(v: number | null | undefined): string {
  return v == null ? "—" : `${Math.round(v)} cm`;
}

export function fmtTempC(v: number | null | undefined): string {
  return v == null ? "—" : `${Math.round(v)}°C`;
}

export function formatSnowAsOf(
  iso: string | null | undefined,
  locale: "en" | "ja" = "en",
): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(locale === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "Asia/Tokyo",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
