"use client";

import { CornerUpRight, Video } from "lucide-react";
import type { ReactNode } from "react";
import { MapCard } from "@/components/MapCard";
import { SnowSummaryBlock } from "@/components/SnowSummaryBlock";
import type { Resort, ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { liftsText, type ResortSummary } from "@/lib/ski-stats";
import type { ResortSnow } from "@/lib/snow-contract";

/**
 * Resort detail card: shows lift count, base & summit elevation, vertical drop,
 * downhill runs, labeled ResortSnow contract data, and open/closed status.
 */
export function ResortCard({
  name,
  website,
  stats = null,
  summary,
  failed,
  weather = null,
  snow = null,
  liveCamerasCount = 0,
  onOpenCam,
  onDirections,
  onClose,
  focusOnOpen,
}: {
  name: { en: string; ja: string };
  website: string;
  stats?: Resort["stats"] | null;
  /** null until the lines have loaded */
  summary: ResortSummary | null;
  /** the lines could not be loaded */
  failed: boolean;
  weather?: ResortWeather | null;
  snow?: ResortSnow | null;
  liveCamerasCount?: number;
  onOpenCam?: () => void;
  onDirections?: () => void;
  onClose: () => void;
  focusOnOpen?: boolean;
}) {
  const { locale, t } = useI18n();
  const host = new URL(website).hostname.replace(/^www\./, "");

  const baseM = stats?.baseElevationM ?? summary?.lowM ?? null;
  const summitM = stats?.topElevationM ?? summary?.highM ?? null;
  const verticalM =
    stats?.verticalM ??
    summary?.verticalM ??
    (baseM != null && summitM != null ? summitM - baseM : null);

  const catalogLiftsTotal =
    stats != null ? (stats.gondolas ?? 0) + (stats.chairLifts ?? 0) : null;
  const osmLiftsTotal = summary
    ? summary.liftsByType.reduce((sum, l) => sum + l.count, 0)
    : null;
  const liftCount =
    catalogLiftsTotal != null && catalogLiftsTotal > 0
      ? catalogLiftsTotal
      : osmLiftsTotal;

  const liftBreakdown = summary?.liftsByType.length
    ? liftsText(summary.liftsByType)
    : stats
      ? [
          (stats.gondolas ?? 0) > 0 ? `${stats.gondolas} ${t.gondolas}` : null,
          (stats.chairLifts ?? 0) > 0
            ? `${stats.chairLifts} ${t.chairLifts}`
            : null,
        ]
          .filter(Boolean)
          .join(", ")
      : null;

  const primaryTitle = locale === "ja" ? name.ja : name.en;
  const secondaryTitle = locale === "ja" ? name.en : name.ja;

  return (
    <MapCard
      title={primaryTitle}
      subtitle={secondaryTitle}
      onClose={onClose}
      focusOnOpen={focusOnOpen}
    >
      {snow && (
        <SnowSummaryBlock snow={snow} isOpen={weather?.isOpen ?? null} />
      )}
      {(summary || stats) && (
        <dl
          data-resort-stats
          className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"
        >
          <Row label={t.verticalDrop}>
            <span data-resort-vertical-m>
              {verticalM != null
                ? baseM != null && summitM != null
                  ? `${verticalM} m (${baseM}–${summitM} m)`
                  : `${verticalM} m`
                : "—"}
            </span>
          </Row>
          {stats && (
            <>
              <Row label={t.baseElevation}>
                <span data-resort-base-m>
                  {baseM != null ? `${baseM} m` : "—"}
                </span>
              </Row>
              <Row label={t.summitElevation}>
                <span data-resort-summit-m>
                  {summitM != null ? `${summitM} m` : "—"}
                </span>
              </Row>
            </>
          )}
          {stats?.runs != null && (
            <Row label={t.totalRuns}>{`${stats.runs}`}</Row>
          )}
          {summary && summary.totalRunKm > 0 && (
            <Row label={t.downhillRuns}>
              {`${summary.totalRunKm.toFixed(1)} km`}
              <span
                aria-hidden="true"
                className="mt-1 mb-0.5 flex h-2 overflow-hidden rounded-full"
              >
                {summary.runKmByColour.map((b) => (
                  <span
                    key={b.label}
                    style={{
                      width: `${(b.km / summary.totalRunKm) * 100}%`,
                      background: b.colour,
                    }}
                  />
                ))}
              </span>
              <span className="sr-only">
                {summary.runKmByColour
                  .map((b) => `${b.label} ${b.km.toFixed(1)} km`)
                  .join(", ")}
              </span>
            </Row>
          )}
          <Row label={t.lifts}>
            <span data-resort-lifts>
              {summary?.liftsByType.length && !stats
                ? liftsText(summary.liftsByType)
                : liftCount != null
                  ? `${liftCount}${liftBreakdown ? ` (${liftBreakdown})` : ""}`
                  : "—"}
            </span>
          </Row>
        </dl>
      )}
      {!summary && (!stats || failed) && (
        <p className="m-0 text-sm text-muted-foreground">
          {failed ? t.failedRunsLifts : t.loadingRunsLifts}
        </p>
      )}
      {(onDirections || (liveCamerasCount > 0 && onOpenCam)) && (
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5">
          {onDirections && (
            <button
              type="button"
              onClick={onDirections}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <CornerUpRight aria-hidden="true" className="size-4" />
              {t.directions}
            </button>
          )}
          {liveCamerasCount > 0 && onOpenCam && (
            <button
              type="button"
              onClick={onOpenCam}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border bg-background px-4 text-sm font-medium text-primary hover:bg-muted"
            >
              <Video size={16} aria-hidden />
              <span>{t.liveCams(liveCamerasCount)}</span>
            </button>
          )}
        </div>
      )}
      <p className="m-0 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <a
          href={website}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-primary underline underline-offset-2"
        >
          {host}
        </a>
        {summary && <span>{t.measuredFromOsm}</span>}
      </p>
    </MapCard>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 flex flex-col tabular-nums">{children}</dd>
    </div>
  );
}
