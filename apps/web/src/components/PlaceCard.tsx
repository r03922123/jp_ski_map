"use client";

import { CornerUpRight } from "lucide-react";
import { SaveButton } from "@/components/SaveButton";
import type { PlaceInput } from "@/lib/saved-places";

/**
 * A previewed search result offers explicit start and destination actions.
 * The existing origin card also provides its Directions and Save actions.
 */
export function PlaceCard({
  place,
  onDirections,
  onStart,
  onBus,
  onClose,
}: {
  place: PlaceInput;
  onDirections: () => void;
  onBus?: () => void;
  onStart?: () => void;
  onClose?: () => void;
}) {
  return (
    <fieldset
      aria-label={onStart ? "Selected place" : "From here"}
      className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
    >
      {onStart && (
        <>
          <div className="flex w-full items-center justify-between gap-2 px-2">
            <span className="min-w-0 font-medium text-sm">{place.name}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close selected place"
              className="min-h-11 w-11 shrink-0 rounded-full text-muted-foreground hover:bg-muted"
            >
              ✕
            </button>
          </div>
          <button
            type="button"
            onClick={onStart}
            className="min-h-11 rounded-full px-3 text-xs font-semibold text-primary hover:bg-muted"
          >
            Use as start
          </button>
        </>
      )}
      <button
        type="button"
        className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
        onClick={onDirections}
      >
        <CornerUpRight aria-hidden="true" className="size-4" />
        {onStart ? "Directions here" : "Directions"}
      </button>
      {onBus && (
        <button
          type="button"
          className="min-h-11 px-2 text-sm font-medium text-primary"
          onClick={onBus}
        >
          Buses from here
        </button>
      )}
      <SaveButton place={place} className="ml-auto" />
    </fieldset>
  );
}
