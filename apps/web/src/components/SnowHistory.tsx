"use client";

import { cn } from "cn";
import { useEffect, useState } from "react";
import { fmtSnow } from "@/components/SkiDayStrip";
import {
  type DailySnow,
  fetchHistory,
  type ResortSkiDays,
  type ResortSnow,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { PastEstimates } from "@/lib/japan-snow";
import { headlineNewSnow } from "@/lib/snow-contract";
import { threeDays } from "@/lib/snow-estimates";
import { readSource, sourceTime } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";

const words = {
  en: {
    title: "New snow · cm",
    today: "Today",
    reported: "Reported",
    estimate: "Est.",
    forecast: "Forecast",
    missing: "Past reports are unavailable.",
    gap: "— means no figure is available.",
    reportHelp:
      "Each resort reports its own new snow on hakubavalley.com. The time is the resort’s update in Japan.",
    estimateHelp:
      "Open-Meteo estimates the previous 24 hours of snowfall at summit elevation. No resort measured this figure.",
    estimatesHelp:
      "Open-Meteo estimates snowfall at summit elevation: past days from midnight to midnight, today the previous 24 hours. Nobody measured these figures, and no one reports new snow for this resort.",
    forecastHelp:
      "Each forecast covers one ski day, from 16:00 the day before to 16:00 JST. Before 16:00 the first forecast overlaps today. The forecast counts only snow still to come: nothing of a night that is over, and of a night or day under way the hours that are left.",
  },
  ja: {
    title: "新雪 · cm",
    today: "今日",
    reported: "発表",
    estimate: "推定",
    forecast: "予報",
    missing: "過去の積雪情報を取得できません。",
    gap: "— はデータなしです。",
    reportHelp:
      "各スキー場が hakubavalley.com で発表した新雪量です。時刻は日本時間の更新日時です。",
    estimateHelp:
      "Open-Meteo が山頂の標高で過去24時間の降雪量を推定した値です。スキー場の実測値ではありません。",
    estimatesHelp:
      "Open-Meteo が山頂の標高で推定した降雪量です。過去の日は0時から24時まで、今日は過去24時間です。実測値ではなく、このスキー場には新雪の発表がありません。",
    forecastHelp:
      "予報は前日の16時から当日の16時（日本時間）までの降雪量です。16時までは最初の予報が今日と重なります。数えるのはこれから降る雪だけです。終わった夜間は含まず、進行中の夜間・日中は残りの時間の分だけです。",
  },
};

type Kind = "reported" | "estimate" | "forecast";
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" });
const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
});
const shortDate = (key: string) => key.slice(5).replace("-", "/");

