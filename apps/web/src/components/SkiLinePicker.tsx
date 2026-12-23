"use client";

import { MapCard } from "@/components/MapCard";
import type { SkiLine } from "@/components/map/SkiLinesLayer";
import { kindLabel, LineSwatch } from "@/components/SkiLineCard";
import { useI18n } from "@/lib/i18n";
import { distanceText } from "@/lib/ski-stats";

/** Which run or lift was meant, where several lie under one finger (SPEC-ski-runs v1.6). */
export function SkiLinePicker({
  lines,
  onPick,
  onClose,
}: {
  /** nearest first */
  lines: SkiLine[];
  onPick: (line: SkiLine) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const word = (s: string) => t.skiWords[s] ?? s;
  return (
    <MapCard title={t.whichLine} subtitle={null} onClose={onClose}>
      <ul className="m-0 -mx-2 flex list-none flex-col p-0">
        {lines.map((line) => {
          const kind = word(kindLabel(line));
          const name = line.name?.split(", ")[0];
          const length =
            line.distanceM === null ? null : distanceText(line.distanceM);
          return (
            <li key={line.id}>
              <button
                type="button"
                onClick={() => onPick(line)}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <LineSwatch line={line} />
                <span className="min-w-0">
                  <span className="block font-medium">{name || kind}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {[name && kind, length].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </MapCard>
  );
}
