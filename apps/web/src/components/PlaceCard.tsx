"use client";

import { cn } from "cn";
import { ChevronRight, CornerUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { GoogleMapsLinks } from "@/components/GoogleMapsLinks";
import { HotelButton } from "@/components/HotelButton";
import { ResortStatus } from "@/components/ResortCard";
import { SaveButton } from "@/components/SaveButton";
import { minus } from "@/components/SkiDayStrip";
import type { Resort } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { shownName } from "@/lib/place-name";
import type { PlaceInput } from "@/lib/saved-places";
import { fmtCm, headlineDepth, type ResortSnow } from "@/lib/snow-contract";

const QUIET =
  "min-h-11 rounded-full px-2.5 text-xs font-semibold text-primary hover:bg-muted";

/** The number first and larger, then what it is. */
function Figure({ value, children }: { value: string; children: ReactNode }) {
  return (
    <span>
      <strong className="text-[15px] text-foreground">{value}</strong>{" "}
      {children}
    </span>
  );
}

/**
 * What to do with a searched place, or with the start. A resort adds one line, the numbers its
 * own page opens with, and the line opens that page (SPEC-web-app v1.38): the lifts, heights
 * and sources are there. The search box above names the place and clears it.
 */
export function PlaceCard({
  place,
  resort = null,
  snow = null,
  isOpen = null,
  onDetails,
  onDirections,
  onStart,
  onBus,
}: {
  place: PlaceInput;
  resort?: Resort | null;
  snow?: ResortSnow | null;
  isOpen?: boolean | null;
  /** open the resort's page */
  onDetails?: () => void;
  onDirections: () => void;
  onBus?: () => void;
  onStart?: () => void;
}) {
  const { locale, t } = useI18n();
  const depth = headlineDepth(snow);

  return (
    <fieldset
      aria-label={onStart ? t.selectedPlace : t.fromHere}
      className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0"
    >
      {(resort || onStart) && (
        <div className="flex items-center">
          {resort ? (
            <button
              type="button"
              data-place-card-resort={resort.id}
              onClick={onDetails}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-xl px-2 py-0.5 text-left hover:bg-muted"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold text-sm">
                    {locale === "ja" ? resort.name.ja : resort.name.en}
                  </span>
                  <ResortStatus
                    isOpen={isOpen}
                    lifts={snow?.lifts ?? null}
                    className="py-0.5 text-[11px]"
                  />
                </span>
                {/* no "0" for what nobody knows: a missing number is left out */}
                <span className="flex flex-wrap items-baseline gap-x-3 text-muted-foreground text-xs tabular-nums">
                  {depth && (
                    <Figure value={fmtCm(depth.cm)}>
                      {depth.reported
                        ? t.sortDepth
                        : `${t.depthAtSummit} · ${t.estShort}`}
                    </Figure>
                  )}
                  {snow?.temperatureC != null && (
                    <Figure value={`${minus(snow.temperatureC)}°`}>
                      {t.summitWord}
                    </Figure>
                  )}
                </span>
              </span>
              <span className="sr-only">{t.fullReport}</span>
              <ChevronRight
                aria-hidden="true"
                className="size-5 shrink-0 text-muted-foreground"
              />
            </button>
          ) : (
            // the box cuts a long name short
            <span className="min-w-0 flex-1 px-2 font-semibold text-sm">
              {shownName(place, locale, t)}
            </span>
          )}
          <SaveButton place={place} />
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <button
          type="button"
          className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
          onClick={onDirections}
        >
          <CornerUpRight aria-hidden="true" className="size-4" />
          {onStart ? t.directionsHere : t.directions}
        </button>
        {onStart && (
          <button type="button" onClick={onStart} className={QUIET}>
            {t.useAsStart}
          </button>
        )}
        {onBus && (
          <button type="button" onClick={onBus} className={QUIET}>
            {t.busesFromHere}
          </button>
        )}
        <HotelButton
          place={place}
          // on a phone a resort is one line here; its page has the button
          className={resort ? "max-md:hidden" : undefined}
        />
        {!resort && !onStart && (
          <SaveButton place={place} className="ml-auto" />
        )}
      </div>
      {place.kind === "lodging" && (
        <GoogleMapsLinks
          coord={place.coord}
          // a start's card stays over the map while you look around: no third row on a phone
          className={cn("px-2", !onStart && "max-md:hidden")}
        />
      )}
    </fieldset>
  );
}
