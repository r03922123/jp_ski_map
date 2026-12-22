import type { ResortSnow } from "@/lib/api";

/** What /api/snow/resorts answers for a resort with no report: the model's estimate. */
export const modelSnow = (over: Partial<ResortSnow> = {}): ResortSnow => ({
  resortId: "happo-one",
  baseDepthCm: 41,
  summitDepthCm: 299,
  newSnowCm: 45.6,
  temperatureC: -7,
  elevationM: 1837,
  source: "Open-Meteo model estimate",
  asOf: "2026-01-12T07:00:00+09:00",
  depthSource: "model",
  reportedDepthCm: null,
  reportedDepthAt: null,
  newSnowAsOf: "2026-01-12T07:00:00+09:00",
  newSnowSource: "Open-Meteo model estimate",
  temperatureSource: "Weathernews forecast",
  temperatureAsOf: "2026-01-12T07:00:00+09:00",
  ...over,
});

/** The same resort once it reports: 70 cm at Kurobishi, as on 2026-12-22. */
export const reportedSnow = (over: Partial<ResortSnow> = {}): ResortSnow =>
  modelSnow({
    baseDepthCm: null,
    summitDepthCm: null,
    source: "Reported by the resort (hakubavalley.com)",
    asOf: "2026-01-12T06:05:00+09:00",
    depthSource: "reported",
    reportedDepthCm: 70,
    reportedDepthAt: "黒菱",
    ...over,
  });
