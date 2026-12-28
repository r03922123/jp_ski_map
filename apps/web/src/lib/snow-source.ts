/** What the API's source names say about a number: who gave it, and as what. */
type SourceKind = "reported" | "model" | "forecast";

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

export const STALE_MS = 90 * 60 * 1000;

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

const read = (d: Date) =>
  Object.fromEntries(parts.formatToParts(d).map((p) => [p.type, p.value]));

/** On this day in Hakuba. Before the clock is read, after mount, every time is. */
export const isToday = (iso: string, now: Date): boolean => {
  const at = new Date(iso);
  if (now.getTime() === 0 || Number.isNaN(at.getTime())) return true;
  const [a, n] = [read(at), read(now)];
  return a.day === n.day && a.month === n.month;
};

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "07:00" today, "21 Dec 07:00" (12/21 07:00) on another day, both in Hakuba time. */
export function sourceTime(
  iso: string,
  now: Date,
  locale: "en" | "ja" = "en",
): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const a = read(at);
  const clock = `${a.hour}:${a.minute}`;
  if (isToday(iso, now)) return clock;
  return locale === "ja"
    ? `${a.month}/${a.day} ${clock}`
    : `${a.day} ${MONTHS[Number(a.month) - 1]} ${clock}`;
}

/** "07:00–16:09", "28 Dec 06:59–16:09", "27 Dec 16:09–28 Dec 06:59": a day is said once. */
export function sourceSpan(
  { at, until }: { at: string; until: string },
  now: Date,
  locale: "en" | "ja" = "en",
): string {
  const [from, to] = [at, until].map((iso) => sourceTime(iso, now, locale));
  if (from === to) return from;
  const day = from.slice(0, -5);
  return `${from}–${day && to.startsWith(day) ? to.slice(day.length) : to}`;
}
