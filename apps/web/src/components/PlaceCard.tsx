"use client";

import { CornerUpRight } from "lucide-react";
import { SaveButton } from "@/components/SaveButton";
import { SnowSummaryBlock } from "@/components/SnowSummaryBlock";
import type { Resort } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { PlaceInput } from "@/lib/saved-places";
import type { ResortSnow } from "@/lib/snow-contract";

/**
 * A previewed search result offers explicit start and destination actions.
 * When the place is a resort, it shows the same T1 richness (lifts, elevation,
 * vertical drop, labeled ResortSnow, and open/closed status).
 */
export function PlaceCard({
  place,
  resort = null,
  snow = null,
  isOpen = null,
  onDirections,
  onStart,
  onBus,
  onClose,
}: {
  place: PlaceInput;
  resort?: Resort | null;
  snow?: ResortSnow | null;
  isOpen?: boolean | null;
  onDirections: () => void;
  onBus?: () => void;
  onStart?: () => void;
  onClose?: () => void;
}) {
  const { locale, t } = useI18n();
  const stats = resort?.stats;
  const totalLifts =
    stats != null ? (stats.gondolas ?? 0) + (stats.chairLifts ?? 0) : null;
  const displayName =
    resort && locale === "ja" && resort.name.ja ? resort.name.ja : place.name;

  return (
    <fieldset
      aria-label={onStart ? "Selected place" : "From here"}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      {onStart && (
        <div className="flex w-full items-center justify-between gap-2 px-2">
          <span className="min-w-0 font-medium text-sm">{displayName}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeSelectedPlace}
            className="min-h-11 w-11 shrink-0 rounded-full text-muted-foreground hover:bg-muted"
          >
            ✕
          </button>
        </div>
      )}
      {resort && (
        <div
          data-place-card-resort={resort.id}
          className="space-y-1.5 px-2 text-xs"
        >
          {stats && (
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums">
              <div className="flex justify-between gap-1">
                <dt className="text-muted-foreground">{t.lifts}</dt>
                <dd className="m-0 font-medium">
                  {totalLifts != null ? `${totalLifts}` : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-1">
                <dt className="text-muted-foreground">{t.verticalDrop}</dt>
                <dd className="m-0 font-medium">
                  {stats.verticalM != null ? `${stats.verticalM} m` : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-1">
                <dt className="text-muted-foreground">{t.baseElevation}</dt>
                <dd className="m-0 font-medium">
                  {stats.baseElevationM != null
                    ? `${stats.baseElevationM} m`
                    : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-1">
                <dt className="text-muted-foreground">{t.summitElevation}</dt>
                <dd className="m-0 font-medium">
                  {stats.topElevationM != null
                    ? `${stats.topElevationM} m`
                    : "—"}
                </dd>
              </div>
            </dl>
          )}
          {snow && <SnowSummaryBlock snow={snow} isOpen={isOpen} compact />}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {onStart && (
          <button
            type="button"
            onClick={onStart}
            className="min-h-11 rounded-full px-3 text-xs font-semibold text-primary hover:bg-muted"
          >
            {t.useAsStart}
          </button>
        )}
        <button
          type="button"
          className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
          onClick={onDirections}
        >
          <CornerUpRight aria-hidden="true" className="size-4" />
          {onStart ? t.directionsHere : t.directions}
        </button>
        {onBus && (
          <button
            type="button"
            className="min-h-11 px-2 text-sm font-medium text-primary"
            onClick={onBus}
          >
            {t.busesFromHere}
          </button>
        )}
        <SaveButton place={place} className="ml-auto" />
      </div>
    </fieldset>
  );
}
