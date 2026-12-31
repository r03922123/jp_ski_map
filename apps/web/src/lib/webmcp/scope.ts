/**
 * Hakuba Valley geographic scope & JST time utilities for WebMCP tools.
 * Mirrors `services/mcp/src/hakuba_mcp/scope.py` so browser-agent and remote-MCP
 * tools enforce identical geographic boundaries and timestamp rules.
 */

import type { Coord } from "@/lib/api";

/** Hakuba Valley + Omachi shuttle corridor bounding box (matches hakuba_mcp/scope.py). */
export const HAKUBA_SCOPE = {
  south: 36.48,
  west: 137.75,
  north: 36.9,
  east: 137.95,
} as const;

/** The 10 Hakuba Valley ski resort IDs in catalog order. */
export const HAKUBA_RESORT_IDS = [
  "jigatake",
  "kashimayari",
  "sanosaka",
  "goryu",
  "hakuba47",
  "happo-one",
  "iwatake",
  "tsugaike",
  "norikura",
  "cortina",
] as const;

export type HakubaResortId = (typeof HAKUBA_RESORT_IDS)[number];

const OUTSIDE_RE =
  /^nagano$|\bnagano[ -](?:city|station|sta\b|eki|shinkansen)|長野(?:駅|市)|^長野$|zenko-?ji|善光寺|\bmatsumoto\b|松本(?:駅|市|城)|\bkaruizawa\b|軽井沢|\btokyo\b|東京|\bosaka\b|大阪|\bkyoto\b|京都|\bnagoya\b|名古屋|\bkanazawa\b|金沢|\bnarita\b|成田空港|\bhaneda\b|羽田|\bsnow monkey|\bjigokudani\b|地獄谷|\bnozawa\b|野沢|野澤|\bshiga kogen\b|志賀高原|\bmyoko\b|妙高|\bmadarao\b|斑尾|\bniseko\b|ニセコ|二世谷|\bfurano\b|富良野|\brusutsu\b|留寿都|\btomamu\b|トマム|\bzao\b|蔵王|藏王|\bappi\b|安比|\bnaeba\b|苗場/;

const IN_VALLEY_RE = /hakuba|白馬|白马|omachi|大町|otari|小谷/;

export function normalizeQuery(text: string): string {
  return text.normalize("NFKC").toLowerCase().trim();
}

export function outsidePlaceName(text: string): string | null {
  const norm = normalizeQuery(text);
  if (norm.includes("://") || IN_VALLEY_RE.test(norm)) return null;
  const match = OUTSIDE_RE.exec(norm);
  return match ? match[0].trim() : null;
}

export function isInsideHakubaScope(coord: Coord): boolean {
  return (
    coord.lat >= HAKUBA_SCOPE.south &&
    coord.lat <= HAKUBA_SCOPE.north &&
    coord.lng >= HAKUBA_SCOPE.west &&
    coord.lng <= HAKUBA_SCOPE.east
  );
}

/** Parse either `{ lat, lng }` or `"lat,lng"` into a validated `Coord`. */
export function parseCoordInput(input: unknown): Coord | null {
  if (typeof input === "string") {
    const parts = input.split(",").map((s) => s.trim());
    if (parts.length !== 2 || parts.some((p) => p === "")) return null;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return null;
    }
    return { lat, lng };
  }
  if (input && typeof input === "object") {
    const obj = input as Record<string, unknown>;
    const lat = Number(obj.lat);
    const lng = Number(obj.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return null;
    }
    return { lat, lng };
  }
  return null;
}

/** Current local wall-clock time in Hakuba (Asia/Tokyo), formatted `YYYY-MM-DDTHH:mm`. */
export function nowInHakubaWallClock(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Normalize an ISO / JST timestamp into `YYYY-MM-DDTHH:mm` for `/api/bus/*` queries. */
export function normalizeHakubaTime(raw?: string | null): string | null {
  if (!raw || raw.trim() === "") return nowInHakubaWallClock();
  const s = raw.trim();
  const simple = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/.exec(s);
  if (simple) return `${simple[1]}T${simple[2]}`;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return nowInHakubaWallClock(parsed);
}

export function formatCoordString(coord: Coord): string {
  return `${coord.lat.toFixed(5)},${coord.lng.toFixed(5)}`;
}
