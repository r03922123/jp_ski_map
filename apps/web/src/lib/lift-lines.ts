import { useEffect, useState } from "react";
import type { ResortSnow } from "@/lib/api";
import { readSource } from "@/lib/snow-source";

type Lifts = ResortSnow["lifts"];
const day = (ms: number) => Math.floor((ms + 9 * 3600000) / 86400000);

export function currentLifts(lifts: Lifts, now: Date) {
  if (!lifts) return null;
  const at = Date.parse(lifts.asOf),
    ms = now.getTime();
  if (!(at <= ms && day(at) === day(ms))) return null;
  return lifts.validUntil == null || ms < Date.parse(lifts.validUntil)
    ? lifts
    : null;
}

// Re-evaluate at the first deadline even when the browser reuses a cached response.
export function useLiftClock(rows?: Iterable<ResortSnow>) {
  const [now, setNow] = useState(new Date(0));
  let next = (day(now.getTime()) + 1) * 86400000 - 9 * 3600000;
  let latest = 0;
  for (const s of rows ?? []) {
    latest = Math.max(latest, Date.parse(s.lifts?.asOf ?? "") || 0);
    const end = Date.parse(s.lifts?.validUntil ?? "");
    if (end > now.getTime()) next = Math.min(next, end);
  }
  useEffect(() => {
    const tick = () => setNow(new Date());
    if (latest > now.getTime() && latest <= Date.now()) tick();
    const timer = setTimeout(tick, Math.max(0, next - Date.now()));
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [next, latest, now]);
  return now;
}

export type LineLights = Map<string, "all" | "none">;
export function lineLights(rows: Iterable<ResortSnow>, now: Date): LineLights {
  const lights: LineLights = new Map();
  for (const s of rows) {
    const lifts = currentLifts(s.lifts, now);
    if (
      !lifts?.validUntil ||
      readSource(lifts.source)?.provider !== "hakubavalley.com"
    )
      continue;
    for (const row of lifts.records ?? []) {
      if (
        !row.lineId ||
        row.source !== lifts.source ||
        row.asOf !== lifts.asOf ||
        row.status !== row.reportedStatus
      )
        continue;
      if (row.status === "OPEN" || row.status === "CLOSED")
        lights.set(
          s.resortId + ":" + row.lineId,
          row.status === "OPEN" ? "all" : "none",
        );
    }
  }
  return lights;
}
