import type { Resort, ResortSnow } from "@/lib/api";
import { shortResortName } from "@/lib/resort-name";
import { readSource, timesBySource } from "@/lib/snow-source";

/**
 * What a share card says (SPEC-share-cards). Only reported values: a card travels without the
 * app round it, so an estimate on one would pass for a report. What nobody reported is "—".
 */

export const VALLEY = "valley";
export const NOT_REPORTED = "Not reported";

export type Fact = {
  label: string;
  value: string;
  unit: string;
  /** on the valley's card, whose number it is */
  where: string | null;
  /** "hakubavalley.com · 26 Dec 21:08 JST", or that there is no report */
  source: string;
};

export type CardFacts = {
  area: string;
  title: string;
  subtitle: string;
  date: string;
  newSnow: Fact;
  depth: Fact;
  lifts: Fact;
};

type Report = { source: string; at: string };
type Reading = Report & { cm: number; name: string };

const jst = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", ...options });
const DAY = jst({ day: "numeric", month: "short" });
const CLOCK = jst({ hour: "2-digit", minute: "2-digit" });
const DATE = jst({
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** The day is always said: a card is read on days other than its own. */
const stamp = (iso: string) => {
  const at = new Date(iso);
  return `${DAY.format(at)} ${CLOCK.format(at)}`;
};

/** Who reported, and when: from the oldest to the newest where it was several resorts. */
function sourceLine(reports: Report[]): string {
  const lines = timesBySource(reports).map(({ source, at, until }) => {
    const [from, to] = [stamp(at), stamp(until)];
    const day = from.slice(0, -5);
    const end = to.startsWith(day) ? to.slice(day.length) : to;
    return `${readSource(source)?.provider} · ${from}${from === to ? "" : `–${end}`} JST`;
  });
  return lines.join(", ") || NOT_REPORTED;
}

const isReport = (source: string | null | undefined): source is string =>
  readSource(source)?.kind === "reported";

const reportedNewSnow = (s: ResortSnow, name: string): Reading[] =>
  s.newSnowCm !== null && isReport(s.newSnowSource)
    ? [{ cm: s.newSnowCm, name, source: s.newSnowSource, at: s.newSnowAsOf }]
    : [];

const reportedDepth = (s: ResortSnow, name: string): Reading[] =>
  s.reportedDepthCm !== null && isReport(s.source)
    ? [{ cm: s.reportedDepthCm, name, source: s.source, at: s.asOf }]
    : [];

/** The highest reading, and whose it is. */
function most(label: string, readings: Reading[], named: boolean): Fact {
  const cm = Math.max(...readings.map((r) => r.cm));
  const top = readings.filter((r) => r.cm === cm);
  const names = top.map((r) => r.name);
  return {
    label,
    value: top.length ? `${Math.round(cm)}` : "—",
    unit: top.length ? "cm" : "",
    where:
      !named || !top.length
        ? null
        : names.length > 2
          ? `${names.length} resorts`
          : names.join(" & "),
    source: sourceLine(top),
  };
}

/** The card of one resort, or of the whole valley. Null for a resort that isn't one. */
export function cardFacts(
  area: string,
  resorts: Resort[],
  snow: ResortSnow[],
  now: Date,
): CardFacts | null {
  const valley = area === VALLEY;
  const resort = resorts.find((r) => r.id === area);
  if (!valley && !resort) return null;
  const nameOf = new Map(
    resorts.map((r) => [r.id, shortResortName(r.name, "en")]),
  );
  const shown = snow.filter(
    (s) => nameOf.has(s.resortId) && (valley || s.resortId === area),
  );
  const read = (of: (s: ResortSnow, name: string) => Reading[]) =>
    shown.flatMap((s) => of(s, nameOf.get(s.resortId) ?? ""));
  const lifts = shown.flatMap((s) =>
    s.lifts && s.lifts.total > 0 && isReport(s.lifts.source) ? [s.lifts] : [],
  );
  const sum = (of: "open" | "total") => lifts.reduce((n, l) => n + l[of], 0);
  return {
    area,
    title: resort ? shortResortName(resort.name, "en") : "Hakuba Valley",
    subtitle: resort ? resort.name.en : `${resorts.length} ski resorts, Japan`,
    date: DATE.format(now).replace(",", ""),
    newSnow: most(
      valley ? "Most new snow today" : "New snow today",
      read(reportedNewSnow),
      valley,
    ),
    depth: most(
      valley ? "Deepest snow" : "Snow depth",
      read(reportedDepth),
      valley,
    ),
    lifts: {
      label: "Lifts open",
      value: lifts.length ? `${sum("open")}/${sum("total")}` : "—",
      unit: "",
      where:
        valley && lifts.length
          ? `${lifts.length} of ${resorts.length} resorts`
          : null,
      source: sourceLine(lifts.map((l) => ({ source: l.source, at: l.asOf }))),
    },
  };
}
