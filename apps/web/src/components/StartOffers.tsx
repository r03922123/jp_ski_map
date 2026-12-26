"use client";

import { Hotel, LocateFixed } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const OFFER =
  "flex min-h-11 min-w-0 items-center gap-1.5 rounded-full border bg-background px-3 text-xs font-semibold text-primary hover:bg-muted disabled:opacity-60";

/**
 * Under an empty From box: the ways to fill it without typing. Nothing is filled in by
 * itself, because the app doesn't know where the trip starts.
 */
export function StartOffers({
  hotel,
  onHotel,
  onLocate,
  locating,
  error,
}: {
  /** My hotel's name, when one is saved */
  hotel: string | null;
  onHotel: () => void;
  onLocate: () => void;
  locating: boolean;
  error: string | null;
}) {
  const { t } = useI18n();
  return (
    <div data-start-offers className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={onLocate}
        disabled={locating}
        className={OFFER}
      >
        <LocateFixed aria-hidden="true" className="size-4 shrink-0" />
        {t.useMyLocation}
      </button>
      {hotel !== null && (
        <button type="button" onClick={onHotel} className={OFFER}>
          <Hotel aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">
            {t.chipMyHotel} · {hotel}
          </span>
        </button>
      )}
      {error && <output className="text-destructive text-xs">{error}</output>}
    </div>
  );
}
