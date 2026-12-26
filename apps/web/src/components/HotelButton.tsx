"use client";

import { Check, Hotel } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  findPlace,
  type PlaceInput,
  savedStore,
  setHotel,
  useSaved,
} from "@/lib/saved-places";
import { cn } from "@/lib/utils";

/**
 * Makes this place My hotel, the start of every trip that has none, or takes that back. The
 * same setting as in Save's list, where nobody looked for it (physical test, 2026-12-23).
 */
export function HotelButton({
  place,
  className,
}: {
  place: PlaceInput;
  className?: string;
}) {
  const { t } = useI18n();
  const isHotel = findPlace(useSaved(), place.id)?.label === "hotel";
  return (
    <button
      type="button"
      data-set-hotel=""
      aria-pressed={isHotel}
      title={t.hotelIsStart}
      onClick={() =>
        savedStore.update((s) => setHotel(s, isHotel ? null : place))
      }
      className={cn(
        "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border bg-background px-3 text-xs font-semibold hover:bg-muted aria-pressed:border-primary aria-pressed:text-primary",
        className,
      )}
    >
      {isHotel ? (
        <Check aria-hidden="true" className="size-4" />
      ) : (
        <Hotel aria-hidden="true" className="size-4" />
      )}
      {t.setAsHotel}
    </button>
  );
}
