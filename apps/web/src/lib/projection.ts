import type { HourForecast } from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";

/**
 * What is thrown onto the table, one at a time (SPEC-hakuba-table T3). Each reads numbers
 * the API sends; this file only gives them colours.
 */
export type Projection = "air" | "snow" | "lifts" | "buses" | "sun";
export const PROJECTIONS: Projection[] = [
  "air",
  "snow",
  "lifts",
  "buses",
  "sun",
];

/** On another resort's block: there are no shuttles (SPEC-japan-resorts "In 3D"). */
export const JAPAN_PROJECTIONS = PROJECTIONS.filter((p) => p !== "buses");

/** The dimmest: nothing known must not look like something. */
export const NO_DATA = "#3f4756";

/** New snow, cm: from this much, this colour. Light on a dark table: the more, the brighter. */
export const SNOW_STEPS: { from: number; color: string }[] = [
  { from: 0, color: "#59637c" },
  { from: 1, color: "#6c78d6" },
  { from: 5, color: "#9a7af2" },
  { from: 15, color: "#d584f6" },
  { from: 30, color: "#ffc9f3" },
];

export function snowColor(cm: number | null | undefined): string {
  if (cm == null) return NO_DATA;
  return (SNOW_STEPS.findLast((s) => cm >= s.from) ?? SNOW_STEPS[0]).color;
}

export type LiftLight = "all" | "some" | "none" | "unknown";
/** Lamps: lit green or amber, out, and no report. */
export const LIFT_LIGHTS: Record<LiftLight, string> = {
  all: "#35d07f",
  some: "#ffb52e",
  none: "#6b7486",
  unknown: NO_DATA,
};

/** Resorts publish how many lifts run, not which: every lift of one shares a light. */
export function liftLight(snow: ResortSnow | undefined): LiftLight {
  const lifts = snow?.lifts;
  if (!lifts || lifts.total <= 0) return "unknown";
  if (lifts.open <= 0) return "none";
  return lifts.open >= lifts.total ? "all" : "some";
}

/** The hour the sunlight opens at: now if the sun is up, else its next clear morning hour. */
export function firstSunnyHour(hours: HourForecast[]): number {
  const i = hours.findIndex((h) => h.sun.altitudeDeg > 0);
  return Math.max(0, i);
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
type CompassPoint = (typeof COMPASS)[number];
export const compassPoint = (deg: number): CompassPoint =>
  COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
