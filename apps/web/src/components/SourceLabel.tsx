"use client";

import { Clock } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { isStale, readSource, sourceTime } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

/**
 * Where a number comes from, in one form everywhere and always right under it:
 * "Reported · Weathernews · 07:00". Older than 90 minutes gets a clock (DESIGN.md).
 */
export function SourceLabel({
  source,
  at,
  until,
  onSky = false,
  className,
}: {
  source: string | null | undefined;
  at: string | null | undefined;
  /** the newest value's time, when the label stands for many */
  until?: string;
  onSky?: boolean;
  className?: string;
}) {
  const { locale, t } = useI18n();
  const now = useNow(60_000);
  const from = readSource(source);
  if (!from) return null;
  const kind = {
    reported: t.kindReported,
    model: t.kindModel,
    forecast: t.kindForecast,
  }[from.kind];
  const stale = isStale(at, now);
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
      {stale && (
        <Clock
          role="img"
          aria-label={t.olderThan90Min}
          className="mr-1 inline size-3 align-[-2px]"
        />
      )}
      {kind} ·{" "}
      <span className="whitespace-nowrap">
        {from.provider}
        {at && (
          <>
            {" · "}
            <time dateTime={at}>{sourceTime(at, now, locale)}</time>
            {until &&
              sourceTime(until, now, locale) !==
                sourceTime(at, now, locale) && (
                <>
                  –
                  <time dateTime={until}>{sourceTime(until, now, locale)}</time>
                </>
              )}
          </>
        )}
      </span>
    </p>
  );
}
