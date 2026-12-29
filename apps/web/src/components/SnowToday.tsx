"use client";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { NewSnow, ReportTime, useNewSnowName } from "@/components/NewSnow";
import { SourceLabel } from "@/components/SourceLabel";
import { Waiting } from "@/components/Waiting";
import {
  type Resort,
  type ResortSnow,
  weatherQuery,
  withoutOldStatus,
} from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import { useSaved } from "@/lib/saved-places";
import { headlineNewSnow, useResortSnow } from "@/lib/snow-contract";
import { isStale, isToday, timesBySource } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";

const CELLS =
  "grid grid-cols-[minmax(0,1fr)_3.25rem_3.75rem_2.5rem_3.25rem] items-center gap-x-1.5 max-[359px]:grid-cols-[minmax(0,1fr)_3.25rem_2.25rem_2.5rem_2.75rem] max-[359px]:gap-x-1";

/** "Today's snow" while any resort's report is from today; a copy kept from before is not. */
export function useSnowTitle(): string {
  const { t } = useI18n();
  const now = useNow(60_000);
  const { items } = useResortSnow();
  return items.length === 0 || items.some((s) => isToday(s.asOf, now))
    ? t.todaysSnow
    : t.lastSnow;
}

/** No skiing there now: closed, or no lift running by the resort's own count. */
const shut = (closed: Set<string>, id: string, snow: ResortSnow | undefined) =>
  closed.has(id) || snow?.lifts?.open === 0;

/**
 * Where to ski today, in the facts that settle it (SPEC-hakuba-table T9): new snow, the depth
 * on the resort's own label, its lifts, and the ride there. Starred resorts first. Within each group, deepest first and shut ones last.
 */
export function SnowToday({
  resorts,
  rides,
  ridesWaiting = false,
  onSelect,
}: {
  resorts: Resort[];
  /** seconds on the next shuttle to each resort */
  rides: Map<string, number>;
  ridesWaiting?: boolean;
  onSelect: (resortId: string) => void;
}) {
  const { locale, t } = useI18n();
  const now = useNow(60_000);
  const weather = useQuery(weatherQuery);
  const { byResort, waiting } = useResortSnow();
  const closed = new Set(
    withoutOldStatus(weather.data, now)
      ?.resorts.filter((w) => w.isOpen === false)
      .map((w) => w.resortId),
  );
  const starred = new Set(
    useSaved()
      .places.filter((p) => p.kind === "resort" && p.lists.includes("starred"))
      .map((p) => p.id),
  );
  const depth = (r: Resort) => byResort.get(r.id)?.reportedDepthCm ?? -1;
  const last = (r: Resort) => Number(shut(closed, r.id, byResort.get(r.id)));
  const rows = [...resorts].sort(
    (a, b) =>
      Number(starred.has(b.id)) - Number(starred.has(a.id)) ||
      last(a) - last(b) ||
      depth(b) - depth(a),
  );
  const snows = resorts.flatMap((r) => byResort.get(r.id) ?? []);
  const newSnowName = useNewSnowName();
  const snowTitle = useSnowTitle();
  const sources = [
    {
      label: t.sortDepth,
      from: snows
        .filter((s) => s.reportedDepthCm != null)
        .map((s) => ({ source: s.source, at: s.asOf })),
    },
    {
      label: t.newSnowWord,
      from: snows
        .filter((s) => s.newSnowCm !== null)
        .map((s) => ({ source: s.newSnowSource, at: s.newSnowAsOf })),
    },
    {
      label: t.lifts,
      from: snows.map((s) => ({ source: s.lifts?.source, at: s.lifts?.asOf })),
    },
  ].flatMap(({ label, from }) =>
    timesBySource(from).map((f) => ({ label, ...f })),
  );
  return (
    <div>
      <div
        aria-hidden="true"
        className={cn(
          CELLS,
          "items-end text-[11px] leading-4 font-semibold text-mute",
        )}
      >
        <span />
        <span className="text-right">{t.newSnowWord}</span>
        <span className="text-right">{t.sortDepth}</span>
        <span className="text-right">{t.lifts}</span>
        <span className="text-right">{t.colBus}</span>
      </div>
      <ol
        aria-label={snowTitle}
        className="m-0 flex list-none flex-col divide-y p-0"
      >
        {rows.map((r) => {
          const snow = byResort.get(r.id);
          const cm = snow?.reportedDepthCm ?? null;
          const ride = rides.get(r.id);
          // the row dims together, by the time under its name
          const old = isStale(snow?.asOf, now) || undefined;
          return (
            <li key={r.id} data-snow-row={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                className={cn(
                  CELLS,
                  "min-h-12 w-full rounded-lg py-1 text-left text-ink tabular-nums hover:bg-muted",
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span
                      className={cn(
                        "truncate text-[15px] font-semibold",
                        last(r) && "text-mute",
                      )}
                    >
                      {starred.has(r.id) && (
                        <span
                          data-starred-resort
                          aria-label={t.listNames.starred}
                          role="img"
                        >
                          ★{" "}
                        </span>
                      )}
                      {shortResortName(r.name, locale)}
                    </span>
                    {closed.has(r.id) && (
                      <span className="shrink-0 text-xs text-mute">
                        {t.closedNow}
                      </span>
                    )}
                  </span>
                  <ReportTime snow={snow} now={now} wrap />
                </span>
                <span
                  data-cell="new-snow"
                  data-stale={old}
                  className="text-right whitespace-nowrap data-stale:text-mute"
                >
                  <span className="sr-only">{newSnowName(snow, now)} </span>
                  {waiting ? (
                    <Waiting />
                  ) : (
                    <NewSnow snow={snow} className="text-lg" />
                  )}
                </span>
                <span className="text-right whitespace-nowrap">
                  <span className="sr-only">{t.sortDepth} </span>
                  <span
                    data-depth
                    data-stale={old}
                    className="text-lg font-bold data-stale:text-mute"
                  >
                    {waiting ? <Waiting /> : (cm ?? "—")}
                  </span>
                  {cm !== null && (
                    <span className="text-xs text-mute max-[359px]:sr-only">
                      {" "}
                      cm
                    </span>
                  )}
                </span>
                <span
                  data-cell="lifts"
                  data-stale={old}
                  className="text-right text-[13px] data-stale:text-mute"
                >
                  <span className="sr-only">{t.lifts} </span>
                  {waiting ? (
                    <Waiting />
                  ) : snow?.lifts ? (
                    `${snow.lifts.open}/${snow.lifts.total}`
                  ) : (
                    "—"
                  )}
                </span>
                <span className="text-right text-[13px] whitespace-nowrap">
                  <span className="sr-only">{t.colBus} </span>
                  {ride !== undefined ? (
                    formatDuration(ride, locale)
                  ) : ridesWaiting ? (
                    <Waiting />
                  ) : (
                    "—"
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex flex-col gap-0.5">
        {sources.map(({ label, source, at, until }) => (
          <div
            key={`${label} ${source}`}
            className="flex gap-1 text-[11px] text-mute"
          >
            <span>{label}:</span>
            <SourceLabel source={source} at={at} until={until} />
          </div>
        ))}
        {snows.some((s) => headlineNewSnow(s)?.reported === false) && (
          <p className="m-0 text-[11px] text-mute">
            {t.estimateNote(t.estShort)}
          </p>
        )}
      </div>
    </div>
  );
}
