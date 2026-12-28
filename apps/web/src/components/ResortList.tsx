"use client";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NewSnow, ReportTime, useNewSnowName } from "@/components/NewSnow";
import { fmtSnow } from "@/components/SkiDayStrip";
import { SourceLabel } from "@/components/SourceLabel";
import { Waiting } from "@/components/Waiting";
import {
  type RankedResort,
  type ResortSkiDays,
  resortsQuery,
  type SortKey,
  skiDaysQuery,
  weatherQuery,
  withoutOldStatus,
} from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import {
  fmtCm,
  headlineDepth,
  headlineNewSnow,
  useResortSnow,
} from "@/lib/snow-contract";
import { isStale, timesBySource } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";

/** What a row needs from the ranking; its numbers come from the shared snow answers. */
type RankedRow = Pick<
  RankedResort,
  "resortId" | "name" | "rank" | "walkS" | "accessPointId"
>;

const CELLS =
  "grid grid-cols-[minmax(0,1fr)_3.25rem_2.75rem_2.5rem_3rem] items-center gap-x-1.5";
const BAR_PX = 28;

/** A ski day's snow, night and day; null when either isn't known, never the smaller sum. */
const dayTotals = (days: ResortSkiDays | undefined) =>
  [0, 1, 2].map((i) => {
    const d = days?.days[i];
    const [night, day] = [d?.overnight.snowCm, d?.daytime.snowCm];
    return night == null || day == null ? null : night + day;
  });

/**
 * The resorts side by side: the same four cells in every row, 64 px or a little more (new snow, three ski
 * days, lifts, bus), so a column reads straight down. What the list is sorted by, when it
 * has no cell of its own, is under the name.
 */
