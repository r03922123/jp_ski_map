"use client";

import { useEffect, useSyncExternalStore } from "react";

/** Once the page is quiet, save the valley's terrain (6.8 MB) for offline, unless on data saver. */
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

/** Registers /sw.js, named after this build so that each build has an app shell of its own. */
export function useServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register(`/sw.js?build=${process.env.NEXT_PUBLIC_BUILD_ID}`)
      .then(saveTerrainWhenIdle)
      .catch(() => {
        // SW registration may be blocked in restricted contexts
      });
  }, []);
}
