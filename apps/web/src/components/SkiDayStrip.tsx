"use client";

import { ConditionChip } from "@/components/ConditionChip";
import { estimatedCm } from "@/components/NewSnow";
import { SourceLabel } from "@/components/SourceLabel";
import type { ResortSkiDays, SkiDay, Surface } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  estimatesOf,
  type SnowEstimate,
  shownOf,
  snowRange,
} from "@/lib/snow-estimates";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export const hhmm = (iso: string) => clock.format(new Date(iso));

export const fmtSnow = (cm: number) =>
  Number.isInteger(cm) || cm >= 10 ? `${Math.round(cm)}` : cm.toFixed(1);

/** "13–30", or "13" when the forecasts say the same; "—" for nothing known. */
export function fmtRange(range: { low: number; high: number } | null): string {
  if (!range) return "—";
  const [low, high] = [fmtSnow(range.low), fmtSnow(range.high)];
  return `${low === high ? low : `${low}–${high}`} cm`;
}

/** The same on its own, without its forecasts beside it: one number is marked as an estimate. */
export function fmtForecast(
  range: { low: number; high: number } | null,
  est: string,
): string {
  const text = fmtRange(range);
  return range && !text.includes("–")
    ? `${estimatedCm(range.low)} cm ${est}`
    : text;
}

const middle = (range: { low: number; high: number } | null) =>
  range && (range.low + range.high) / 2;

const sourceOf = (e: SnowEstimate) => ({ source: e.source, at: e.asOf });

/** Below this a segment would be too thin to read its own number. */
const MIN_SHARE = 0.34;

/** The night's share of the bar, by snowfall; half each when there is none, or one isn't known. */
export function nightShare(night: number | null, day: number | null): number {
  if (night === null || day === null || night + day === 0) return 0.5;
  return Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, night / (night + day)));
}

/**
 * One ski day in two segments, last night's snow and the day's, as wide as their snowfall,
 * each from the lowest forecast to the highest, with what each forecast says under them;
 * then its flags. A part under way gives the hours still to come, then all of it in small. The chip says what the surface is now, from a report.
 */