export function SnowHistory({
  resortId,
  snow,
  days,
  estimates,
}: {
  resortId?: string;
  snow: ResortSnow | null;
  days: ResortSkiDays | null;
  /**
   * The past days by a weather model, for a resort nobody reports new snow for; null while it
   * hasn't answered. Absent: the days as the resort reported them.
   */
  estimates?: PastEstimates | null;
}) {
  const { locale } = useI18n();
  const w = words[locale];
  const now = useNow(60_000);
  const today = day.format(now);
  const [past, setPast] = useState<DailySnow[] | null>();
  const [help, setHelp] = useState<Kind | null>(null);
  const resort = resortId ?? snow?.resortId ?? days?.resortId;
  const ready = now.getTime() > 0;
  const elsewhere = estimates !== undefined;
  useEffect(() => {
    if (!ready || !resort || elsewhere) return;
    let current = true;
    fetchHistory()
      .then((rows) => {
        if (current)
          setPast(
            rows.filter(
              (r) =>
                r.resortId === resort && day.format(new Date(r.asOf)) < today,
            ),
          );
      })
      .catch(() => {
        if (current) setPast(null);
      });
    return () => {
      current = false;
    };
  }, [ready, resort, today, elsewhere]);
  if (!ready || !resort) return null;

  const fresh = headlineNewSnow(snow);
  const live =
    snow?.newSnowAsOf &&
    day.format(new Date(snow.newSnowAsOf)) === today &&
    (snow.newSnowSource === "Reported by the resort (hakubavalley.com)" ||
      snow.newSnowSource === "Open-Meteo model estimate")
      ? fresh
      : null;
  const forecast = threeDays(days ?? undefined, now);
  const before = elsewhere ? 3 : 5;
  const bars: {
    date: string;
    cm: number | null;
    kind: Kind;
    at?: string | null;
  }[] = Array.from({ length: before }, (_, i) => {
    const date = day.format(new Date(now.getTime() - (before - i) * 86400000));
    if (elsewhere)
      return {
        date,
        cm: estimates?.days.find((d) => d.date === date)?.cm ?? null,
        kind: "estimate",
      };
    const row = past?.find(
      (r) =>
        r.source === "hakubavalley" && day.format(new Date(r.asOf)) === date,
    );
    return { date, cm: row?.cm ?? null, kind: "reported", at: row?.asOf };
  });
  bars.push({
    date: today,
    cm: live?.cm ?? null,
    kind: elsewhere || (live && !live.reported) ? "estimate" : "reported",
    at: live ? snow?.newSnowAsOf : null,
  });
  forecast.cm.forEach((cm, i) => {
    const date = days?.days[i]?.date;
    bars.push({
      date: date ?? "",
      cm: date && date >= today && forecast.asOf ? cm : null,
      kind: "forecast",
      at: forecast.asOf,
    });
  });
  const peak = Math.max(1, ...bars.map((b) => b.cm ?? 0));
  const labels = {
    reported: w.reported,
    estimate: w.estimate,
    forecast: w.forecast,
  };
  const explanations = {
    reported: w.reportHelp,
    estimate: elsewhere ? w.estimatesHelp : w.estimateHelp,
    forecast: w.forecastHelp,
  };
  const colors = {
    reported: "bg-teal-700",
    estimate: "bg-amber-500",
    forecast: "bg-blue-600",
  };
  return (
    <section data-snow-history className="min-w-0 text-ink">
      <h3 className="m-0 text-[17px] font-bold">{w.title}</h3>
      <div className="flex flex-wrap gap-x-3">
        {(elsewhere
          ? (["estimate", "forecast"] as const)
          : (["reported", "estimate", "forecast"] as const)
        ).map((k) => (
          <button
            type="button"
            key={k}
            data-snow-key={k}
            aria-expanded={help === k}
            onClick={() => setHelp(help === k ? null : k)}
            className="flex min-h-11 items-center gap-1 text-xs font-semibold underline underline-offset-2"
          >
            <span aria-hidden className={`size-2 rounded-sm ${colors[k]}`} />
            {labels[k]}
          </button>
        ))}
      </div>
      {help && (
        <p data-snow-help className="mb-2 rounded-lg bg-slate-100 p-2 text-sm">
          {explanations[help]}{" "}
          {help === "forecast" && readSource(forecast.source)?.provider}
        </p>
      )}
      <div className="overflow-x-auto">
        <ol
          className={cn(
            "m-0 grid gap-px p-0 text-center text-[11px] tabular-nums",
            elsewhere
              ? "min-w-[252px] grid-cols-7"
              : "min-w-[324px] grid-cols-9",
          )}
        >
          {bars.map((b, i) => (
            <li
              key={
                i < before ? b.date : i === before ? "today" : `forecast-${i}`
              }
              data-snow-bar={b.kind}
              data-cm={b.cm}
              className={
                i === before ? "rounded-lg bg-slate-100 font-bold" : ""
              }
            >
              <div>
                {i === before ? w.today : b.date ? shortDate(b.date) : "—"}
              </div>
              <div className="flex h-20 flex-col items-center justify-end border-b border-slate-300">
                <span>{b.cm == null ? "—" : fmtSnow(b.cm)}</span>
                <span
                  aria-hidden
                  className={`w-4 rounded-t-sm ${colors[b.kind]}`}
                  style={{ height: b.cm ? Math.max(2, (b.cm / peak) * 56) : 0 }}
                />
              </div>
              <div className="text-[10px] text-mute">
                {b.kind === "estimate" ? (
                  w.estimate
                ) : b.cm != null && b.at && b.kind === "reported" ? (
                  <time dateTime={b.at}>{time.format(new Date(b.at))}</time>
                ) : b.kind === "forecast" ? (
                  <span className="text-[9px] tracking-tight">
                    {w.forecast}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div className="mt-1 text-[11px] leading-relaxed text-mute">
        {!elsewhere && <div>{w.reported} · hakubavalley.com · JST</div>}
        {estimates && !live && (
          <div>
            {w.estimate} · {readSource(estimates.source)?.provider} ·{" "}
            {sourceTime(estimates.asOf, now, locale)} JST
          </div>
        )}
        {live && !live.reported && snow && (
          <div>
            {w.estimate} · Open-Meteo ·{" "}
            {sourceTime(snow.newSnowAsOf, now, locale)} JST
          </div>
        )}
        {forecast.source && forecast.asOf && (
          <div>
            {w.forecast} ·{" "}
            {readSource(forecast.source)?.provider ?? forecast.source} ·{" "}
            {sourceTime(forecast.asOf, now, locale)} JST
          </div>
        )}
        <div>{past === null && !elsewhere ? w.missing : w.gap}</div>
      </div>
    </section>
  );
}
