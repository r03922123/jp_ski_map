"use client";

import { cn } from "cn";
import { Clock } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { isStale, readSource, spanEnds } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";

/** Before the time of a report older than 90 minutes. */
export function StaleClock() {
  const { t } = useI18n();
  return (
    <Clock
      role="img"
      aria-label={t.olderThan90Min}
      className="mr-1 inline size-3 align-[-2px]"
    />
  );
}

/**
 * Where a number comes from, in one form everywhere and always right under it:
 * "Checked · Japan Ski Guide · 07:00" when only the read time is known. Older than 90 minutes gets a clock (DESIGN.md).
 */
export function SourceLabel({
  source,
  at: publishedAt,
  checkedAt,
  until,
  onSky = false,
  className,
}: {
  source: string | null | undefined;
  at: string | null | undefined;
  /** Used only when the report has no publication time. */
  checkedAt?: string;
  /** the newest value's time, when the label stands for many */
  until?: string;
  onSky?: boolean;
  className?: string;
}) {
  const { locale, t } = useI18n();
  const now = useNow(60_000);
  const from = readSource(source);
  if (!from) return null;
  const at = publishedAt ?? checkedAt;
  const kind = {
    reported: !at
      ? t.kindReported
      : from.checkedOnly || !publishedAt
        ? t.kindChecked
        : t.kindUpdated,
    model: t.kindModel,
    forecast: t.kindForecast,
  }[from.kind];
  const stale = isStale(at, now);
  const [start, end] = at
    ? spanEnds({ at, until: until ?? at }, now, locale)
    : ["", null];
  return (
    <p
      data-source-kind={from.kind}
      data-stale={stale || undefined}
      className={cn(
        "m-0 text-[11px] leading-snug tabular-nums",
        onSky ? "text-on-sky" : "text-mute",
        className,
      )}
    >
      {stale && <StaleClock />}
      {kind} ·{" "}
      <span className="whitespace-nowrap">
        {from.provider}
        {at && (
          <>
            {" · "}
            <time dateTime={at}>{start}</time>
            {end !== null && (
              <>
                –<time dateTime={until}>{end}</time>
              </>
            )}
          </>
        )}
      </span>
    </p>
  );
}
