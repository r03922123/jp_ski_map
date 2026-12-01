/** Helpers for Weathernews WX codes, English snow quality, and RPG-style snow gauges. */

export type WeatherKind =
  | "clear"
  | "partly-cloudy"
  | "cloudy"
  | "rain"
  | "snow";

export function weatherKindOf(code: number | null | undefined): WeatherKind {
  if (code == null) return "cloudy";
  if (code >= 400 && code < 500) return "snow";
  if (code >= 300 && code < 400) return "rain";
  if (code >= 200 && code < 300) return "cloudy";
  if (code === 100) return "clear";
  if (code > 100 && code < 200) return "partly-cloudy";
  return "cloudy";
}

const SNOW_QUALITY_EN: [string, string][] = [
  ["パウダー", "Powder"],
  ["新雪", "Fresh"],
  ["圧雪", "Groomed"],
  ["湿雪", "Wet"],
  ["重い雪", "Wet"],
  ["ザラメ", "Corn"],
  ["アイス", "Icy"],
  ["硬", "Icy"],
  ["人工", "Machine"],
];

export function snowQualityLabel(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  for (const [ja, en] of SNOW_QUALITY_EN) {
    if (trimmed.includes(ja)) return en;
  }
  return trimmed;
}

/** 0..4 segmented gauge bars for snow depth (cm). */
export function snowMeterBars(cm: number | null | undefined): number {
  if (cm == null || cm <= 0) return 0;
  if (cm >= 150) return 4;
  if (cm >= 100) return 3;
  if (cm >= 50) return 2;
  return 1;
}
