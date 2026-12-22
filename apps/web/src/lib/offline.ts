"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const CACHED_AT_KEY = "hakuba:cached-as-of";

/** Once the page is quiet, save the valley's terrain (2.9 MB) for offline, unless on data saver. */
function saveTerrainWhenIdle() {
  const link = (navigator as { connection?: { saveData?: boolean } })
    .connection;
  if (link?.saveData) return;
  void navigator.serviceWorker.ready.then((reg) =>
    setTimeout(
      () => reg.active?.postMessage({ type: "HAKUBA_SAVE_TERRAIN" }),
      5000,
    ),
  );
}

function formatHHMM(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function recordCacheTimestamp(iso: string = new Date().toISOString()) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CACHED_AT_KEY, iso);
  } catch {
    // ignore storage errors
  }
}

export function readCacheTimestamp(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CACHED_AT_KEY);
  } catch {
    return null;
  }
}

function onConnection(changed: () => void) {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

/** Whether the phone has no connection now. */
export const useOffline = () =>
  useSyncExternalStore(
    onConnection,
    () => !navigator.onLine,
    () => false,
  );

/**
 * Registers /sw.js and tracks online/offline status + "cached as of HH:MM".
 */
export function useOfflineStatus() {
  const [offline, setOffline] = useState(false);
  const [cachedAsOfHHMM, setCachedAsOfHHMM] = useState<string | null>(null);

  useEffect(() => {
    setOffline(!navigator.onLine);
    const existing = readCacheTimestamp();
    if (existing) setCachedAsOfHHMM(formatHHMM(existing));

    // back online fetched nothing yet: the saved time stays until something is
    const onOnline = () => setOffline(false);
    const onOffline = () => {
      setOffline(true);
      const ts = readCacheTimestamp();
      if (ts) setCachedAsOfHHMM(formatHHMM(ts));
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const onSwMessage = (e: MessageEvent) => {
      if (
        e.data?.type === "HAKUBA_CACHE_UPDATED" &&
        typeof e.data.timestamp === "string"
      ) {
        recordCacheTimestamp(e.data.timestamp);
        setCachedAsOfHHMM(formatHHMM(e.data.timestamp));
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(saveTerrainWhenIdle)
        .catch(() => {
          // SW registration may be blocked in restricted contexts
        });
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, []);

  return { offline, cachedAsOfHHMM };
}
