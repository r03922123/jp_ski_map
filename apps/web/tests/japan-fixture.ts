import type { JapanForecast, JapanResort, JapanSnow } from "@/lib/api";

const hokkaido = { code: "JP-01", name: { en: "Hokkaido", ja: "北海道" } };
export const niseko: JapanResort = {
  id: "niseko-united",
  name: { en: "Niseko United", ja: "ニセコユナイテッド" },
  prefecture: hokkaido,
  coord: { lat: 42.85835, lng: 140.70201 },
  coordSource: "openskimap:x",
  bounds: { south: 42.844, west: 140.645, north: 42.892, east: 140.702 },
  website: "https://www.niseko.ne.jp/",
  baseElevationM: 257,
  topElevationM: 1186,
  lifts: { chair_lift: 20, gondola: 6 },
  runs: 195,
  runKm: { easy: 32.9, intermediate: 18.7, advanced: 14.3, expert: 1.9 },
  spots: [
    { id: "31603", name: { en: "Annupuri", ja: "アンヌプリ" } },
    { id: "31605", name: { en: "Grand Hirafu", ja: "グラン・ヒラフ" } },
  ],
  openskimapId: "o1",
  flags: [],
};
/** Weathernews doesn't list it, and nothing of it is mapped. */
export const unlisted: JapanResort = {
  ...niseko,
  id: "makino-kogen",
  name: { en: "Makino Kogen", ja: "マキノ高原" },
  prefecture: { code: "JP-25", name: { en: "Shiga", ja: "滋賀県" } },
  coord: { lat: 35.48, lng: 136.02 },
  bounds: null,
  website: null,
  baseElevationM: null,
  topElevationM: null,
  lifts: {},
  runs: 0,
  runKm: {},
  spots: [],
};
/** Indoors: the builder found no slope at its place. */
export const indoor: JapanResort = {
  ...unlisted,
  id: "sayama-ski-area",
  name: { en: "Sayama Ski Area", ja: "狭山スキー場" },
  flags: ["no_terrain"],
};
export const japanSnow: JapanSnow = {
  source: "Reported depth (Weathernews)",
  asOf: "2026-12-29T16:30:00+09:00",
  resorts: [
    {
      resortId: "niseko-united",
      spots: [
        { spotId: "31603", status: "partly_open", depthCm: 150 },
        { spotId: "31605", status: "open", depthCm: 270 },
      ],
    },
  ],
};
const at = "2026-12-29T20:00:00+09:00";
const part = {
  snowCm: 9,
  source: "Weathernews forecast",
  asOf: at,
  estimates: [{ source: "Weathernews forecast", snowCm: 9, asOf: at }],
};
export const japanForecast = {
  resortId: "niseko-united",
  days: [30, 31].map((d) => ({
    date: `2026-12-${d}`,
    overnight: {
      ...part,
      start: `2026-12-${d - 1}T16:00:00+09:00`,
      end: `2026-12-${d}T06:00:00+09:00`,
    },
    daytime: {
      ...part,
      start: `2026-12-${d}T06:00:00+09:00`,
      end: `2026-12-${d}T16:00:00+09:00`,
    },
    flags: [],
  })),
  hours: [
    {
      at,
      tempC: -13,
      snowCm: 0.8,
      windMs: 5,
      weatherCode: 200,
      sun: { azimuthDeg: 281, altitudeDeg: -46 },
    },
  ],
  hoursSource: "Weathernews forecast",
  hoursAsOf: at,
  profileForecast: null,
  newSnow: { snowCm: 17.3, source: "Open-Meteo model estimate", asOf: at },
  pastDays: [
    { date: "2026-12-26", snowCm: 4 },
    { date: "2026-12-27", snowCm: 0 },
    { date: "2026-12-28", snowCm: 22.4 },
  ],
  pastSource: "Open-Meteo model estimate",
  pastAsOf: at,
  wind: { speedMs: 5, fromDeg: 270, source: "Weathernews forecast", asOf: at },
  baseTemp: { tempC: -8, source: "Weathernews forecast", asOf: at },
  waiting: false,
} as unknown as JapanForecast;