export function SkiDayStrip({
  day,
  surface,
  surfaceSource,
  surfaceAt,
}: {
  day: SkiDay;
  surface?: Surface | null;
  surfaceSource?: string | null;
  surfaceAt?: string | null;
}) {
  const { locale, t } = useI18n();
  const name = new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
  }).format(new Date(`${day.date}T00:00:00Z`));
  const night = shownOf(day.overnight);
  const daytime = shownOf(day.daytime);
  const share = nightShare(
    middle(snowRange(night)),
    middle(snowRange(daytime)),
  );
  const segments = [
    {
      key: "overnight",
      label: t.overnight,
      s: night,
      all: day.overnight,
      share,
    },
    {
      key: "daytime",
      label: t.daytime,
      s: daytime,
      all: day.daytime,
      share: 1 - share,
    },
  ] as const;
  const said = segments.map(({ key, label, s }) => ({
    key,
    label,
    from: estimatesOf(s),
  }));
  // one forecast, read once, for both parts: named once
  const only = new Set(
    said.flatMap(({ from }) => from.map((e) => `${e.source} ${e.asOf}`)),
  );
  return (
    <section data-ski-day={day.date}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-[17px] leading-tight font-bold text-ink">
          {t.skiDayOf(name)}
        </h3>
        <ConditionChip surface={surface} />
      </div>
      {surface && (
        <SourceLabel
          source={surfaceSource}
          at={surfaceAt}
          className="mt-1 text-right"
        />
      )}
      <div className="my-2 flex gap-1">
        {segments.map(({ key, label, s, share: grow }) => (
          <div
            key={key}
            data-ski-day-segment={key}
            style={{ flex: `${grow} 1 0` }}
            className={`min-w-0 rounded-[10px] px-3 py-2.5 ${
              key === "overnight"
                ? "bg-model text-white"
                : "bg-[#dfe7ef] text-ink"
            }`}
          >
            <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.07em]">
              {label}
            </p>
            <p className="m-0 text-2xl leading-tight font-extrabold tabular-nums">
              {fmtRange(snowRange(s))}
            </p>
            <p className="m-0 text-[13px] whitespace-nowrap tabular-nums">
              {hhmm(s.start)}–{hhmm(s.end)}
            </p>
          </div>
        ))}
      </div>
      {only.size === 1 ? (
        <SourceLabel {...sourceOf(said.flatMap(({ from }) => from)[0])} />
      ) : (
        said.flatMap(({ key, label, from }) =>
          from.map((e) => (
            <div
              key={`${key} ${e.source}`}
              data-ski-day-estimate={key}
              className="flex gap-1 text-[11px] text-mute"
            >
              <span className="whitespace-nowrap tabular-nums">
                {label}
                {from.length > 1 && ` ${fmtSnow(e.snowCm)} cm`}:
              </span>
              <SourceLabel {...sourceOf(e)} />
            </div>
          )),
        )
      )}
      {/* of a part under way, what each forecast has for all of it: some fell already */}
      {segments.flatMap(({ key, label, all }) =>
        all.ahead
          ? estimatesOf(all).map((e) => (
              <div
                key={`${key} ${e.source}`}
                data-ski-day-all={key}
                className="flex gap-1 text-[11px] text-mute"
              >
                <span className="whitespace-nowrap tabular-nums">
                  {t.allOfPart(label, `${hhmm(all.start)}–${hhmm(all.end)}`)}{" "}
                  {fmtSnow(e.snowCm)} cm:
                </span>
                <SourceLabel {...sourceOf(e)} />
              </div>
            ))
          : [],
      )}
      {day.flags.length > 0 && (
        <ul className="m-0 mt-2.5 flex list-none flex-wrap gap-2 p-0">
          {day.flags.map((f) => (
            <li
              key={f}
              data-ski-day-flag={f}
              className="rounded-full bg-[#e8edf3] px-3 py-1.5 text-[13px] leading-none font-semibold text-[#34465f]"
            >
              {t.flags[f]}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const BAR_PX = 40;

/** The summit's next 24 hours, scrolled sideways: snow as a bar, then temperature and wind. */
export function HourStrip({ days }: { days: ResortSkiDays }) {
  const { t } = useI18n();
  if (days.hours.length === 0) return null;
  const most = Math.max(1, ...days.hours.map((h) => h.snowCm ?? 0));
  return (
    <section data-hour-strip>
      <h3 className="m-0 text-[17px] leading-tight font-bold text-ink">
        {t.hourByHour}
      </h3>
      <p className="m-0 text-[11px] text-mute">{t.atTheSummit}</p>
      <ul
        // a wide strip a keyboard can scroll
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll container needs focus to scroll by key
        tabIndex={0}
        aria-label={t.hourByHour}
        className="m-0 -mx-1 mt-1.5 flex list-none overflow-x-auto p-0 [scrollbar-width:none]"
      >
        {days.hours.map((h) => (
          <li
            key={h.at}
            className="flex w-[52px] shrink-0 flex-col items-center text-[13px] text-mute tabular-nums"
          >
            <span>{hhmm(h.at)}</span>
            <span
              aria-hidden="true"
              className="my-1 flex items-end"
              style={{ height: BAR_PX }}
            >
              <span
                className="w-5 rounded-t bg-model"
                style={{
                  height:
                    h.snowCm === null
                      ? 0
                      : Math.max(2, (h.snowCm / most) * BAR_PX),
                }}
              />
            </span>
            <b className="text-[15px] text-ink">
              {h.tempC === null ? "—" : `${minus(h.tempC)}°`}
            </b>
            <span>{h.snowCm === null ? "—" : `${fmtSnow(h.snowCm)} cm`}</span>
            <span>
              {h.windMs === null ? "—" : `${Math.round(h.windMs)} m/s`}
            </span>
          </li>
        ))}
      </ul>
      <SourceLabel
        source={days.hoursSource}
        at={days.hoursAsOf}
        className="mt-1"
      />
    </section>
  );
}

/** A whole number with a real minus sign, and no "−0". */
export const minus = (v: number) => `${Math.round(v) || 0}`.replace("-", "−");
