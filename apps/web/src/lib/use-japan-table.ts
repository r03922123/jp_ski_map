import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import type { LitResort } from "@/components/map/TableLight";
import {
  type HourForecast,
  type JapanResort,
  type JapanSnow,
  japanForecastQuery,
  type ResortSkiDays,
  type ResortWeather,
} from "@/lib/api";
import {
  type Block,
  fromBlock,
  type Ground,
  groundQuery,
  inBlock,
} from "@/lib/block";
import type { Locale } from "@/lib/i18n";
import {
  depthText,
  frameOf,
  JAPAN_PREFIX,
  type RunsOpen,
  runsOpenOf,
} from "@/lib/japan";
import { openLight, snowRecord, weatherRecord } from "@/lib/japan-snow";
import type { LiftLight } from "@/lib/projection";
import { type Region, uphill } from "@/lib/region";
import type { ResortSnow } from "@/lib/snow-contract";
import { type Spot, TABLE_BEARING } from "@/lib/table";
import { heightAt } from "@/lib/table-light/heights";
import { type Sun, sunNow } from "@/lib/table-light/now";
import { useNow } from "@/lib/use-now";

/** A resort's name on the model. */
export type BlockLabel = {
  id: string;
  name: string;
  /** "120" or "120–150" cm; null when none is reported */
  depth: string | null;
  open: RunsOpen | null;
  at: { lat: number; lng: number };
};
type Report = {
  asOf: string;
  newSnowCm: number | null;
  reportedDepthCm: number | null;
};

/** Another resort's block on the table, and what is known there this hour. */
export type JapanTable = {
  id: string;
  ground: Ground;
  /** printed on the table's edge */
  name: string;
  region: Region;
  labels: BlockLabel[];
  lines: SkiLineFeature[];
  resorts: LitResort[];
  snow: Map<string, Report>;
  weather: ResortWeather[];
  sun: Sun | null;
  sunHours: Sun[];
  /** the resort's hours to come, which the sunlight can be set to */
  hours: HourForecast[];
  hoursSource: string | null;
  hoursAsOf: string | null;
  /** the resort's snow and temperature, in the record Hakuba's have */
  record: ResortSnow;
  /** its ski days, for the snow to come */
  days: ResortSkiDays[];
  /** how much of each resort on the block is open, and who says so */
  lights: Map<string, LiftLight>;
  openSource: { source: string; at: string } | null;
  /** the forecast hasn't answered yet */
  waiting: boolean;
};

const NO_LINES: SkiLineFeature[] = [];
const NO_DAYS: ResortSkiDays[] = [];
const inside = (block: Block, lng: number, lat: number) =>
  inBlock(block, [lng, lat]).every((v) => v > 0 && v < 1);

/** The runs and lifts that lie on the block whole: a line off its edge would hang in the dark. */
export const linesOn = (block: Block, lines: SkiLineFeature[]) =>
  lines.filter(({ geometry }) =>
    (geometry.type === "LineString"
      ? geometry.coordinates
      : geometry.coordinates[0]
    ).every(([lng, lat]) => inside(block, lng, lat)),
  );

/** The resort lies in the middle: on a phone the outermost ground may leave the view. */
/** A small block is a mountain of its own, whole in the view. */
const MAX_ZOOM = 16.5;
const ACROSS = [0.12, 0.3, 0.5, 0.7, 0.88];
/** The resort's mountain for the tilted camera, seen from below its runs. */
export function regionOn(
  id: string,
  { block, heights }: Ground,
  bounds: Region["bounds"],
  own: SkiLineFeature[],
): Region {
  const spots = ACROSS.flatMap((u) =>
    ACROSS.map((v): Spot => {
      const [lng, lat] = fromBlock(block, u, v);
      return [lng, lat, heightAt(heights, u, v)];
    }),
  );
  return {
    resortId: id,
    spots,
    bounds,
    bearing: uphill(own) ?? TABLE_BEARING,
    maxZoom: MAX_ZOOM,
  };
}

/**
 * The 3D table of a resort outside the valley (SPEC-japan-resorts "In 3D"); null until its
 * ground is there. Its sun and weather are its forecast's; wind is drawn where Weathernews
 * gives a direction.
 */
