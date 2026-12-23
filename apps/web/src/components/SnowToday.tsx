"use client";

import { useQuery } from "@tanstack/react-query";
import { fmtSnow } from "@/components/SkiDayStrip";
import { SourceLabel } from "@/components/SourceLabel";
import { type Resort, type ResortSnow, weatherQuery } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import { useResortSnow } from "@/lib/snow-contract";
import { isStale, oldestBySource } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const CELLS =
  "grid grid-cols-[minmax(0,1fr)_5.5rem_2.75rem_3.25rem] items-center gap-x-2 max-[359px]:gap-x-1";

/** No skiing there now: closed, or no lift running by the resort's own count. */
const shut = (closed: Set<string>, id: string, snow: ResortSnow | undefined) =>
  closed.has(id) || snow?.lifts?.open === 0;

/**
 * Where to ski today, in the three facts that settle it (SPEC-hakuba-table T9): the depth on
 * the resort's own label, its lifts, and the ride there. Deepest first, the shut ones last.
 */
export function SnowToday({
  resorts,
  rides,
  onSelect,
}: {
  resorts: Resort[];
  /** seconds on the next shuttle to each resort */
  rides: Map<string, number>;
  onSelect: (resortId: string) => void;
}) {
  const { locale, t } = useI18n();
  const now = useNow(60_000);
  const weather = useQuery(weatherQuery);
  const { byResort } = useResortSnow();
  const closed = new Set(
    weather.data?.resorts
      .filter((w) => w.isOpen === false)
      .map((w) => w.resortId),
  );
  const depth = (r: Resort) => byResort.get(r.id)?.reportedDepthCm ?? -1;
  const last = (r: Resort) => Number(shut(closed, r.id, byResort.get(r.id)));
  const rows = [...resorts].sort(
    (a, b) => last(a) - last(b) || depth(b) - depth(a),
  );
  const snows = resorts.flatMap((r) => byResort.get(r.id) ?? []);
  const fresh = snows.filter((s) => (s.newSnowCm ?? 0) >= 1);
  const sources = [
    {
      label: t.sortDepth,
      from: snows
        .filter((s) => s.reportedDepthCm != null)
        .map((s) => ({ source: s.source, at: s.asOf })),
    },
    {
      label: t.newSnow24h,
      from: fresh.map((s) => ({ source: s.newSnowSource, at: s.newSnowAsOf })),
    },
    {
      label: t.lifts,
      from: snows.map((s) => ({ source: s.lifts?.source, at: s.lifts?.asOf })),
    },
  ].flatMap(({ label, from }) =>
    oldestBySource(from).map((f) => ({ label, ...f })),
  );
  return (
    <div>
      <div
        aria-hidden="true"
        className={cn(CELLS, "text-[11px] leading-4 font-semibold text-mute")}
      >
        <span />
        <span className="text-right">{t.sortDepth}</span>
        <span className="text-right">{t.lifts}</span>
        <span className="text-right">{t.colBus}</span>
      </div>
      <ol
        aria-label={t.todaysSnow}
        className="m-0 flex list-none flex-col divide-y p-0"
      >
        {rows.map((r) => {
          const snow = byResort.get(r.id);
          const cm = snow?.reportedDepthCm ?? null;
          const ride = rides.get(r.id);
          return (
            <li key={r.id} data-snow-row={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                className={cn(
                  CELLS,
                  "min-h-12 w-full rounded-lg text-left text-ink tabular-nums hover:bg-muted",
                )}
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span
                    className={cn(
                      "truncate text-[15px] font-semibold",
                      last(r) && "text-mute",
                    )}
                  >
                    {shortResortName(r.name, locale)}
                  </span>
                  {closed.has(r.id) && (
                    <span className="shrink-0 text-xs text-mute">
                      {t.closedNow}
                    </span>
                  )}
                </span>
                <span className="text-right whitespace-nowrap">
                  <span className="sr-only">{t.sortDepth} </span>
                  {snow && (snow.newSnowCm ?? 0) >= 1 && (
                    <span className="mr-1 text-xs font-semibold text-primary">
                      <span className="sr-only">{t.newSnow24h} </span>+
                      {fmtSnow(snow.newSnowCm as number)}
                    </span>
                  )}
                  <span
                    data-depth
                    data-stale={isStale(snow?.asOf, now) || undefined}
                    className="text-lg font-bold data-stale:text-mute"
                  >
                    {cm ?? "—"}
                  </span>
                  {cm !== null && (
                    <span className="text-xs text-mute"> cm</span>
                  )}
                </span>
                <span className="text-right text-[13px]">
                  <span className="sr-only">{t.lifts} </span>
                  {snow?.lifts ? `${snow.lifts.open}/${snow.lifts.total}` : "—"}
                </span>
                <span className="text-right text-[13px] whitespace-nowrap">
                  <span className="sr-only">{t.colBus} </span>
                  {ride === undefined ? "—" : formatDuration(ride, locale)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex flex-col gap-0.5">
        {sources.map(({ label, source, at }) => (
          <div
            key={`${label} ${source}`}
            className="flex gap-1 text-[11px] text-mute"
          >
            <span>{label}:</span>
            <SourceLabel source={source} at={at} />
          </div>
        ))}
      </div>
    </div>
  );
}
