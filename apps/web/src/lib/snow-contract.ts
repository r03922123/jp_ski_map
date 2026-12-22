"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { fetchResortSnow, type ResortSnow } from "@/lib/api";
import type { Messages } from "@/lib/i18n/en";

/** The API's record (services/api snow/conditions.py), generated into api-types.ts. */
export type { ResortSnow } from "@/lib/api";

const CACHE_KEY = "hakuba:snow-contract:v3"; // v1 held made-up fallback values, v2 no lifts
const CACHE_TTL_MS = 10 * 60 * 1000; // reloads within 10 min show the same numbers

type CachedSnow = { savedAt: number; items: ResortSnow[] };

function isResortSnow(x: unknown): x is ResortSnow {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.resortId === "string" &&
    "baseDepthCm" in o &&
    "summitDepthCm" in o &&
    "reportedDepthCm" in o &&
    "newSnowCm" in o &&
    "temperatureC" in o &&
    "elevationM" in o &&
    typeof o.source === "string" &&
    typeof o.asOf === "string"
  );
}

function readCache(): CachedSnow | null {
  try {
    const cached = JSON.parse(
      window.localStorage.getItem(CACHE_KEY) ?? "null",
    ) as CachedSnow | null;
    return typeof cached?.savedAt === "number" &&
      Array.isArray(cached.items) &&
      cached.items.every(isResortSnow)
      ? cached
      : null;
  } catch {
    return null;
  }
}

async function loadSnow(): Promise<ResortSnow[]> {
  const cached = readCache();
  const age = cached ? Date.now() - cached.savedAt : Number.POSITIVE_INFINITY;
  if (cached && age >= 0 && age < CACHE_TTL_MS) return cached.items;
  try {
    const items = await fetchResortSnow();
    try {
      const payload: CachedSnow = { savedAt: Date.now(), items };
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch {
      // quota or private mode
    }
    return items;
  } catch (e) {
    // offline: the last answer, which is shown with its own time
    if (cached) return cached.items;
    throw e;
  }
}

export const resortSnowQuery = {
  queryKey: ["resort-snow"],
  queryFn: loadSnow,
  staleTime: CACHE_TTL_MS,
  gcTime: 30 * 60 * 1000,
  retry: 1,
};

/**
 * Snow and temperature for every UI surface: map markers, the ranked list, the "Right now"
 * home and the resort cards. No answer means no values, never made-up ones.
 */
export function useResortSnow() {
  const { data } = useQuery(resortSnowQuery);
  return useMemo(() => {
    const items = data ?? [];
    return { items, byResort: new Map(items.map((s) => [s.resortId, s])) };
  }, [data]);
}

/**
 * The one depth to show where there is room for one: what the resort reports, else the
 * model's summit estimate. Null when neither is known.
 */
export function headlineDepth(
  snow: ResortSnow | null | undefined,
): { cm: number; reported: boolean } | null {
  if (snow?.reportedDepthCm != null)
    return { cm: snow.reportedDepthCm, reported: true };
  if (snow?.summitDepthCm != null)
    return { cm: snow.summitDepthCm, reported: false };
  return null;
}

/** The API's source names in the reader's language; an unknown one is shown as sent. */
export function sourceLabel(source: string, t: Messages): string {
  switch (source) {
    case "Reported by the resort (hakubavalley.com)":
      return t.sourceResort;
    case "Reported depth (Weathernews)":
      return t.sourceWeathernews;
    case "Open-Meteo model estimate":
      return t.sourceModel;
    case "Weathernews forecast":
      return t.sourceWeathernewsForecast;
    case "Open-Meteo forecast":
      return t.sourceOpenMeteoForecast;
    case "No depth data":
      return t.sourceNone;
    default:
      return source;
  }
}

// The measuring points the resorts publish (seen 2026-12-22), for readers without Japanese
const POINT_EN: Record<string, string> = {
  黒菱: "Kurobishi",
  アルプス平: "Alps-daira",
  栂の森: "Tsuganomori",
  山麓: "foot of the mountain",
};

export function pointLabel(point: string, locale: "en" | "ja"): string {
  return locale === "en" ? (POINT_EN[point] ?? point) : point;
}

/**
 * The measuring point's height in metres, when its name gives one: "Top(1450)", or 山麓, the
 * foot. Null for a name alone (黒菱): its height isn't published, and we don't make one up.
 */
export function reportedHeight(
  point: string | null | undefined,
  baseM: number,
): number | null {
  if (!point) return null;
  if (point.includes("山麓")) return baseM;
  const m = point.match(/[(（](\d{3,4})\s*m?[)）]/);
  return m ? Number(m[1]) : null;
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