export function useJapanTable({
  id,
  resorts,
  snow,
  lines,
  linesWaiting,
  locale,
}: {
  /** the resort on the table, or null for the valley */
  id: string | null;
  resorts: JapanResort[] | undefined;
  snow: JapanSnow | undefined;
  lines: SkiLineFeature[];
  /** no answer yet: the camera turns to the runs once, so it waits for them */
  linesWaiting: boolean;
  locale: Locale;
}): { table: JapanTable | null; failed: boolean } {
  const resort = resorts?.find((r) => r.id === id);
  const ground = useQuery({
    ...groundQuery(id ?? ""),
    enabled: resort !== undefined,
  });
  const asked = useQuery({
    ...japanForecastQuery(id ?? ""),
    enabled: resort !== undefined,
  });
  const forecast = asked.data;
  const now = useNow(60_000);

  const block = ground.data?.block;
  const drawn = useMemo(
    () => (block ? linesOn(block, lines) : NO_LINES),
    [block, lines],
  );
  const region = useMemo(
    () =>
      resort && ground.data && !linesWaiting
        ? regionOn(
            resort.id,
            ground.data,
            frameOf(resort),
            drawn.filter((f) => f.properties.resortId === resort.id),
          )
        : null,
    [resort, ground.data, linesWaiting, drawn],
  );
  const here = useMemo(
    () =>
      block
        ? (resorts ?? []).filter((r) => inside(block, r.coord.lng, r.coord.lat))
        : [],
    [block, resorts],
  );
  const reports = useMemo(
    () => new Map(snow?.resorts.map((r) => [r.resortId, r])),
    [snow],
  );
  const labels = useMemo(
    () =>
      here.map((r) => ({
        id: r.id,
        name: r.name[locale],
        depth: depthText(reports.get(r.id)),
        open: runsOpenOf(reports.get(r.id)),
        at: r.coord,
      })),
    [here, reports, locale],
  );
  const lit = useMemo(
    () =>
      here.map((r) => ({
        id: `${JAPAN_PREFIX}${r.id}`,
        accessPoints: [{ coord: r.coord }],
      })),
    [here],
  );
  // its first hour that isn't over: this page's clock can be a little behind the forecast's
  const hour = forecast?.hours.find(
    (h) => now.getTime() < Date.parse(h.at) + 3_600_000,
  );
  const record = useMemo(
    () => (resort ? snowRecord(resort, snow, forecast, hour ?? null) : null),
    [resort, snow, forecast, hour],
  );
  const depths = useMemo(
    () =>
      new Map(
        here.flatMap((r): [string, Report][] => {
          const cm =
            reports.get(r.id)?.spots.flatMap((s) => s.depthCm ?? []) ?? [];
          // of several areas the lowest: every one of them has that much
          // only the open resort's forecast is asked for
          const newSnowCm = r.id === id ? (record?.newSnowCm ?? null) : null;
          if (!snow?.asOf && newSnowCm === null) return [];
          return [
            [
              `${JAPAN_PREFIX}${r.id}`,
              {
                asOf: snow?.asOf ?? record?.newSnowAsOf ?? "",
                newSnowCm,
                reportedDepthCm: cm.length ? Math.min(...cm) : null,
              },
            ],
          ];
        }),
      ),
    [here, reports, snow?.asOf, id, record],
  );
  const weather = useMemo(() => {
    const here = resort && weatherRecord(resort, snow, forecast);
    if (!here) return [];
    // the page may have been open since an earlier hour: the wind's direction and
    // the base's temperature were that hour's
    const turned = hour !== undefined && hour.at !== forecast?.hours[0]?.at;
    return [
      {
        ...here,
        weatherCode: hour?.weatherCode ?? null,
        summitTempC: hour?.tempC ?? null,
        baseTempC: hour && !turned ? here.baseTempC : null,
        windSpeedMs: hour?.windMs ?? null,
        windDirDeg: hour && !turned ? here.windDirDeg : null,
      },
    ];
  }, [resort, snow, forecast, hour]);
  const lights = useMemo(
    () => new Map(here.map((r) => [r.id, openLight(reports.get(r.id))])),
    [here, reports],
  );
  const days = useMemo(() => (forecast ? [forecast] : NO_DAYS), [forecast]);
  const hours = useMemo(
    () => forecast?.hours.filter((h) => h.sun) ?? [],
    [forecast],
  );
  const table =
    resort && ground.data && region && record
      ? {
          id: resort.id,
          ground: ground.data,
          name: resort.name.en,
          region,
          labels,
          lines: drawn,
          resorts: lit,
          snow: depths,
          weather,
          sun: sunNow(hours, now),
          sunHours: hours.map((h) => h.sun),
          hours,
          hoursSource: forecast?.hoursSource ?? null,
          hoursAsOf: forecast?.hoursAsOf ?? null,
          record,
          days,
          lights,
          openSource: snow ? { source: snow.source, at: snow.asOf } : null,
          waiting: asked.isPending,
        }
      : null;
  // offline its second try waits for the connection, and nobody should with it
  const failed = ground.isError || (ground.isPaused && ground.failureCount > 0);
  return { table, failed };
}
