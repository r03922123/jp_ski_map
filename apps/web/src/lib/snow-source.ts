/** What the API's source names say about a number: who gave it, and as what. */
export type SourceKind = "reported" | "model" | "forecast";

const SOURCES: Record<string, { kind: SourceKind; provider: string }> = {
  "Reported by the resort (hakubavalley.com)": {
    kind: "reported",
    provider: "hakubavalley.com",
  },
  "Reported depth (Weathernews)": { kind: "reported", provider: "Weathernews" },
  "Reported (SURF&SNOW)": { kind: "reported", provider: "SURF&SNOW" },
  "Weathernews forecast": { kind: "forecast", provider: "Weathernews" },
  // Open-Meteo is a weather model whichever way the API names it
  "Open-Meteo model estimate": { kind: "model", provider: "Open-Meteo" },
  "Open-Meteo forecast": { kind: "model", provider: "Open-Meteo" },
};

/** Null for "No depth data" and names we don't know: those get no label, never a wrong one. */
export const readSource = (source: string | null | undefined) =>
  (source && SOURCES[source]) || null;

const STALE_MS = 90 * 60 * 1000;

/** Older than 90 minutes (DESIGN.md). Before the clock is read, after mount, nothing is. */
export const isStale = (at: string | null | undefined, now: Date): boolean =>
  at != null && now.getTime() > 0 && now.getTime() - Date.parse(at) > STALE_MS;

/**
 * One label per source, from its oldest value's time to its newest's: a column's numbers come
 * from many pages. One time alone would contradict the resorts that reported at another.
 */
export function timesBySource(
  values: {
    source: string | null | undefined;
    at: string | null | undefined;
  }[],
): { source: string; at: string; until: string }[] {
  const times = new Map<string, { at: string; until: string }>();
  for (const { source, at } of values) {
    if (!source || !at) continue;
    const known = times.get(source) ?? { at, until: at };
    times.set(source, {
      at: Date.parse(at) < Date.parse(known.at) ? at : known.at,
      until: Date.parse(at) > Date.parse(known.until) ? at : known.until,
    });
  }
  return [...times].map(([source, span]) => ({ source, ...span }));
}

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "07:00" today, "21 Dec 07:00" (12/21 07:00) on another day, both in Hakuba time. */
export function sourceTime(
  iso: string,
  now: Date,
  locale: "en" | "ja" = "en",
): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const read = (d: Date) =>
    Object.fromEntries(parts.formatToParts(d).map((p) => [p.type, p.value]));
  const [a, n] = [read(at), read(now)];
  const clock = `${a.hour}:${a.minute}`;
  // the epoch until the clock is read after mount
  const today = now.getTime() === 0 || (a.day === n.day && a.month === n.month);
  if (today) return clock;
  return locale === "ja"
    ? `${a.month}/${a.day} ${clock}`
    : `${a.day} ${MONTHS[Number(a.month) - 1]} ${clock}`;
}
