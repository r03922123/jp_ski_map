"use client";

import { ResortList } from "@/components/ResortList";
import { SortControls } from "@/components/SortControls";
import type { RankedResort } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { RankOptions } from "@/lib/url-state";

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
}: {
  options: RankOptions;
  onOptionsChange: (next: RankOptions) => void;
  ranking: RankingState;
  fetching?: boolean;
  selectedResortId: string | null;
  onSelectResort: (resortId: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2">
      <SortControls value={options} onChange={onOptionsChange} />
      {ranking.status === "loading" && (
        <p className="text-sm text-muted-foreground">{t.rankingResorts}</p>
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
            scrollKey={JSON.stringify(options)}
            fetching={fetching}
          />
        ))}
    </div>
  );
}
