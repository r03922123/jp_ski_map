"use client";

import { cn } from "cn";
import { useState } from "react";
import { ListPicker } from "@/components/ListPicker";
import { useI18n } from "@/lib/i18n";
import { shownName } from "@/lib/place-name";
import { isSaved, type PlaceInput, useSaved } from "@/lib/saved-places";

/** Google's "Save": ☆ until the place is in any list (or is My hotel), then ★. */
export function SaveButton({
  place,
  className,
}: {
  place: PlaceInput;
  className?: string;
}) {
  const { locale, t } = useI18n();
  const saved = isSaved(useSaved(), place.id);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={(saved ? t.savedPlace : t.savePlace)(
          shownName(place, locale, t),
        )}
        aria-pressed={saved}
        aria-haspopup="dialog"
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full text-lg hover:bg-muted",
          saved ? "text-amber-500" : "text-muted-foreground",
          className,
        )}
        onClick={() => setOpen(true)}
      >
        {saved ? "★" : "☆"}
      </button>
      {open && <ListPicker place={place} onClose={() => setOpen(false)} />}
    </>
  );
}
