import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import type { LitResort } from "@/components/map/TableLight";
import {
  type JapanResort,
  type JapanSnow,
  japanForecastQuery,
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
import { depthText, frameOf, JAPAN_PREFIX, runsOpenOf } from "@/lib/japan";
import { type Region, uphill } from "@/lib/region";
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
};

const NO_LINES: SkiLineFeature[] = [];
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
 * ground is there. The sun is the forecast's; it has no wind direction, so no wind is drawn.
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
  const forecast = useQuery({
    ...japanForecastQuery(id ?? ""),
    enabled: resort !== undefined,
  }).data;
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
  const depths = useMemo(
    () =>
      new Map(
        here.flatMap((r): [string, Report][] => {
          const cm =
            reports.get(r.id)?.spots.flatMap((s) => s.depthCm ?? []) ?? [];
          // of several areas the lowest: every one of them has that much
          return cm.length && snow?.asOf
            ? [
                [
                  `${JAPAN_PREFIX}${r.id}`,
                  {
                    asOf: snow.asOf,
                    newSnowCm: null,
                    reportedDepthCm: Math.min(...cm),
                  },
                ],
              ]
            : [];
        }),
      ),
    [here, reports, snow?.asOf],
  );
  const hour = forecast?.hours.find((h) => {
    const at = Date.parse(h.at);
    return at <= now.getTime() && now.getTime() < at + 3_600_000;
  });
  const open = id ? runsOpenOf(reports.get(id)) : null;
  const weather = useMemo(
    () =>
      id && (hour || open)
        ? [
            {
              resortId: `${JAPAN_PREFIX}${id}`,
              weatherCode: hour?.weatherCode ?? null,
              windSpeedMs: hour?.windMs ?? null,
              windDirDeg: null,
              isOpen: open === null ? null : open !== "closed",
            } as ResortWeather,
          ]
        : [],
    [id, hour, open],
  );
  const hours = forecast?.hours.filter((h) => h.sun) ?? [];
  const table =
    resort && ground.data && region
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
        }
      : null;
  return { table, failed: ground.isError };
}
