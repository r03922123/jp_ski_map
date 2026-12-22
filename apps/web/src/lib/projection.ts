import type { HourForecast } from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";

/**
 * What is thrown onto the table, one at a time (SPEC-hakuba-table T3). Each reads numbers
 * the API sends; this file only gives them colours.
 */
export type Projection = "snow" | "lifts" | "buses" | "sun";
export const PROJECTIONS: Projection[] = ["snow", "lifts", "buses", "sun"];

export const NO_DATA = "#8b93a1";

/** New snow, cm: from this much, this colour. Pale to deep, like a rain chart on snow. */
export const SNOW_STEPS: { from: number; color: string }[] = [
  { from: 0, color: "#d3dcea" },
  { from: 1, color: "#8fb4ee" },
  { from: 5, color: "#4f83e0" },
  { from: 15, color: "#3b4fc4" },
  { from: 30, color: "#6a2fa8" },
];

export function snowColor(cm: number | null | undefined): string {
  if (cm == null) return NO_DATA;
  return (SNOW_STEPS.findLast((s) => cm >= s.from) ?? SNOW_STEPS[0]).color;
}

export type LiftLight = "all" | "some" | "none" | "unknown";
/** Lamps: lit green or amber, out, and no report. */
export const LIFT_LIGHTS: Record<LiftLight, string> = {
  all: "#1fae62",
  some: "#f0a91b",
  none: "#5a6272",
  unknown: "#b9c0cb",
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
export type CompassPoint = (typeof COMPASS)[number];
export const compassPoint = (deg: number): CompassPoint =>
  COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
