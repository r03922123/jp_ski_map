"use client";

import { useMemo } from "react";
import {
  busesOnTable,
  clockOf,
  hakubaClock,
  nextRun,
  roadsOf,
} from "@/lib/bus-runs";
import { useI18n } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { type BusFeature, useLiveBusRuns } from "./live";
import { toSheet } from "./project";
import { parchmentWords } from "./strings";
import { type Frame, toScreen, type View } from "./view";

/**
 * Where the timetable puts the day's buses at this moment, or one line's; null while it can't be
 * had, or the roads to put them on can't.
 */
function useBusesNow(
  features: BusFeature[],
  only: string | null,
  still: boolean,
) {
  const now = useNow(still ? 30_000 : 1_000).getTime();
  const { day, s } = hakubaClock(now);
  const { data } = useLiveBusRuns(now > 0 ? day : null);
  const roads = useMemo(() => roadsOf({ features }), [features]);
  const runs = useMemo(
    () => data?.runs.filter((r) => !only || r.routeId === only),
    [data, only],
  );
  return runs && roads.size > 0
    ? { buses: busesOnTable(runs, roads, s), next: nextRun(runs, s) }
    : null;
}

/**
 * A named dot for each bus on the road, by the timetable: not a tracked position, and the key
 * says so. A component of its own, so that a second doesn't draw the whole sheet again.
 */
export function BusDots({
  features,
  view,
  frame,
  only,
  named,
  still,
}: {
  features: BusFeature[];
  view: View;
  frame: Frame;
  /** the chosen line's buses alone */
  only: string | null;
  /** with the lines' names; over the whole valley they would hide the map */
  named: boolean;
  still: boolean;
}) {
  const now = useBusesNow(features, only, still);
  return now?.buses.map(({ line, place: [lng, lat] }, i) => {
    const p = toScreen(toSheet({ lat, lng }), view, frame);
    return (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: two buses of a line have no id to tell them apart
        key={i}
        aria-hidden="true"
        data-bus-dot={line}
        className="pm-bus"
        style={{ left: p.x, top: p.y }}
      >
        {named && <span>{line}</span>}
      </span>
    );
  });
}

/** What the dots are, on the map; without a bus on the road, when the next one sets out. */
export function BusDotsKey({
  features,
  only,
  still,
}: {
  features: BusFeature[];
  /** the chosen line's buses alone */
  only: string | null;
  still: boolean;
}) {
  const words = parchmentWords(useI18n().locale);
  const now = useBusesNow(features, only, still);
  if (!now) return null;
  const { buses, next } = now;
  if (!buses.length && !next) return null;
  return (
    <span data-bus-key={buses.length}>
      {buses.length
        ? words.busKey
        : next &&
          words.nextBus(clockOf(next.stops[0].atS), next.routeId.toUpperCase())}
    </span>
  );
}
