"use client";

import { useI18n } from "@/lib/i18n";
import {
  fmtCm,
  fmtTempC,
  formatSnowAsOf,
  type ResortSnow,
} from "@/lib/snow-contract";

/**
 * Renders the frozen ResortSnow contract with explicit labels (base vs summit,
 * temperature elevation, source, as-of timestamp) and null rendered as "—".
 */
export function SnowSummaryBlock({
  snow,
  isOpen = null,
  compact = false,
}: {
  snow: ResortSnow | null | undefined;
  isOpen?: boolean | null;
  compact?: boolean;
}) {
  const { locale, t } = useI18n();
  if (!snow) return null;

  const tempLabel =
    snow.elevationM != null
      ? `${t.snowTemp} (${snow.elevationM} m)`
      : t.snowTemp;

  return (
    <div
      data-resort-snow={snow.resortId}
      className={`rounded-lg bg-muted/60 ${compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          <span>
            <span className="text-muted-foreground">{t.snowSummitDepth}: </span>
            <strong data-snow-summit>{fmtCm(snow.summitDepthCm)}</strong>
          </span>
          <span>
            <span className="text-muted-foreground">{t.snowBaseDepth}: </span>
            <strong data-snow-base>{fmtCm(snow.baseDepthCm)}</strong>
          </span>
          <span>
            <span className="text-muted-foreground">{t.snowNew24h}: </span>
            <strong data-snow-new>{fmtCm(snow.newSnowCm)}</strong>
          </span>
          <span>
            <span className="text-muted-foreground">{tempLabel}: </span>
            <strong data-snow-temp>{fmtTempC(snow.temperatureC)}</strong>
          </span>
        </div>
        {isOpen !== null && (
          <span
            data-resort-status
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              isOpen
                ? "bg-sky-100 text-sky-900"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {isOpen ? t.openNow : t.closedNow}
          </span>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
        <span data-snow-source>
          {t.snowSource}: {snow.source}
        </span>
        <span aria-hidden="true">·</span>
        <time data-snow-as-of dateTime={snow.asOf}>
          {t.snowAsOf}: {formatSnowAsOf(snow.asOf, locale)} JST
        </time>
      </div>
    </div>
  );
}
