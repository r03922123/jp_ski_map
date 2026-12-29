"use client";

import {
  CableCar,
  Cloud,
  CloudRain,
  CloudSnow,
  CloudSun,
  type LucideIcon,
  Moon,
  Snowflake,
  Sun as SunIcon,
  Thermometer,
  Wind,
} from "lucide-react";
import { estimatedCm } from "@/components/NewSnow";
import { Waiting } from "@/components/Waiting";
import type { ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { RunsOpen } from "@/lib/japan";
import type { Projection } from "@/lib/projection";
import type { ResortSnow } from "@/lib/snow-contract";
import { isStale, isToday, readSource } from "@/lib/snow-source";
import type { Sun } from "@/lib/table-light/now";
import { span, valleyNow } from "@/lib/valley-now";
import type { WeatherKind } from "@/lib/weather-ui";

const SKY: Record<WeatherKind, LucideIcon> = {
  clear: SunIcon,
  "partly-cloudy": CloudSun,
  cloudy: Cloud,
  rain: CloudRain,
  snow: CloudSnow,
};

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * The valley this hour, in one line under the table (SPEC-hakuba-table T7). Each number opens
 * the projection that shows it resort by resort, with its source and time.
 */
export function TableNow({
  now,
  sun,
  weather,
  weatherAt,
  snow,
  weatherWaiting = false,
  snowWaiting = false,
  runsOpen,
  onShow,
}: {
  now: Date;
  sun: Sun | null;
  weather: ResortWeather[];
  weatherAt: string | null;
  snow: ResortSnow[];
  weatherWaiting?: boolean;
  snowWaiting?: boolean;
  /** a resort outside the valley: how much of it is open, for nobody counts its lifts there */
  runsOpen?: { status: RunsOpen | null; at: string | null };
  onShow: (projection: Projection) => void;
}) {
  const { t } = useI18n();
  const v = valleyNow(weather, snow);
  const night = sun !== null && sun.altitudeDeg <= 0;
  const old = (times: (string | null | undefined)[]) =>
    times.some((at) => isStale(at, now));
  const weatherOld = old([weatherAt]);
  const reportedToday = snow.every(
    (s) =>
      s.newSnowCm === null ||
      readSource(s.newSnowSource)?.kind !== "reported" ||
      isToday(s.newSnowAsOf, now),
  );
  // no sky is drawn that nobody reports
  const Sky =
    !v.kind || weatherOld
      ? Thermometer
      : v.kind === "clear" && night
        ? Moon
        : SKY[v.kind];
  const cells: {
    shows: Projection;
    old: boolean;
    parts: { Icon: LucideIcon; name: string; value: string; unit: string }[];
  }[] = [
    {
      shows: "air",
      old: weatherOld || old(snow.map((s) => s.temperatureAsOf)),
      parts: [
        {
          Icon: Sky,
          name: t.summitTemps,
          value: v.summitC ? span(v.summitC) : "—",
          unit: v.summitC ? "°" : "",
        },
        {
          Icon: Wind,
          name: t.wind,
          value: v.windMs ? span(v.windMs) : "—",
          unit: v.windMs ? "m/s" : "",
        },
      ],
    },
    {
      shows: "lifts",
      old: old(runsOpen ? [runsOpen.at] : snow.map((s) => s.lifts?.asOf)),
      parts: [
        runsOpen
          ? {
              Icon: CableCar,
              name: t.runsOpenNow,
              value: runsOpen.status ? t.runsOpenShort[runsOpen.status] : "—",
              unit: "",
            }
          : {
              Icon: CableCar,
              name: t.projectionTitle.lifts,
              value: v.lifts ? String(v.lifts.open) : "—",
              unit: v.lifts ? `/ ${v.lifts.total}` : "",
            },
      ],
    },
    {
      shows: "snow",
      old: old(snow.map((s) => s.newSnowAsOf)),
      parts: [
        {
          Icon: Snowflake,
          name:
            v.newSnow?.reported === false
              ? t.mostNewSnowModel
              : reportedToday
                ? t.mostNewSnow
                : t.mostNewSnowOld,
          value: !v.newSnow
            ? "—"
            : v.newSnow.reported
              ? String(Math.round(v.newSnow.cm))
              : estimatedCm(v.newSnow.cm),
          unit: !v.newSnow
            ? ""
            : v.newSnow.reported
              ? "cm"
              : `cm ${t.estShort}`,
        },
      ],
    },
  ];
  const waiting = (shows: Projection, value: string) =>
    value === "—" && (snowWaiting || (shows === "air" && weatherWaiting));
  return (
    <section
      aria-label={runsOpen ? t.tableHere : t.valleyNow}
      data-table-now
      className="table-glass pointer-events-auto rounded-md text-[#eafcff] in-data-immersed:[@media(max-height:479px)]:flex in-data-immersed:[@media(max-height:479px)]:whitespace-nowrap"
    >
      <p className="flex items-baseline gap-2 px-3 pt-2 in-data-immersed:[@media(max-height:479px)]:items-center in-data-immersed:[@media(max-height:479px)]:pt-0 text-[11px] text-[#c9bfae] tabular-nums">
        {now.getTime() > 0 && (
          <time
            dateTime={now.toISOString()}
            className="text-sm font-semibold text-[#7fefff]"
          >
            {clock.format(now)}
          </time>
        )}
        {v.kind && !weatherOld && <span>{t.weatherKind[v.kind]}</span>}
        {sun && (
          <span className="ml-auto" data-now-sun>
            {night ? t.sunDown : t.sunUp(Math.round(sun.altitudeDeg))}
          </span>
        )}
      </p>
      <div className="flex">
        {cells.map(({ shows, old, parts }) => (
          <button
            type="button"
            key={shows}
            data-now={shows}
            data-stale={old || undefined}
            onClick={() => onShow(shows)}
            aria-label={parts
              .map(
                (p) =>
                  `${p.name} ${waiting(shows, p.value) ? t.loadingWord : `${p.value} ${p.unit}`.trim()}`,
              )
              .join(", ")}
            className="flex min-h-11 flex-auto not-first:shrink-0 items-center justify-center gap-2.5 border-[#7fefff]/20 px-2.5 max-md:flex-wrap in-data-immersed:[@media(max-height:479px)]:flex-nowrap in-data-immersed:[@media(max-height:479px)]:border-l max-md:gap-x-1.5 max-md:gap-y-0 max-md:px-1.5 not-first:border-l hover:bg-[#7fefff]/10"
          >
            {parts.map(({ Icon, name, value, unit }) => (
              <span
                key={name}
                className="flex items-baseline gap-1 whitespace-nowrap max-md:gap-0.5"
              >
                <Icon
                  size={14}
                  aria-hidden
                  className="shrink-0 self-center text-[#7fefff]"
                />
                <span className="text-[15px] font-semibold tabular-nums">
                  {waiting(shows, value) ? <Waiting className="w-8" /> : value}
                </span>
                {unit && (
                  <span className="text-[11px] text-[#c9bfae]">{unit}</span>
                )}
              </span>
            ))}
          </button>
        ))}
      </div>
    </section>
  );
}
