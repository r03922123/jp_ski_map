import type { Brief, Resort, ResortSnow, WeatherSnapshot } from "@/lib/api";
import type { Locale } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";
import { shortResortName } from "@/lib/resort-name";
import { isStale, readSource, timesBySource } from "@/lib/snow-source";

/**
 * What a share card says (SPEC-share-cards). Only reported values: a card travels without the
 * app round it, so an estimate on one would pass for a report. What nobody reported is "—".
 */

export const VALLEY = "valley";
/** the morning brief's card: its Powder Pick, or that there is none */
export const TODAY = "today";
export const NOT_REPORTED = "Not reported";

export type Fact = {
  label: string;
  value: string;
  unit: string;
  /** on the valley's card, whose number it is */
  where: string | null;
  /** "hakubavalley.com · 26 Dec 21:08 JST", or that there is no report */
  source: string;
  /** the oldest report behind it; null without one */
  at: string | null;
  /** older than 90 minutes when the card was drawn */
  stale?: boolean;
};

export type CardFacts = {
  /** whose mountain is in the picture */
  area: string;
  /** above the name: why this resort */
  kicker?: string;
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
/** "12/26", and "26 Dec" in English. */
const DAY_JA = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  day: "numeric",
  month: "numeric",
});
const DATE = jst({
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** The day is always said: a card is read on days other than its own. */
const stamp = (iso: string, locale: Locale) => {
  const at = new Date(iso);
  return `${(locale === "ja" ? DAY_JA : DAY).format(at)} ${CLOCK.format(at)}`;
};

/** Who reported, and when: from the oldest to the newest where it was several resorts. */
function sourceLine(reports: Report[], locale: Locale): string {
  const lines = timesBySource(reports).map(({ source, at, until }) => {
    const [from, to] = [stamp(at, locale), stamp(until, locale)];
    const day = from.slice(0, -5);
    const end = to.startsWith(day) ? to.slice(day.length) : to;
    return `${readSource(source)?.provider} · ${from}${from === to ? "" : `–${end}`} JST`;
  });
  return lines.join(", ") || NOT_REPORTED;
}

const oldest = (reports: Report[]): string | null =>
  reports.map((r) => r.at).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ??
  null;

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
function most(
  label: string,
  readings: Reading[],
  named: boolean,
  locale: Locale,
): Fact {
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
    source: sourceLine(top, locale),
    at: oldest(top),
  };
}

/** The card of one resort, or of the whole valley. Null for a resort that isn't one. */
export function cardFacts(
  area: string,
  resorts: Resort[],
  snow: ResortSnow[],
  now: Date,
  /** resorts to call closed where the card names them */
  closed: ReadonlySet<string> = new Set(),
  /** how the sources' dates are written; the card itself is English (SPEC-share-cards) */
  locale: Locale = "en",
): CardFacts | null {
  const valley = area === VALLEY;
  const resort = resorts.find((r) => r.id === area);
  if (!valley && !resort) return null;
  const nameOf = new Map(
    resorts.map((r) => {
      const name = shortResortName(r.name, "en");
      return [r.id, closed.has(r.id) ? `${name} (${en.closedNow})` : name];
    }),
  );
  const shown = snow.filter(
    (s) => nameOf.has(s.resortId) && (valley || s.resortId === area),
  );
  const read = (of: (s: ResortSnow, name: string) => Reading[]) =>
    shown.flatMap((s) => of(s, nameOf.get(s.resortId) ?? ""));
  const lifts = shown.flatMap((s) =>
    s.lifts && s.lifts.total > 0 && isReport(s.lifts.source) ? [s.lifts] : [],
  );
  const liftReports = lifts.map((l) => ({ source: l.source, at: l.asOf }));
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
      locale,
    ),
    depth: most(
      valley ? "Deepest snow" : "Snow depth",
      read(reportedDepth),
      valley,
      locale,
    ),
    lifts: {
      label: "Lifts open",
      value: lifts.length ? `${sum("open")}/${sum("total")}` : "—",
      unit: "",
      where:
        valley && lifts.length
          ? `${lifts.length} of ${resorts.length} resorts`
          : null,
      source: sourceLine(liftReports, locale),
      at: oldest(liftReports),
    },
  };
}

/** Closed today, as the home page has it: `/api/weather` says not open. Unknown is not closed. */
export const closedResorts = (
  weather: WeatherSnapshot | undefined,
): ReadonlySet<string> =>
  new Set(
    weather?.resorts.filter((w) => w.isOpen === false).map((w) => w.resortId),
  );

/** The API's pick (ranking.py), or the next in its order when that resort is closed. */
export function openPick(
  brief: Brief,
  closed: ReadonlySet<string>,
): { pick: string | null; noPick: Brief["noPick"] | "only_closed" } {
  if (!brief.pick || !closed.has(brief.pick)) return brief;
  const next = brief.resorts.find(
    (s) => s.newSnowCm && !closed.has(s.resortId),
  );
  return next
    ? { pick: next.resortId, noPick: null }
    : { pick: null, noPick: "only_closed" };
}

/** The brief's card: the same pick as the page, with what is old marked. */
export function briefFacts(
  brief: Brief,
  resorts: Resort[],
  weather: WeatherSnapshot,
  now: Date,
): CardFacts {
  const noon = new Date(`${brief.day}T12:00:00+09:00`);
  const closed = closedResorts(weather);
  const { pick, noPick } = openPick(brief, closed);
  const of = (area: string) => {
    const facts = cardFacts(area, resorts, brief.resorts, noon, closed);
    if (!facts) return null;
    const aged = (f: Fact): Fact => ({ ...f, stale: isStale(f.at, now) });
    return {
      ...facts,
      newSnow: aged(facts.newSnow),
      depth: aged(facts.depth),
      lifts: aged(facts.lifts),
    };
  };
  const picked = pick && of(pick);
  if (picked) return { ...picked, kicker: en.powderPick };
  return {
    ...(of(VALLEY) as CardFacts),
    title: en.noPick,
    subtitle: en.noPickWhy(noPick ?? "too_few_reports", brief.reporting),
  };
}
