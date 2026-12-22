"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Hero } from "@/components/HeroMarker";
import { stampMoment } from "@/lib/game/stamp-moment";
import { useI18n } from "@/lib/i18n";

/** "Stamp earned" (SPEC-progression): a dialog box with the riding hero, announced politely. */
export function StampMoment() {
  const { t } = useI18n();
  const moment = useSyncExternalStore(
    stampMoment.subscribe,
    stampMoment.get,
    () => null,
  );
  useEffect(() => {
    if (!moment) return;
    const id = setTimeout(() => stampMoment.dismiss(), 8000);
    // Escape dismisses it, like the app's other pop-ups
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stampMoment.dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(id);
      document.removeEventListener("keydown", onKey);
    };
  }, [moment]);
  return (
    <output
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-1/4 z-30 flex justify-center px-4"
    >
      {moment && (
        <span className="surface pointer-events-auto rounded-[12px] flex items-center gap-3 px-4 py-3">
          <Hero pose="ride" alt="" scale={2} />
          <span className="flex flex-col">
            <span className="text-lg">{t.stampEarned}</span>
            <span>
              {moment.name} · {t.worldN(moment.world)}
            </span>
          </span>
          <button
            type="button"
            onClick={() => stampMoment.dismiss()}
            className="ml-2 rounded-full bg-primary px-4 py-1 font-medium text-primary-foreground shadow-sm"
          >
            OK
          </button>
        </span>
      )}
    </output>
  );
}
