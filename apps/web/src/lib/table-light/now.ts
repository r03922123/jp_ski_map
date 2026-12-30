import type { HourForecast, ResortWeather } from "@/lib/api";
import { type WeatherKind, weatherKindOf } from "@/lib/weather-ui";

/** This hour's sun and weather as light over the table (SPEC-hakuba-table T7). */

export type Sun = { azimuthDeg: number; altitudeDeg: number };

const HOUR_MS = 3_600_000;
const SKEW_MS = 60_000;

/**
 * The sun now; null when the data has no such hour. The API gives it for the middle of each
 * hour (services/api `sun_at`), so a curve through the three nearest hours says where it is in
 * between, and in the first half hour, which has none before it. Against the almanac on 23
 * December it is at most 0.3° off in height and 0.5° in direction; in May, in that first half
 * hour, 1.1° and 5°.
 */
export function sunNow(hours: HourForecast[], now: Date): Sun | null {
  const t = now.getTime();
  let i = hours.findIndex((h) => {
    const at = Date.parse(h.at);
    return at <= t && t < at + HOUR_MS;
  });
  // a device clock slightly behind the server's top of the hour would otherwise drop the sun for a minute
  if (i < 0 && hours.length > 0) {
    const firstAt = Date.parse(hours[0].at);
    if (firstAt - t > 0 && firstAt - t < SKEW_MS) i = 0;
  }
  if (i < 0) return null;
  if (hours.length < 3) return hours[i].sun;
  const first = Math.min(hours.length - 3, Math.max(0, i - 1));
  const near = hours.slice(first, first + 3).map((h) => h.sun);
  const x = (t - Date.parse(hours[first].at)) / HOUR_MS - 0.5;
  const curve = ([a, b, c]: number[]) =>
    (a * (x - 1) * (x - 2)) / 2 - b * x * (x - 2) + (c * x * (x - 1)) / 2;
  // counted on from the first, so that north is no jump
  const turned = near.map(
    (s) =>
      near[0].azimuthDeg +
      ((s.azimuthDeg - near[0].azimuthDeg + 540) % 360) -
      180,
  );
  return {
    azimuthDeg: (curve(turned) + 360) % 360,
    altitudeDeg: curve(near.map((s) => s.altitudeDeg)),
  };
}

/** A step from one place of the sun towards another, the short way round. */
export const sunTowards = (from: Sun, to: Sun, f: number): Sun => {
  const turn = ((to.azimuthDeg - from.azimuthDeg + 540) % 360) - 180;
  return {
    azimuthDeg: (from.azimuthDeg + turn * f + 360) % 360,
    altitudeDeg: from.altitudeDeg + (to.altitudeDeg - from.altitudeDeg) * f,
  };
};

export type KeyLight = {
  /** towards the light, in the block's axes (v is south) with its 1.5 times taller heights */
  key: readonly [number, number, number];
  /** the same over the true heights, for the shadows */
  ground: { east: number; north: number; rise: number };
  tint: readonly [number, number, number];
  /** 0 by day, 1 once the sun is 6° under the horizon */
  night: number;
};

/** T6's lamp: out of the south-west, over the ridge. */
const LAMP = [-0.62, 0.5, 0.42] as const;
const LAMP_TINT = [1, 0.79, 0.53] as const;
/** How much of red, green and blue one thickness of clear air takes out (Rayleigh, some dust). */
const TAKEN = [0.075, 0.13, 0.27] as const;
const NIGHT = [0.34, 0.46, 0.78] as const;
/** Lower than this every slope but one is in shadow, and the model says nothing. */
const LOWEST_DEG = 4;
const TALLER = 1.5;

const mix = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  f: number,
) => a.map((x, i) => x + (b[i] - x) * f) as [number, number, number];
/**
 * Sunlight after its way through the air: white overhead, red at the horizon, where the way is
 * 38 times as long (Kasten and Young, 1989). Its brightest colour is 1: how strong the light is
 * is the table's own.
 */
export function sunColour(altitudeDeg: number): [number, number, number] {
  const a = Math.max(0, altitudeDeg);
  const air =
    1 / (Math.sin((a * Math.PI) / 180) + 0.505_72 * (a + 6.079_95) ** -1.6364);
  const [r, g, b] = TAKEN.map((k) => Math.exp(-k * air));
  return [1, g / r, b / r];
}
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function keyLight(sun: Sun | null): KeyLight {
  const [x, y, z] = LAMP;
  const flat = Math.hypot(x, y);
  const lamp = {
    key: LAMP,
    ground: { east: x / flat, north: -y / flat, rise: z / flat / TALLER },
  };
  if (!sun) return { ...lamp, tint: LAMP_TINT, night: 0 };
  // at night the lamp again, cold: where the moon is, the data does not say
  if (sun.altitudeDeg <= -6) return { ...lamp, tint: NIGHT, night: 1 };
  const night = clamp(-sun.altitudeDeg / 6);
  const turn = (sun.azimuthDeg * Math.PI) / 180;
  const rise = Math.tan(
    (Math.max(LOWEST_DEG, sun.altitudeDeg) * Math.PI) / 180,
  );
  const [east, north] = [Math.sin(turn), Math.cos(turn)];
  return {
    key: [east, -north, rise * TALLER],
    ground: { east, north, rise },
    tint: mix(sunColour(sun.altitudeDeg), NIGHT, night),
    night,
  };
}

/** The share of the valley under cloud, 0 to 1; half of it for a partly cloudy resort. */
export function cloudShare(weather: ResortWeather[]): number {
  const known = weather.filter((w) => w.weatherCode != null);
  if (known.length === 0) return 0;
  const cover: Record<WeatherKind, number> = {
    clear: 0,
    "partly-cloudy": 0.5,
    cloudy: 1,
    rain: 1,
    snow: 1,
  };
  return (
    known.reduce((sum, w) => sum + cover[weatherKindOf(w.weatherCode)], 0) /
    known.length
  );
}

const CALM_MS = 0.5;
export type Wind = {
  /** the way it blows to, as long as 1, and its speed */
  east: number;
  north: number;
  speedMs: number;
};

/** Whether anybody says how the air moves there; a calm needs no direction. */
export const windKnown = (w: ResortWeather | undefined): boolean =>
  w?.windSpeedMs != null && (w.windDirDeg != null || w.windSpeedMs < CALM_MS);

/** What moves over a resort this hour; the API's direction is where the wind comes from. */
export function airOver(w: ResortWeather | undefined): {
  wind: Wind | null;
  falls: "snow" | "rain" | null;
} {
  if (!w) return { wind: null, falls: null };
  const kind = weatherKindOf(w.weatherCode);
  const from = ((w.windDirDeg ?? 0) * Math.PI) / 180;
  return {
    wind:
      w.windSpeedMs != null && w.windDirDeg != null && w.windSpeedMs >= CALM_MS
        ? {
            east: -Math.sin(from),
            north: -Math.cos(from),
            speedMs: w.windSpeedMs,
          }
        : null,
    falls: kind === "snow" || kind === "rain" ? kind : null,
  };
}
