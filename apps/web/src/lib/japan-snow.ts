import type {
  HourForecast,
  JapanForecast,
  JapanResort,
  JapanSnow,
  ResortReport,
  ResortWeather,
} from "@/lib/api";
import { canSki, JAPAN_PREFIX, runsOpenOf } from "@/lib/japan";
import type { LiftLight } from "@/lib/projection";
import type { ResortSnow } from "@/lib/snow-contract";

/**
 * A resort outside the valley in the records Hakuba's ten have, so that the same components show
 * both (SPEC-japan-resorts). What nobody gives for these resorts stays null: lifts running, a
 * reported new snow, the surface.
 */

const depths = (report: ResortReport | undefined) =>
  report?.spots.flatMap((s) => s.depthCm ?? []) ?? [];

export function snowRecord(
  resort: JapanResort,
  snow: JapanSnow | undefined,
  forecast: JapanForecast | undefined,
  /** the hour its temperature is of; null when the forecast hasn't got it */
  hour: HourForecast | null = forecast?.hours[0] ?? null,
): ResortSnow {
  const cm = depths(snow?.resorts.find((r) => r.resortId === resort.id));
  const known = snow !== undefined && cm.length > 0;
  const fresh = forecast?.newSnow;
  return {
    resortId: `${JAPAN_PREFIX}${resort.id}`,
    baseDepthCm: null,
    summitDepthCm: null,
    // of several areas the lowest: every one of them has that much
    reportedDepthCm: known ? Math.min(...cm) : null,
    reportedDepthAt: null,
    depthSource: known ? "reported" : null,
    source: known ? snow.source : "No depth data",
    asOf: snow?.asOf ?? "",
    newSnowCm: fresh?.snowCm ?? null,
    newSnowSource: fresh?.source ?? "",
    newSnowAsOf: fresh?.asOf ?? "",
    temperatureC: hour?.tempC ?? null,
    temperatureSource: forecast?.hoursSource ?? "",
    temperatureAsOf: forecast?.hoursAsOf ?? "",
    elevationM: resort.topElevationM,
    lifts: null,
  };
}

/** This hour's weather there; null while neither the reports nor the forecast say anything. */
export function weatherRecord(
  resort: JapanResort,
  snow: JapanSnow | undefined,
  forecast: JapanForecast | undefined,
): ResortWeather | null {
  const status = runsOpenOf(
    snow?.resorts.find((r) => r.resortId === resort.id),
  );
  const hour = forecast?.hours[0];
  if (!status && !hour) return null;
  const { wind, baseTemp } = forecast ?? {};
  return {
    resortId: `${JAPAN_PREFIX}${resort.id}`,
    asOf: forecast?.hoursAsOf ?? snow?.asOf ?? "",
    isOpen: canSki(status),
    statusText: null,
    snowDepthCm: null,
    snowQuality: null,
    headline: null,
    summitTempC: hour?.tempC ?? null,
    // under the summit's source and time: another forecast's would be passed off as that one's
    baseTempC:
      baseTemp && baseTemp.source === forecast?.hoursSource
        ? baseTemp.tempC
        : null,
    windSpeedMs: hour?.windMs ?? null,
    windDirDeg:
      wind && wind.source === forecast?.hoursSource ? wind.fromDeg : null,
    snowfallNext24HCm: null,
    weatherCode: hour?.weatherCode ?? null,
  };
}

/** How much of a resort is open, as a light on its lifts: Weathernews' word, not a count. */
export function openLight(report: ResortReport | undefined): LiftLight {
  const status = runsOpenOf(report);
  if (status === null) return "unknown";
  if (status === "open") return "all";
  return canSki(status) ? "some" : "none";
}

/** The model's snow of the days before today, for the history's bars. */
export type PastEstimates = {
  days: { date: string; cm: number | null }[];
  source: string;
  asOf: string;
};
export const pastEstimates = (
  forecast: JapanForecast | undefined,
): PastEstimates | null =>
  forecast?.pastSource && forecast.pastAsOf
    ? {
        days: forecast.pastDays.map(({ date, snowCm }) => ({
          date,
          cm: snowCm,
        })),
        source: forecast.pastSource,
        asOf: forecast.pastAsOf,
      }
    : null;
