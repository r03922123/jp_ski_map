"use client";

import { ResortList } from "@/components/ResortList";
import { SortControls } from "@/components/SortControls";
import type { Coord, RankedResort } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { RankOptions } from "@/lib/url-state";
import { nextRides, useNearbyBuses } from "@/lib/use-nearby-buses";

export type RankingState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "success"; data: RankedResort[] };

export function RankingPanel({
  options,
  onOptionsChange,
  ranking,
  fetching = false,
  selectedResortId,
  onSelectResort,
  onOpenResort,
  origin,
  originName,
}: {
  options: RankOptions;
  onOptionsChange: (next: RankOptions) => void;
  ranking: RankingState;
  fetching?: boolean;
  selectedResortId: string | null;
  onSelectResort: (resortId: string) => void;
  /** opens a resort's page, where choosing one makes it the destination */
  onOpenResort?: (resortId: string) => void;
  /** where the buses leave from */
  origin: Coord | null;
  originName: string | null;
}) {
  const { t } = useI18n();
  const { buses, nowMs } = useNearbyBuses(origin, originName);
  return (
    <div className="flex flex-col gap-2">
      <SortControls value={options} onChange={onOptionsChange} />
      {ranking.status === "loading" && (
        // ten rows' height, so nothing jumps when they come
        <p className="m-0 h-[640px] text-sm text-muted-foreground">
          {t.rankingResorts}
        </p>
      )}
      {ranking.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {t.rankingError}
        </p>
      )}
      {ranking.status === "success" &&
        (ranking.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.noResortsMatch}</p>
        ) : (
          <ResortList
            resorts={ranking.data}
            selectedId={selectedResortId}
            onSelect={(id) => onSelectResort(id)}
            onOpen={onOpenResort}
            rides={nextRides(buses.data, nowMs)}
            sort={options.sort}
            scrollKey={JSON.stringify(options)}
            fetching={fetching}
          />
        ))}
    </div>
  );
}
