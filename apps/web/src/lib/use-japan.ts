import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import {
  type Bbox,
  japanLinesQuery,
  japanResortsQuery,
  japanSnowQuery,
} from "@/lib/api";
import type { Locale } from "@/lib/i18n";
import {
  FAR_ZOOM,
  japanDots,
  prefecturesIn,
  type ResortDot,
} from "@/lib/japan";

const NO_LINES: SkiLineFeature[] = [];

/** What MapView draws of the resorts outside the valley. */
export type JapanOnMap = { dots: ResortDot[]; lines: SkiLineFeature[] };

/**
 * The resorts of all Japan for the flat map (SPEC-japan-resorts): their dots, and the runs and
 * lifts of the prefectures in view. On the 3D table only one of them is wanted at a time.
 */
export function useJapan({
  on,
  view,
  opened,
  onTable = null,
  locale,
}: {
  /** the flat map is up */
  on: boolean;
  view: { bbox: Bbox; zoom: number } | null;
  /** the resort whose card is open: its lines are wanted before the map gets there */
  opened: string | null;
  /** the resort whose block is on the 3D table */
  onTable?: string | null;
  locale: Locale;
}) {
  const wanted = on || opened !== null || onTable !== null;
  const resorts = useQuery({ ...japanResortsQuery, enabled: wanted }).data;
  const snow = useQuery({ ...japanSnowQuery, enabled: wanted });
  const far = on && view !== null && view.zoom < FAR_ZOOM;
  const own = resorts?.find((r) => r.id === (opened ?? onTable));
  const codes = [
    ...new Set([
      ...(on ? prefecturesIn(resorts ?? [], view) : []),
      ...(own?.bounds ? [own.prefecture.code] : []),
    ]),
  ].sort();
  const { lines, waiting } = useQueries({
    queries: codes.map((code) => japanLinesQuery(code)),
    combine: joined,
  });
  const dots = useMemo(
    () => japanDots(resorts ?? [], snow.data, locale),
    [resorts, snow.data, locale],
  );
  const onMap = useMemo<JapanOnMap | null>(
    () => (on ? { dots, lines } : null),
    [on, dots, lines],
  );
  return { resorts, snow, lines, linesWaiting: waiting, far, onMap };
}

/** One list of lines, the same one until an answer changes (`combine` keeps it). */
function joined(
  answers: { data?: { features: SkiLineFeature[] }; isPending: boolean }[],
) {
  const all = answers.flatMap((a) => a.data?.features ?? []);
  return {
    lines: all.length > 0 ? all : NO_LINES,
    waiting: answers.some((a) => a.isPending),
  };
}
