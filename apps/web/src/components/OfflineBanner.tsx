"use client";

import { WifiOff } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useOffline, useServiceWorker } from "@/lib/offline";
import { useResortSnow } from "@/lib/snow-contract";
import { sourceSpan, timesBySource } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";

/** Offline, the snow on screen is a saved copy: when the resorts reported it, with its day once that has passed. */
export function OfflineBanner() {
  useServiceWorker();
  const offline = useOffline();
  const { items } = useResortSnow();
  const now = useNow(60_000);
  const { locale, t } = useI18n();
  if (!offline) return null;

  const reported = items.filter((s) => s.depthSource === "reported");
  // one span over every source
  const [span] = timesBySource(
    (reported.length ? reported : items).map((s) => ({
      source: "any",
      at: s.asOf,
    })),
  );
  return (
    <output
      data-offline-banner
      // a 28 px strip under the clock; globals.css moves everything below it down
      className="fixed inset-x-0 top-0 z-40 flex h-[calc(28px+env(safe-area-inset-top,0px))] items-center justify-center gap-1.5 bg-[#fff4d6] pt-[env(safe-area-inset-top,0px)] text-[13px] font-semibold text-[#5c3f00]"
    >
      <WifiOff size={14} aria-hidden />
      <span>
        {span
          ? t.offlineSnowAsOf(sourceSpan(span, now, locale))
          : t.offlineNoTimestamp}
      </span>
    </output>
  );
}
