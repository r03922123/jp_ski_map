"use client";

import { WifiOff } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useOfflineStatus } from "@/lib/offline";

export function OfflineBanner() {
  const { offline, cachedAsOfHHMM } = useOfflineStatus();
  const { t } = useI18n();
  if (!offline) return null;

  return (
    <output
      data-offline-banner
      className="fixed bottom-[calc(0.75rem+var(--safe-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50/95 px-3 py-1.5 text-xs font-semibold text-amber-950 shadow-md backdrop-blur-sm"
    >
      <WifiOff size={14} aria-hidden />
      <span>
        {cachedAsOfHHMM
          ? t.offlineCachedAsOf(cachedAsOfHHMM)
          : t.offlineNoTimestamp}
      </span>
    </output>
  );
}
