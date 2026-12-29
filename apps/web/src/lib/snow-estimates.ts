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
 * What a card says of a night or a day: once it is under way the hours still to come, which are
 * the ones the hourly strip lists; else all of it. An answer saved before 2026-12-30 has only all.
 */
export const shownOf = (s: Segment): Segment =>
  s.ahead ? { ...s, ...s.ahead } : s;

/** From the lowest forecast to the highest; null when nobody covers it. */
export function snowRange(s: Segment): { low: number; high: number } | null {
  const cm = estimatesOf(s).map((e) => e.snowCm);
  return cm.length > 0 ? { low: Math.min(...cm), high: Math.max(...cm) } : null;
}

const cmFrom = (s: Segment, source: string) =>
  estimatesOf(s).find((e) => e.source === source);

/**
 * Three ski days, night and day together, all from one forecast: the one that covers the most
 * of them. Two forecasts can differ by half, so a night from one and a day from the other, or
 * two bars from two of them, would compare the forecasts and not the days. A day it doesn't
 * cover whole is null, never the smaller sum.
 */
export function threeDays(days: ResortSkiDays | undefined): {
  source: string | null;
  asOf: string | null;
  cm: (number | null)[];
} {
  const three = [0, 1, 2].map((i) => days?.days[i]);
  const all = three.flatMap((d) =>
    d ? [...estimatesOf(d.overnight), ...estimatesOf(d.daytime)] : [],
  );
  const columns = [...new Set(all.map((e) => e.source))].map((source) => ({
    source,
    asOf: all.find((e) => e.source === source)?.asOf ?? null,
    cm: three.map((d) => {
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
