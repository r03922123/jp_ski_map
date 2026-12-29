import type { ResortSkiDays } from "@/lib/api";
import { headlineNewSnow, type ResortSnow } from "@/lib/snow-contract";
import { estimatesOf, nightIsOver, shownOf } from "@/lib/snow-estimates";

export type CmRange = { low: number; high: number };

/** The valley's snow of one ski day to come (SPEC-hakuba-table T12). */
export type SnowAhead = {
  date: string;
  /** night and day together, or today's daytime alone */
  part: "whole" | "daytime";
  /** a night or day under way counts from here, as on the card; null when none is */
  since: string | null;
  byResort: Map<string, CmRange>;
  from: { source: string; at: string }[];
};

const DAYS = 3;

/** When the day begins in Hakuba. */
const midnight = (date: string) => Date.parse(`${date}T00:00:00+09:00`);

/**
 * The next ski days, each resort from its lowest forecast to its highest. Night and day are
 * added within one forecast, and all resorts are read by the same ones: those that cover every
 * resort, else the one that covers most. Otherwise the map would compare forecasts, not resorts.
 *
 * Some forecasts keep no hours that are over, so today's night can't be added to them: today
 * the daytime alone is taken if more of them have it, lest 21 cm go unsaid. Not the evening before,
 * when tonight's snow is what matters.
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
    // a night that is over has no snow to come
    const over = all.some((r) =>
      r.days.some((d) => d.date === date && nightIsOver(d, now)),
    );
    const whole = over ? null : compared(all, date, "whole");
    const begun = midnight(date) <= now.getTime();
    const daytime = begun ? compared(all, date, "daytime") : null;
    const best =
      daytime && daytime.from.length > (whole?.from.length ?? 0)
        ? daytime
        : whole;
    return best ? [best] : [];
  });
}

/** All resorts on one day by the same forecasts; null when none has it. */
function compared(
  all: ResortSkiDays[],
  date: string,
  part: SnowAhead["part"],
): SnowAhead | null {
  const bySource = new Map<string, { at: string; cm: Map<string, number> }>();
  let since: string | null = null;
  for (const { resortId, days } of all) {
    const day = days.find((d) => d.date === date);
    if (!day) continue;
    const running = part === "whole" ? day.overnight.ahead : null;
    since ??= (running ?? day.daytime.ahead)?.start ?? null;
    const nights = estimatesOf(shownOf(day.overnight));
    for (const { source, asOf, snowCm } of estimatesOf(shownOf(day.daytime))) {
      const night = nights.find((e) => e.source === source);
      if (part === "whole" && !night) continue; // half a day is not the smaller sum
      const column = bySource.get(source) ?? { at: asOf, cm: new Map() };
      column.cm.set(
        resortId,
        snowCm + (part === "whole" ? (night?.snowCm ?? 0) : 0),
      );
      bySource.set(source, column);
    }
  }
  const columns = [...bySource].sort(([, a], [, b]) => b.cm.size - a.cm.size);
  if (columns.length === 0) return null;
  const covered = new Set(columns.flatMap(([, c]) => [...c.cm.keys()]));
  const everywhere = columns.filter(([, c]) => c.cm.size === covered.size);
  const used = everywhere.length > 0 ? everywhere : columns.slice(0, 1);
  return {
    date,
    part,
    since,
    byResort: new Map(
      [...used[0][1].cm.keys()].map((id) => {
        const cm = used.map(([, c]) => c.cm.get(id) as number);
        return [id, { low: Math.min(...cm), high: Math.max(...cm) }];
      }),
    ),
    from: used.map(([source, { at }]) => ({ source, at })),
  };
}

/**
 * When a day last began, or its night or daytime last ended, 0 before the first: `snowAhead` says the same from
 * one such turn to the next, so the table needn't be drawn again each minute.
 */
export const lastTurn = (all: ResortSkiDays[], now: Date): number =>
  Math.max(
    0,
    ...all
      .flatMap((r) =>
        r.days.flatMap((d) => [
          midnight(d.date),
          Date.parse(d.overnight.end),
          Date.parse(d.daytime.end),
        ]),
      )
      .filter((at) => at <= now.getTime()),
  );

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
