import type { ResortSkiDays, SkiDay } from "@/lib/api";

type Segment = SkiDay["overnight"];
export type SnowEstimate = Segment["estimates"][number];

/** What each forecast says for a night or a day; an answer saved before 2026-12-29 has only its first. */
export const estimatesOf = (s: Segment): SnowEstimate[] =>
  (s.estimates as SnowEstimate[] | undefined) ??
  (s.source && s.snowCm !== null && s.asOf
    ? [{ source: s.source, snowCm: s.snowCm, asOf: s.asOf }]
    : []);

/**
 * What the app says of a night or a day, on a card or in a sum: once it is under way the hours
 * still to come, which are the ones the hourly strip lists; else all of it. An answer saved before
 * 2026-12-30 has only all.
 */
export const shownOf = (s: Segment): Segment =>
  s.ahead ? { ...s, ...s.ahead } : s;

/** From the lowest forecast to the highest; null when nobody covers it. */
export function snowRange(s: Segment): { low: number; high: number } | null {
  const cm = estimatesOf(s).map((e) => e.snowCm);
  return cm.length > 0 ? { low: Math.min(...cm), high: Math.max(...cm) } : null;
}

/** A night that is over: its snow has fallen, so a sum of the snow to come leaves it out. */
export const nightIsOver = (d: SkiDay, now: Date) =>
  Date.parse(d.overnight.end) <= now.getTime();

const cmFrom = (s: Segment, source: string) =>
  estimatesOf(shownOf(s)).find((e) => e.source === source);

/**
 * Three ski days, night and day together, all from one forecast: the one that covers the most
 * of them. Two forecasts can differ by half, so a night from one and a day from the other, or
 * two bars from two of them, would compare the forecasts and not the days. A day it doesn't
 * cover whole is null, never the smaller sum. Only snow to come counts: of what is under way the
 * hours the card gives (`shownOf`), and nothing of a night that is over.
 */
export function threeDays(
  days: ResortSkiDays | undefined,
  now: Date,
): {
  source: string | null;
  asOf: string | null;
  cm: (number | null)[];
} {
  const three = [0, 1, 2].map((i) => {
    const d = days?.days[i];
    // an answer kept since before: that day has no snow to come
    return d && Date.parse(d.daytime.end) <= now.getTime() ? undefined : d;
  });
  const all = three.flatMap((d) =>
    d
      ? (nightIsOver(d, now) ? [d.daytime] : [d.overnight, d.daytime]).flatMap(
          (s) => estimatesOf(shownOf(s)),
        )
      : [],
  );
  const columns = [...new Set(all.map((e) => e.source))].map((source) => ({
    source,
    asOf: all.find((e) => e.source === source)?.asOf ?? null,
    cm: three.map((d) => {
      if (d && nightIsOver(d, now))
        return cmFrom(d.daytime, source)?.snowCm ?? null;
      const night = d && cmFrom(d.overnight, source);
      const day = d && cmFrom(d.daytime, source);
      return night && day ? night.snowCm + day.snowCm : null;
    }),
  }));
  const known = (c: (number | null)[]) => c.filter((v) => v !== null).length;
  const best = columns.toSorted((a, b) => known(b.cm) - known(a.cm))[0];
  return best && known(best.cm) > 0
    ? best
    : { source: null, asOf: null, cm: [null, null, null] };
}
