"use client";

import { BusFront, Footprints } from "lucide-react";

export type Leg = {
  key: string;
  mode: "walk" | "bus";
  /** null when the timetable gives no ride time: the leg gets an even share */
  seconds: number | null;
  color: string;
  label: string;
};

/** The trip as one bar, a coloured piece a leg, as long as its share of the time. */
export function LegStrip({ legs }: { legs: Leg[] }) {
  const known = legs.reduce((sum, l) => sum + (l.seconds ?? 0), 0);
  const even = known / Math.max(1, legs.length) || 1;
  return (
    <ol data-leg-strip className="m-0 flex list-none gap-1 p-0">
      {legs.map((l) => {
        const Icon = l.mode === "walk" ? Footprints : BusFront;
        return (
          <li
            key={l.key}
            data-leg={l.mode}
            // wide enough for its icon and time, however short the leg
            style={{
              flex: `${l.seconds ?? even} 1 0`,
              backgroundColor: l.color,
            }}
            className="flex h-7 min-w-fit items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold whitespace-nowrap text-white tabular-nums"
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {l.label}
          </li>
        );
      })}
    </ol>
  );
}
