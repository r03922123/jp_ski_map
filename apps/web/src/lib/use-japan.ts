import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import {
  type Bbox,
  japanLinesQuery,
  japanResortsQuery,
  japanSnowQuery,
  type Resort,
  type ResortSnow,
  type ResortWeather,
} from "@/lib/api";
import type { Locale } from "@/lib/i18n";
import {
  FAR_ZOOM,
  japanDots,
  prefecturesIn,
  type ResortDot,
  valleyDots,
} from "@/lib/japan";

const NO_LINES: SkiLineFeature[] = [];
const NO_WEATHER: ResortWeather[] = [];

/** What MapView draws of the resorts outside the valley. */
export type JapanOnMap = { dots: ResortDot[]; lines: SkiLineFeature[] };

/**
 * The resorts of all Japan for the flat map (SPEC-japan-resorts): their dots, and the runs and
 * lifts of the prefectures in view. The 3D table is the valley's alone, so nothing loads on it.
 */
export function useJapan({
  on,
  view,
  opened,
  valley,
  valleySnow,
  valleyWeather = NO_WEATHER,
  locale,
}: {
  /** the flat map is up */
  on: boolean;
  view: { bbox: Bbox; zoom: number } | null;
  /** the resort whose card is open: its lines are wanted before the map gets there */
  opened: string | null;
  valley: Resort[] | undefined;
  valleySnow: Map<string, ResortSnow>;
  valleyWeather?: ResortWeather[];
  locale: Locale;
}) {
  const wanted = on || opened !== null;
  const resorts = useQuery({ ...japanResortsQuery, enabled: wanted }).data;
  const snow = useQuery({ ...japanSnowQuery, enabled: wanted });
  const far = on && view !== null && view.zoom < FAR_ZOOM;
  const own = resorts?.find((r) => r.id === opened);
  const codes = [
    ...new Set([
      ...(on ? prefecturesIn(resorts ?? [], view) : []),
      ...(own?.bounds ? [own.prefecture.code] : []),
    ]),
  ].sort();
  const lines = useQueries({
    queries: codes.map((code) => japanLinesQuery(code)),
    combine: joined,
  });
  const dots = useMemo(
    () => [
      ...japanDots(resorts ?? [], snow.data, locale),
      ...(far
        ? valleyDots(valley ?? [], valleySnow, valleyWeather, locale)
        : []),
    ],
    [resorts, snow.data, locale, far, valley, valleySnow, valleyWeather],
  );
  const onMap = useMemo<JapanOnMap | null>(
    () => (on ? { dots, lines } : null),
    [on, dots, lines],
  );
  return { resorts, snow, lines, far, onMap };
}

/** One list of lines, the same one until an answer changes (`combine` keeps it). */
function joined(
  answers: { data?: { features: SkiLineFeature[] } }[],
): SkiLineFeature[] {
  const all = answers.flatMap((a) => a.data?.features ?? []);
  return all.length > 0 ? all : NO_LINES;
}
