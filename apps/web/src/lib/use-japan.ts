import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import {
  type Bbox,
  japanForecastQuery,
  japanLinesQuery,
  japanResortsQuery,
  japanSnowQuery,
} from "@/lib/api";
import { type Block, blocksQuery } from "@/lib/block";
import type { Locale } from "@/lib/i18n";
import {
  FAR_ZOOM,
  hasTerrain,
  japanDots,
  japanIdOf,
  prefecturesIn,
  type ResortDot,
} from "@/lib/japan";
import { blocksIn, RELIEF_ZOOM } from "@/lib/japan-relief";

/** How long the pointer or the keyboard stays on a resort before its forecast is asked for. */
const DWELL_MS = 200;

/** Asks for the forecast of the resort somebody is about to open, by its place id ("jp:…"); null
 * when they went on. One at a time: the free sources behind it are few. */
export function useForecastAhead(): (placeId: string | null) => void {
  const client = useQueryClient();
  const timer = useRef(0);
  const last = useRef<string | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return useCallback(
    (placeId) => {
      if (placeId === last.current) return;
      last.current = placeId;
      window.clearTimeout(timer.current);
      const id = placeId && japanIdOf(placeId);
      if (id) {
        const own = client
          .getQueryData(japanResortsQuery.queryKey)
          ?.find((r) => r.id === id);
        if (own && !hasTerrain(own)) return;
        timer.current = window.setTimeout(
          () =>
            void client.prefetchQuery({
              ...japanForecastQuery(id),
              retry: false,
            }),
          DWELL_MS,
        );
      }
    },
    [client],
  );
}

const NO_LINES: SkiLineFeature[] = [];

/** What MapView draws of the resorts outside the valley. */
export type JapanOnMap = {
  dots: ResortDot[];
  lines: SkiLineFeature[];
  /** whose slopes are shaded */
  relief: Block[];
};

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
  const own = resorts?.find((r) => r.id === (opened ?? onTable));
  // with the card, not after it: from a link the card waits for the catalogue
  useQuery({
    ...japanForecastQuery(opened ?? ""),
    enabled: opened !== null && (own === undefined || hasTerrain(own)),
    notifyOnChangeProps: [],
  });
  const far = on && view !== null && view.zoom < FAR_ZOOM;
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
  const blocks = useQuery({
    ...blocksQuery,
    enabled: on && view !== null && view.zoom >= RELIEF_ZOOM,
  }).data;
  const relief = useMemo(
    () => (on && blocks ? blocksIn(blocks.values(), view) : []),
    [on, blocks, view],
  );
  const onMap = useMemo<JapanOnMap | null>(
    () => (on ? { dots, lines, relief } : null),
    [on, dots, lines, relief],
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
