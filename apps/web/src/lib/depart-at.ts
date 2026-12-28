/**
 * The bus panel's "Leave after" box: `YYYY-MM-DDTHH:mm` wall-clock time in Hakuba
 * (an `<input type="datetime-local">` value). Its range is constrained to the
 * official season span of the timetable when available (never before today), falling
 * back to today through a year ahead once that season is over (T78): far-off dates are
 * typos (9999-12-31 used to 500).
 */

type DepartRange = { min: string; max: string };
export type SeasonSpan = { start: string; end: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Wall-clock time in Hakuba, to the minute. */
export function nowInHakuba(now: Date = new Date()): string {
  return now
    .toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" })
    .slice(0, 16)
    .replace(" ", "T");
}

/** The day after "YYYY-MM-DD". */
export function dayAfter(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export function departRange(
  now: Date = new Date(),
  seasonSpan?: SeasonSpan | null,
): DepartRange {
  const today = nowInHakuba(now).slice(0, 10);
  if (
    seasonSpan &&
    ISO_DATE.test(seasonSpan.start) &&
    ISO_DATE.test(seasonSpan.end) &&
    seasonSpan.start <= seasonSpan.end &&
    // once the season is over, its span holds only past days: the API projects the
    // next season ("Expected"), so the plain year ahead applies until it is published
    today <= seasonSpan.end
  ) {
    // a past day is never a trip to plan, even inside the season
    const start = seasonSpan.start > today ? seasonSpan.start : today;
    return {
      min: `${start}T00:00`,
      max: `${seasonSpan.end}T23:59`,
    };
  }
  const [y, m, d] = today.split("-").map(Number);
  // via Date.UTC, so 29 February rolls over to 1 March rather than an invalid date
  const ahead = new Date(Date.UTC(y + 1, m - 1, d)).toISOString().slice(0, 10);
  return { min: `${today}T00:00`, max: `${ahead}T23:59` };
}

/** Same-format strings compare in time order. */
export function clampDepart(value: string, { min, max }: DepartRange): string {
  if (value === "") return value;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
