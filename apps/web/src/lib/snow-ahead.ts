import type { ResortSkiDays } from "@/lib/api";
import { headlineNewSnow, type ResortSnow } from "@/lib/snow-contract";
import { estimatesOf } from "@/lib/snow-estimates";

export type CmRange = { low: number; high: number };

/** The valley's snow of one ski day to come, night and day together (SPEC-hakuba-table T12). */
export type SnowAhead = {
  date: string;
  byResort: Map<string, CmRange>;
  from: { source: string; at: string }[];
};

const DAYS = 3;

/**
 * The next ski days, each resort from its lowest forecast to its highest. Night and day are
 * added within one forecast, and all resorts are read by the same ones: those that cover every
 * resort, else the one that covers most. Otherwise the map would compare forecasts, not resorts.
 */
export function snowAhead(all: ResortSkiDays[], now: Date): SnowAhead[] {
  const dates = [
    ...new Set(
      all.flatMap((r) =>
        r.days
          .filter((d) => Date.parse(d.daytime.end) > now.getTime())
          .map((d) => d.date),
      ),
    ),
  ].sort();
  return dates.slice(0, DAYS).flatMap((date) => {
    const bySource = new Map<string, { at: string; cm: Map<string, number> }>();
    for (const { resortId, days } of all) {
      const day = days.find((d) => d.date === date);
      if (!day) continue;
      for (const night of estimatesOf(day.overnight)) {
        const rest = estimatesOf(day.daytime).find(
          (e) => e.source === night.source,
        );
        if (!rest) continue; // half a day is not the smaller sum
        const column = bySource.get(night.source) ?? {
          at: night.asOf,
          cm: new Map(),
        };
        column.cm.set(resortId, night.snowCm + rest.snowCm);
        bySource.set(night.source, column);
      }
    }
    const columns = [...bySource].sort(([, a], [, b]) => b.cm.size - a.cm.size);
    if (columns.length === 0) return [];
    const covered = new Set(columns.flatMap(([, c]) => [...c.cm.keys()]));
    const whole = columns.filter(([, c]) => c.cm.size === covered.size);
    const used = whole.length > 0 ? whole : columns.slice(0, 1);
    return [
      {
        date,
        byResort: new Map(
          [...used[0][1].cm.keys()].map((id) => {
            const cm = used.map(([, c]) => c.cm.get(id) as number);
            return [id, { low: Math.min(...cm), high: Math.max(...cm) }];
          }),
        ),
        from: used.map(([source, { at }]) => ({ source, at })),
      },
    ];
  });
}

/** One number to colour and rank a range by. */
export const middleOf = (range: CmRange | undefined): number | null =>
  range ? (range.low + range.high) / 2 : null;

const MOST = 3;

/**
 * The resorts with the most snow, at most three: of what they report as soon as one does, as in
 * the table's line, else of the model's. Less than a centimetre is no reason to go anywhere.
 */
export function mostSnow(snow: ResortSnow[], ahead: SnowAhead | null) {
  const known = ahead
    ? [...ahead.byResort].map(([id, range]) => ({
        id,
        cm: middleOf(range) ?? 0,
        reported: false,
      }))
    : snow.flatMap((s) => {
        const fresh = headlineNewSnow(s);
        return fresh ? [{ id: s.resortId, ...fresh }] : [];
      });
  const reported = known.some((k) => k.reported);
  return known
    .filter((k) => k.reported === reported && k.cm >= 1)
    .sort((a, b) => b.cm - a.cm)
    .slice(0, MOST)
    .map((k) => k.id);
}
