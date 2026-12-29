"use client";

import { useState } from "react";
import { ElevationProfile, type SlopePin } from "@/components/ElevationProfile";
import { SourceLabel } from "@/components/SourceLabel";
import type { ElevationProfile as Profile, ResortSkiDays } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

const jst = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const japanese = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function ForecastProfile({
  profile,
  pins,
  forecast,
  now,
}: {
  profile: Profile;
  pins?: SlopePin[];
  forecast: ResortSkiDays["profileForecast"];
  now: Date;
}) {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const [picked, setPicked] = useState<string | null>(null);
  // Follow the current hour until the visitor chooses a later one.
  const hours =
    forecast?.hours.filter((h) => Date.parse(h.at) + 3600000 > now.getTime()) ??
    [];
  const index = Math.max(
    0,
    hours.findIndex((h) => h.at === picked),
  );
  const hour = hours[index];
  if (!forecast?.asOf || !hour)
    return <ElevationProfile profile={profile} pins={pins} />;
  const level = hour.freezingM;
  const heights = profile.points.map((p) => p.elevationM);
  const above = level != null && level > Math.max(...heights);
  const below = level != null && level < Math.min(...heights);
  const clock = ja ? japanese : jst;
  const stamp = `${clock.format(new Date(hour.at))} JST`;
  const label = ja ? "0 °C 高度予報" : "0 °C level forecast";
  const rain = hours.find((h) => h.rainLikely);
  return (
    <>
      <ElevationProfile
        profile={profile}
        pins={pins}
        freezingM={above || below ? null : level}
      />
      <section
        data-freezing-profile
        className="mx-5 mt-1 rounded-xl bg-slate-50 px-3 py-2 text-xs text-ink"
      >
        <div className="flex flex-wrap justify-between gap-1 font-semibold">
          <span className="text-pink-800">
            {label} · {level == null ? "—" : `${Math.round(level)} m`}
          </span>
          <span>{stamp}</span>
        </div>
        {level != null && (
          <p className="mt-1">
            {above
              ? ja
                ? "ゲレンデより上"
                : "Above the profile"
              : below
                ? ja
                  ? "ゲレンデより下"
                  : "Below the profile"
                : null}
            {(above || below) && " · "}
            {ja
              ? "降水時は下で雨、上で雪の目安"
              : "If wet, expect rain below and snow above."}
          </p>
        )}
        <input
          type="range"
          min={0}
          max={hours.length - 1}
          value={index}
          aria-label={label}
          aria-valuetext={stamp}
          onChange={(e) => setPicked(hours[e.currentTarget.valueAsNumber].at)}
          className="block h-9 w-full accent-pink-800"
        />
        {rain && (
          <p data-rain-likely className="mb-1 font-semibold text-blue-800">
            {ja ? "山麓で雨の見込み" : "Rain likely on lower slopes"} ·{" "}
            {clock.format(new Date(rain.at))} JST
          </p>
        )}
        <SourceLabel source={forecast.source} at={forecast.asOf} />
      </section>
    </>
  );
}