export function ResortList({
  resorts,
  selectedId,
  onSelect,
  onOpen,
  rides,
  sort = "new_snow",
  scrollKey,
  fetching = false,
}: {
  resorts: RankedRow[];
  selectedId: string | null;
  onSelect: (resortId: string, accessPointId: string) => void;
  /** opens the resort's page, where choosing a row does something else */
  onOpen?: (resortId: string) => void;
  /** seconds on the next shuttle to each resort */
  rides?: Map<string, number>;
  sort?: SortKey;
  scrollKey?: string;
  fetching?: boolean;
}) {
  const { locale, t } = useI18n();
  const now = useNow(60_000);
  const newSnowName = useNewSnowName();
  const catalog = useQuery(resortsQuery);
  const weather = useQuery(weatherQuery);
  const skiDays = useQuery(skiDaysQuery);
  const { byResort: snowByResort, waiting } = useResortSnow();
  const closed = new Set(
    withoutOldStatus(weather.data, now)
      ?.resorts.filter((w) => w.isOpen === false)
      .map((w) => w.resortId),
  );
  const totals = new Map(
    resorts.map((r) => [
      r.resortId,
      dayTotals(skiDays.data?.find((d) => d.resortId === r.resortId)),
    ]),
  );
  // one scale for the whole column, at least 5 cm: 0.3 cm must not look like a storm
  const most = Math.max(5, ...[...totals.values()].flat().map((v) => v ?? 0));
  const snows = resorts.flatMap((r) => snowByResort.get(r.resortId) ?? []);
  const sources = [
    {
      label: t.newSnowWord,
      from: snows
        .filter((s) => s.newSnowCm !== null)
        .map((s) => ({ source: s.newSnowSource, at: s.newSnowAsOf })),
    },
    {
      // two places: the night is a model's, the day may be a forecast's
      label: t.colDays,
      from: (skiDays.data ?? []).flatMap((r) =>
        r.days.flatMap((d) =>
          [d.overnight, d.daytime].map((s) => ({
            source: s.source,
            at: s.asOf,
          })),
        ),
      ),
    },
    {
      label: t.lifts,
      from: snows.map((s) => ({ source: s.lifts?.source, at: s.lifts?.asOf })),
    },
  ].flatMap(({ label, from }) =>
    timesBySource(from).map((f) => ({ label, ...f })),
  );

  const listRef = useRef<HTMLOListElement>(null);
  const lastKey = useRef(scrollKey);
  const [pending, setPending] = useState(false);
  if (scrollKey !== lastKey.current) {
    lastKey.current = scrollKey;
    setPending(true);
  }
  useEffect(() => {
    if (!pending || fetching) return;
    setPending(false);
    listRef.current
      ?.querySelector<HTMLElement>('button[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [pending, fetching]);

  return (
    <div>
      <div
        aria-hidden="true"
        className={cn(
          CELLS,
          "text-[11px] font-semibold text-mute",
          onOpen && "pr-8",
        )}
      >
        <span />
        <span className="text-right whitespace-nowrap">{t.colNew}</span>
        <span>{t.colDays}</span>
        <span className="text-right">{t.lifts}</span>
        <span className="text-right">{t.colBus}</span>
      </div>
      <ol
        ref={listRef}
        aria-label={t.rankedResorts}
        className="m-0 flex list-none flex-col divide-y p-0"
      >
        {resorts.map((r) => {
          const names = catalog.data?.find((c) => c.id === r.resortId)?.name;
          const snow = snowByResort.get(r.resortId);
          const depth = headlineDepth(snow);
          const days = totals.get(r.resortId) ?? [];
          const ride = rides?.get(r.resortId);
          // the row dims together, by the time under its name
          const old = isStale(snow?.asOf, now) || undefined;
          const nameId = `ranked-${r.resortId}`;
          const under =
            sort === "snow_depth"
              ? depth
                ? `${fmtCm(depth.cm)} ${depth.reported ? t.reportedShort : t.estShort}`
                : "—"
              : r.walkS !== null
                ? t.walkAway(formatDuration(r.walkS, locale))
                : t.noRoute;
          return (
            <li
              key={r.resortId}
              className="flex min-h-16 items-stretch"
              data-ranked-resort={r.resortId}
            >
              <button
                type="button"
                aria-pressed={r.resortId === selectedId}
                onClick={() => onSelect(r.resortId, r.accessPointId)}
                className={cn(
                  CELLS,
                  "min-w-0 flex-1 rounded-lg text-left text-ink tabular-nums hover:bg-muted",
                  r.resortId === selectedId &&
                    "bg-accent ring-1 ring-primary hover:bg-accent",
                )}
              >
                <span className="flex min-w-0 items-center gap-1 py-0.5">
                  <span className="w-4 shrink-0 text-right text-[13px] font-semibold text-mute">
                    {r.rank}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span
                      id={nameId}
                      className="line-clamp-2 break-words text-sm leading-5 font-semibold"
                    >
                      {closed.has(r.resortId) && (
                        <>
                          <span
                            aria-hidden="true"
                            className="mr-1.5 inline-block size-2 rounded-full bg-[#8390a3] align-[1px]"
                          />
                          <span className="sr-only">{t.closedNow} </span>
                        </>
                      )}
                      {names
                        ? shortResortName(names, locale)
                        : shortResortName({ en: r.name, ja: r.name }, "en")}
                    </span>
                    <span className="line-clamp-2 text-xs leading-[15px] text-mute">
                      {under}
                    </span>
                    <ReportTime snow={snow} now={now} />
                  </span>
                </span>
                <span
                  className="text-right data-stale:text-mute"
                  data-cell="new-snow"
                  data-stale={old}
                >
                  <span className="sr-only">{newSnowName(snow, now)} </span>
                  {waiting ? (
                    <Waiting />
                  ) : (
                    <NewSnow snow={snow} className="text-xl" />
                  )}
                </span>
                <span
                  data-cell="days"
                  className="flex items-end gap-1"
                  style={{ height: BAR_PX }}
                >
                  <span className="sr-only">
                    {t.threeDays(
                      days
                        .map((v) => (v === null ? "—" : fmtSnow(v)))
                        .join(", "),
                    )}
                  </span>
                  {days.map((v, i) =>
                    v === null ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: three fixed days
                      <span key={i} aria-hidden="true" className="w-3 text-xs">
                        —
                      </span>
                    ) : (
                      <span
                        // biome-ignore lint/suspicious/noArrayIndexKey: three fixed days
                        key={i}
                        aria-hidden="true"
                        className="w-3 rounded-t-[2px] bg-model"
                        style={{ height: Math.max(2, (v / most) * BAR_PX) }}
                      />
                    ),
                  )}
                </span>
                <span
                  className="text-right text-[13px] data-stale:text-mute"
                  data-cell="lifts"
                  data-stale={old}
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
                <span
                  className="pr-1 text-right text-[13px] whitespace-nowrap"
                  data-cell="bus"
                >
                  <span className="sr-only">{t.colBus} </span>
                  {ride === undefined ? "—" : formatDuration(ride, locale)}
                </span>
              </button>
              {onOpen && (
                <button
                  type="button"
                  aria-label={t.fullReport}
                  aria-describedby={nameId}
                  onClick={() => onOpen(r.resortId)}
                  // drawn 32 px wide, touched 48
                  className="relative grid w-8 shrink-0 place-items-center rounded-lg text-mute before:absolute before:inset-y-0 before:right-0 before:-left-4 hover:bg-muted"
                >
                  <ChevronRight aria-hidden="true" className="size-5" />
                </button>
              )}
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
