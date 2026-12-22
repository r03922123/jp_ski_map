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
      // a 28 px strip under the clock; globals.css moves everything below it down
      className="fixed inset-x-0 top-0 z-40 flex h-[calc(28px+env(safe-area-inset-top,0px))] items-center justify-center gap-1.5 bg-[#fff4d6] pt-[env(safe-area-inset-top,0px)] text-[13px] font-semibold text-[#5c3f00]"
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
