import type { ResortWeather } from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";
import { type WeatherKind, weatherKindOf } from "@/lib/weather-ui";

/** The valley in one line (SPEC-hakuba-table T7): sums and extremes of what the API sends. */
export type ValleyNow = {
  /** the weather most resorts have; null without a report */
  kind: WeatherKind | null;
  summitC: { low: number; high: number } | null;
  windMs: { low: number; high: number } | null;
  lifts: { open: number; total: number; resorts: number } | null;
  /** the most of any resort */
  newSnowCm: number | null;
};

const range = (values: (number | null | undefined)[]) => {
  const known = values.filter((v) => v != null);
  return known.length
    ? { low: Math.min(...known), high: Math.max(...known) }
    : null;
};

export function valleyNow(
  weather: ResortWeather[],
  snow: ResortSnow[],
): ValleyNow {
  const count = new Map<WeatherKind, number>();
  for (const { weatherCode } of weather) {
    if (weatherCode == null) continue;
    const kind = weatherKindOf(weatherCode);
    count.set(kind, (count.get(kind) ?? 0) + 1);
  }
  const lifts = snow.flatMap((s) =>
    s.lifts && s.lifts.total > 0 ? [s.lifts] : [],
  );
  return {
    kind: [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    summitC: range(snow.map((s) => s.temperatureC)),
    windMs: range(weather.map((w) => w.windSpeedMs)),
    lifts: lifts.length
      ? {
          open: lifts.reduce((sum, l) => sum + l.open, 0),
          total: lifts.reduce((sum, l) => sum + l.total, 0),
          resorts: lifts.length,
        }
      : null,
    newSnowCm: range(snow.map((s) => s.newSnowCm))?.high ?? null,
  };
}

/** "3" or "0–3": one number when the ends round to the same. */
export const span = ({ low, high }: { low: number; high: number }): string => {
  const [a, b] = [low, high].map((n) =>
    String(Math.round(n) || 0).replace("-", "−"),
  );
  return a === b ? a : `${a}…${b}`;
};
