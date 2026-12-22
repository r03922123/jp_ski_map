"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { CheckInButton } from "@/components/CheckInButton";
import { PixelSprite } from "@/components/PixelSprite";
import { SnowSummaryBlock } from "@/components/SnowSummaryBlock";
import { type RankedResort, resortsQuery, weatherQuery } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { useRider } from "@/lib/game/rider";
import { worldBadge } from "@/lib/game/sprites";
import { worldNumbers } from "@/lib/game/worlds";
import { useI18n } from "@/lib/i18n";
import { type ResortSnow, useResortSnow } from "@/lib/snow-contract";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const asOfShortFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatAsOfShort(iso: string): string {
  const parts = Object.fromEntries(
    asOfShortFmt.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}

const SNOW_OLD_MS = 90 * 60 * 1000;

// Only http(s) URLs become links; any other text, e.g. "javascript:…", stays plain
const WEB_URL = /(https?:\/\/[^\s;,()]*[^\s;,().:'])/;

function SourceLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="break-all underline"
    >
      {href}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function linkify(text: string) {
  return text.split(WEB_URL).map((part, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: the same URL can appear twice; parts never reorder
    i % 2 ? <SourceLink key={part + i} href={part} /> : part,
  );
}

function DataSources({
  r,
  snow,
}: {
  r: RankedResort;
  snow: ResortSnow | undefined;
}) {
  const { t } = useI18n();
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-muted-foreground">
        {t.sources}
      </summary>
      <dl className="mt-1 space-y-1 text-muted-foreground">
        <dt className="font-medium">{t.sortWalkTime}</dt>
        <dd>
          OpenStreetMap roads, Valhalla router:{" "}
          <SourceLink href="https://www.openstreetmap.org/copyright" />
        </dd>
        <dt className="font-medium">{t.todaysSnow}</dt>
        <dd>
          {r.snow?.depthCm.source === "reported"
            ? "Reported by the resort; forecast from Open-Meteo"
            : (snow?.source ?? "Open-Meteo model")}
          {(() => {
            const ts = r.snow?.asOf ?? snow?.asOf;
            return ts ? `, as of ${formatAsOfShort(ts)}` : null;
          })()}: <SourceLink href="https://open-meteo.com/" />
        </dd>
        <dt className="font-medium">Resort stats</dt>
        <dd>{linkify(r.statsSource)}</dd>
        <dt className="font-medium">{t.website}</dt>
        <dd>{linkify(r.website)}</dd>
      </dl>
    </details>
  );
}

export function ResortList({
  resorts,
  selectedId,
  onSelect,
  scrollKey,
  fetching = false,
}: {
  resorts: RankedResort[];
  selectedId: string | null;
  onSelect: (resortId: string, accessPointId: string) => void;
  scrollKey?: string;
  fetching?: boolean;
}) {
  const { locale, t } = useI18n();
  const catalog = useQuery(resortsQuery);
  const weather = useQuery(weatherQuery);
  const { byResort: snowByResort } = useResortSnow();
  const worlds = worldNumbers(catalog.data ?? []);
  const rider = useRider();
  const now = useNow(60_000);
  const weatherById = new Map(
    weather.data?.resorts.map((w) => [w.resortId, w]) ?? [],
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
    <ol
      ref={listRef}
      aria-label="Ranked resorts"
      className="flex flex-col divide-y"
    >
      {resorts.map((r) => {
        const cat = catalog.data?.find((c) => c.id === r.resortId);
        const contractSnow = snowByResort.get(r.resortId);
        const snow: ResortSnow | undefined =
          r.snow != null &&
          (contractSnow == null || contractSnow.source.includes("(mock)"))
            ? {
                resortId: r.resortId,
                baseDepthCm: r.snow.depthCm.base ?? null,
                summitDepthCm: r.snow.depthCm.summit ?? null,
                newSnowCm: r.snow.newSnowCm.past24h ?? null,
                temperatureC: contractSnow?.temperatureC ?? null,
                elevationM: cat?.stats.topElevationM ?? null,
                source:
                  r.snow.depthCm.source === "reported"
                    ? "Reported by the resort; Open-Meteo model"
                    : "Open-Meteo model",
                asOf: r.snow.asOf,
              }
            : contractSnow;
        const w = weatherById.get(r.resortId);
        const stats = cat?.stats;
        const totalLifts =
          stats != null
            ? (stats.gondolas ?? 0) + (stats.chairLifts ?? 0)
            : null;
        const displayName =
          locale === "ja" && cat?.name.ja ? cat.name.ja : r.name;
        const secondaryName = locale === "ja" ? r.name : cat?.name.ja;
        const snowBits = snow
          ? [
              snow.newSnowCm != null
                ? `${Math.round(snow.newSnowCm)} cm new`
                : null,
              snow.summitDepthCm != null
                ? `${Math.round(snow.summitDepthCm)} cm summit`
                : null,
            ].filter(Boolean)
          : [];
        const snowLine = snowBits.length ? `❄ ${snowBits.join(" · ")}` : null;
        const snowIsOld =
          snow != null &&
          now.getTime() > 0 &&
          now.getTime() - Date.parse(snow.asOf) > SNOW_OLD_MS;

        return (
          <li key={r.resortId} className="py-2" data-ranked-resort={r.resortId}>
            <button
              type="button"
              aria-pressed={r.resortId === selectedId}
              onClick={() => onSelect(r.resortId, r.accessPointId)}
              className={cn(
                "flex w-full items-start gap-3 rounded-lg p-2 text-left hover:bg-muted",
                r.resortId === selectedId &&
                  "bg-accent ring-1 ring-primary hover:bg-accent",
              )}
            >
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {r.rank}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">{displayName}</span>
                {secondaryName && secondaryName !== displayName && (
                  <span
                    lang={locale === "ja" ? "en" : "ja"}
                    className="truncate text-xs text-muted-foreground"
                  >
                    {secondaryName}
                  </span>
                )}
                {worlds.has(r.resortId) && (
                  <span
                    data-world={worlds.get(r.resortId)}
                    className="flex items-center gap-1 text-xs"
                  >
                    <PixelSprite
                      id={`world-${worlds.get(r.resortId)}`}
                      sprite={worldBadge(worlds.get(r.resortId) ?? 0)}
                      scale={1}
                      alt=""
                    />
                    World {worlds.get(r.resortId)} ·{" "}
                    {rider.stamps[r.resortId] ? "★ stamped" : "☆ not yet"}
                  </span>
                )}
                {snowLine && (
                  <span
                    data-ranked-snow={r.resortId}
                    className="text-sm font-medium text-foreground tabular-nums"
                  >
                    {snowLine}
                  </span>
                )}
                {snowLine && snowIsOld && snow && (
                  <span className="text-xs text-muted-foreground">
                    Snow as of {formatAsOfShort(snow.asOf)}
                  </span>
                )}
              </span>
              <span className="shrink-0 whitespace-nowrap text-base font-bold tabular-nums">
                {r.walkS != null ? `~ ${formatDuration(r.walkS)}` : "no route"}
              </span>
            </button>
            <details className="px-2 pl-11 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                {t.details}
              </summary>
              <div className="mt-1.5 space-y-2">
                <CheckInButton resortId={r.resortId} />
                {snow && (
                  <SnowSummaryBlock
                    snow={snow}
                    isOpen={w?.isOpen ?? null}
                    compact
                  />
                )}
                <dl
                  data-resort-detail-stats={r.resortId}
                  className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5"
                >
                  <dt>{t.lifts}</dt>
                  <dd className="text-right tabular-nums">
                    {totalLifts != null
                      ? `${totalLifts} (${stats?.gondolas ?? 0} ${t.gondolas}, ${stats?.chairLifts ?? 0} ${t.chairLifts})`
                      : "—"}
                  </dd>
                  <dt>{t.baseElevation}</dt>
                  <dd className="text-right tabular-nums">
                    {stats?.baseElevationM != null
                      ? `${stats.baseElevationM} m`
                      : "—"}
                  </dd>
                  <dt>{t.summitElevation}</dt>
                  <dd className="text-right tabular-nums">
                    {stats?.topElevationM != null
                      ? `${stats.topElevationM} m`
                      : "—"}
                  </dd>
                  <dt>{t.verticalDrop}</dt>
                  <dd className="text-right tabular-nums">
                    {stats?.verticalM != null ? `${stats.verticalM} m` : "—"}
                  </dd>
                  <dt>{t.totalRuns}</dt>
                  <dd className="text-right tabular-nums">
                    {r.factors.runs != null ? `${r.factors.runs}` : "—"}
                  </dd>
                  <dt>{t.skiableArea}</dt>
                  <dd className="text-right tabular-nums">
                    {r.factors.area != null ? `${r.factors.area} ha` : "—"}
                  </dd>
                  <dt>{t.runLength}</dt>
                  <dd className="text-right tabular-nums">
                    {r.factors.runLength != null
                      ? `${(Math.round(r.factors.runLength / 100) / 10).toFixed(1)} km`
                      : "—"}
                  </dd>
                </dl>
                <DataSources r={r} snow={snow} />
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
