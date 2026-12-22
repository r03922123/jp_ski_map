"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import {
  fmtCm,
  fmtTempC,
  formatSnowAsOf,
  pointLabel,
  type ResortSnow,
  sourceLabel,
} from "@/lib/snow-contract";

function Value({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span>
      <span className="text-muted-foreground">{label}: </span>
      {children}
    </span>
  );
}

/**
 * A resort's snow and temperature, each named for what it is: a reported depth with its
 * measuring point, or the model's base and summit estimates (never both), then new snow and
 * the temperature forecast, with every source and time. Null renders as "—".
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
  const status = isOpen !== null && (
    <span
      data-resort-status
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        isOpen ? "bg-sky-100 text-sky-900" : "bg-muted text-muted-foreground"
      }`}
    >
      {isOpen ? t.openNow : t.closedNow}
    </span>
  );
  const at = (iso: string) => `${formatSnowAsOf(iso, locale)} JST`;

  return (
    <div
      data-resort-snow={snow.resortId}
      data-depth-source={snow.depthSource ?? "none"}
      className={`rounded-lg bg-muted/60 ${compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs"}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        {/* the status sits with the depth: 0 cm at a closed resort is not a mistake */}
        <span
          data-snow-depth
          className="flex flex-wrap items-center gap-x-3 gap-y-1"
        >
          {snow.depthSource === "reported" ? (
            <Value
              label={
                snow.reportedDepthAt
                  ? t.snowReportedAt(pointLabel(snow.reportedDepthAt, locale))
                  : t.snowReportedDepth
              }
            >
              <strong data-snow-reported>{fmtCm(snow.reportedDepthCm)}</strong>
            </Value>
          ) : (
            <>
              <Value label={t.modelEstimate(t.snowSummitDepth)}>
                <strong data-snow-summit>{fmtCm(snow.summitDepthCm)}</strong>
              </Value>
              <Value label={t.modelEstimate(t.snowBaseDepth)}>
                <strong data-snow-base>{fmtCm(snow.baseDepthCm)}</strong>
              </Value>
            </>
          )}
          {status}
        </span>
        <Value label={t.modelEstimate(t.snowNew24h)}>
          <strong data-snow-new>{fmtCm(snow.newSnowCm)}</strong>
        </Value>
        <Value label={t.snowTempForecast(snow.elevationM)}>
          <strong data-snow-temp>{fmtTempC(snow.temperatureC)}</strong>
        </Value>
      </div>
      <div className="mt-1 flex flex-col gap-y-0.5 text-[11px] text-muted-foreground">
        <span>
          <span data-snow-source>
            {t.snowDepthWord}: {sourceLabel(snow.source, t)}
          </span>
          {snow.depthSource !== null && (
            <time data-snow-as-of dateTime={snow.asOf}>
              {" "}
              · {at(snow.asOf)}
            </time>
          )}
        </span>
        <span data-snow-other-sources>
          {t.snowNew24h}: {sourceLabel(snow.newSnowSource, t)} · {t.snowTemp}:{" "}
          {sourceLabel(snow.temperatureSource, t)}
          <time dateTime={snow.temperatureAsOf}>
            {" "}
            · {at(snow.temperatureAsOf)}
          </time>
        </span>
      </div>
    </div>
  );
}
