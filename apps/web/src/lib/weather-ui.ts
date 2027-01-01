/** Helpers for weather codes, and English snow quality. */

export type WeatherKind =
  | "clear"
  | "partly-cloudy"
  | "cloudy"
  | "rain"
  | "snow";

/**
 * The codes of Weathernews' short-range forecast (SRF) that its hundreds don't explain: 500 clear,
 * 550 extreme heat, 600 thin clouds, 650 light rain, 850 heavy rain or storm, 950 heavy snow.
 * 100, 200, 300, 400 and 430 (sleet, shown as snow) are the rest of that table:
 * https://wxtech.weathernews.com/products/data/api/en/table/wxcode-forecast/
 * Open-Meteo's codes are mapped to 100-400 by the API (services/api ski_day.py).
 */
const SRF: Record<number, WeatherKind> = {
  500: "clear",
  550: "clear",
  600: "partly-cloudy",
  650: "rain",
  850: "rain",
  950: "snow",
};

export function weatherKindOf(code: number | null | undefined): WeatherKind {
  if (code == null) return "cloudy";
  if (code in SRF) return SRF[code];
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
