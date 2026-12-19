"use client";

import { MapCard } from "@/components/MapCard";
import type { BusStopPick } from "@/components/map/BusLinesLayer";
import { StopLinesNow } from "@/components/StopLines";

/**
 * A tapped bus stop on the map's bus layer (SPEC-bus-schedules v1.5): the lines that pass,
 * the next buses from now, the days each runs and where the timetable comes from. On a
 * phone MapShell shows it in the bottom sheet, like every map card.
 */
export function BusStopCard({
  stop,
  colors,
  onRoute,
  onClose,
}: {
  stop: BusStopPick;
  /** route id → its line's colour on the map */
  onRoute?: (from: boolean) => void;
  colors: Record<string, string>;
  onClose: () => void;
}) {
  return (
    <MapCard
      title={stop.name}
      subtitle={
        stop.nameJa && stop.nameJa !== stop.name ? stop.nameJa : "Bus stop"
      }
      onClose={onClose}
    >
      {onRoute && (
        <div className="flex gap-2 text-sm font-semibold">
          <button
            type="button"
            className="min-h-11 rounded-xl bg-primary text-white px-3"
            onClick={() => onRoute(true)}
          >
            Buses from here
          </button>
          <button
            type="button"
            className="min-h-11 rounded-xl bg-sky-50 text-primary px-3"
            onClick={() => onRoute(false)}
          >
            Go here
          </button>
        </div>
      )}
      <StopLinesNow
        key={stop.stopId}
        stopId={stop.stopId}
        at={new Date().toISOString()}
        colors={colors}
      />
    </MapCard>
  );
}
