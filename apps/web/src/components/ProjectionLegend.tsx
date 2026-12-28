import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Pause, Play, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { SourceLabel } from "@/components/SourceLabel";
import {
  busMapQuery,
  busRunsQuery,
  type HourForecast,
  type Resort,
  type ResortWeather,
} from "@/lib/api";
import {
  busesOnTable,
  clockOf,
  hakubaClock,
  nextRun,
  roadsOf,
} from "@/lib/bus-runs";
import { useI18n } from "@/lib/i18n";
import {
  compassPoint,
  LIFT_LIGHTS,
  type LiftLight,
  NO_DATA,
  type Projection,
  SNOW_STEPS,
} from "@/lib/projection";
import { shortResortName } from "@/lib/resort-name";
import type { ResortSnow } from "@/lib/snow-contract";
import { timesBySource } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { span, valleyNow } from "@/lib/valley-now";
import { weatherKindOf } from "@/lib/weather-ui";

/**
 * What the projection on the table means, where its numbers come from and how old they are
 * (SPEC-hakuba-table T3): a solid card, like every number in the app.
 */
export function ProjectionLegend({
  shown,
  snow,
  weather,
  weatherAt,
  weatherOld = false,
  hours,
  hour,
  onHour,
  hoursSource,
  hoursAsOf,
  hoursAt,
  onClose,
}: {
  shown: Projection;
  snow: ResortSnow[];
  weather: ResortWeather[];
  weatherAt: string | null;
  /** over 90 minutes old: dimmed, as on the table's line */
  weatherOld?: boolean;
  /** the forecast hours the sunlight can be set to, and the one it is at */
  hours: HourForecast[];
  hour: number;
  onHour: (index: number) => void;
  hoursSource: string | null;
  hoursAsOf: string | null;
  /** the resort whose forecast the hour's weather is */
  hoursAt?: Resort;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const now = hours[hour];
  // the day in fast motion: an hour each step, and the light runs on between them
  const [plays, setPlays] = useState(false);
  const step = useRef(() => {});
  step.current = () => {
    if (hour + 1 < hours.length) onHour(hour + 1);
    else setPlays(false);
  };
  useEffect(() => {
    if (!plays) return;
    const timer = setInterval(() => step.current(), HOUR_STEP_MS);
    return () => clearInterval(timer);
  }, [plays]);
  const { kind, windMs } = valleyNow(weather, snow);
  return (
    <section
      aria-label={t.projections[shown]}
      data-projection-legend={shown}
      className="surface pointer-events-auto w-full rounded-2xl bg-card p-3 text-xs text-ink"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold">{t.projectionTitle[shown]}</h2>
        <button
          type="button"
          aria-label={t.closeProjection}
          onClick={onClose}
          className="-m-2.5 grid size-11 shrink-0 place-items-center"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      {shown === "snow" && (
        <>
          <Swatches
            items={[
              ...SNOW_STEPS.map(({ from, color }, i) => ({
                color,
                label:
                  i === SNOW_STEPS.length - 1
                    ? `${from}+ cm`
                    : i === 0
                      ? `< ${SNOW_STEPS[1].from}`
                      : `${from}–${SNOW_STEPS[i + 1].from}`,
              })),
              { color: NO_DATA, label: "—" },
            ]}
          />
          <Sources
            of={snow
              .filter((s) => s.newSnowCm !== null)
              .map((s) => ({
                source: s.newSnowSource,
                at: s.newSnowAsOf,
              }))}
          />
        </>
      )}
      {shown === "lifts" && (
        <>
          <Swatches
            items={(Object.keys(LIFT_LIGHTS) as LiftLight[]).map((k) => ({
              color: LIFT_LIGHTS[k],
              label: t.liftLight[k],
            }))}
          />
          <p className="mt-1.5 text-mute">{t.liftLightNote}</p>
          <Sources
            of={snow.map((s) => ({
              source: s.lifts?.source,
              at: s.lifts?.asOf,
            }))}
          />
        </>
      )}
      {shown === "air" && (
        <>
          <p className={cn("font-medium", weatherOld && "opacity-60")} data-air>
            {[kind && t.weatherKind[kind], windMs && t.windRange(span(windMs))]
              .filter(Boolean)
              .join(" · ") || "—"}
          </p>
          <p className="mt-1 text-mute">{t.airNote}</p>
          <Sources
            of={[
              // what `weatherCode` and the wind of /api/weather are: Weathernews's fcst_v2
              { source: "Weathernews forecast", at: weatherAt },
              ...snow.map((s) => ({
                source: s.temperatureSource,
                at: s.temperatureAsOf,
              })),
            ]}
          />
        </>
      )}
      {shown === "buses" && <BusesNow />}
      {shown === "sun" &&
        (now ? (
          <>
            <div className="mt-1 flex items-center gap-2">
              <button
                type="button"
                aria-label={plays ? t.stopDay : t.playDay}
                onClick={() => {
                  if (!plays && hour + 1 >= hours.length) onHour(0);
                  setPlays(!plays);
                }}
                className="-ml-1 grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
              >
                {plays ? (
                  <Pause size={18} aria-hidden />
                ) : (
                  <Play size={18} aria-hidden />
                )}
              </button>
              <span className="w-10 shrink-0 text-sm font-semibold tabular-nums">
                {fmtClock(now.at)}
              </span>
              <input
                type="range"
                aria-label={t.sunHour}
                aria-valuetext={fmtClock(now.at)}
                min={0}
                max={hours.length - 1}
                value={hour}
                onChange={(e) => {
                  setPlays(false);
                  onHour(Number(e.target.value));
                }}
                className="h-11 min-w-0 flex-1 accent-(--primary)"
              />
            </div>
            <p className="font-medium" data-sun-position>
              {now.sun.altitudeDeg > 0
                ? t.sunAt(
                    Math.round(now.sun.altitudeDeg),
                    t.compass[compassPoint(now.sun.azimuthDeg)],
                  )
                : t.sunDown}
              {now.weatherCode != null && (
                <>
                  {" · "}
                  {hoursAt && shortResortName(hoursAt.name, locale)}{" "}
                  {t.weatherKind[weatherKindOf(now.weatherCode)]}
                </>
              )}
            </p>
            <p className="mt-1 text-mute">{t.sunNote}</p>
            {now.weatherCode != null && hoursSource && (
              <SourceLabel source={hoursSource} at={hoursAsOf} />
            )}
          </>
        ) : (
          <p className="text-mute">—</p>
        ))}
    </section>
  );
}

const HOUR_STEP_MS = 500;

function Swatches({ items }: { items: { color: string; label: string }[] }) {
  return (
    // on the table's own dark, where the colours are lights
    <ul className="mt-1 mb-1.5 flex flex-wrap justify-between gap-x-1 gap-y-1 rounded-lg bg-[#10151d] px-2 py-1.5 text-[11px] text-[#fff6e8]">
      {items.map(({ color, label }) => (
        <li key={label} className="flex items-center gap-1 tabular-nums">
          <span
            className="size-2.5 rounded-full border border-white/40"
            style={{ background: color }}
          />
          {label}
        </li>
      ))}
    </ul>
  );
}

function Sources({ of }: { of: Parameters<typeof timesBySource>[0] }) {
  return timesBySource(of).map((s) => (
    <SourceLabel key={s.source} {...s} className="mt-1" />
  ));
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
});
/** "09:00", in Hakuba time. */
const fmtClock = (iso: string) => clock.format(new Date(iso));

/** How many buses the timetable has on the table now, or when the next sets out. */
function BusesNow() {
  const { locale, t } = useI18n();
  const { day, s } = hakubaClock(useNow(10_000).getTime());
  const { data } = useQuery({
    ...busRunsQuery(day),
    enabled: day > "1970-01-02",
  });
  const { data: map } = useQuery(busMapQuery);
  const roads = useMemo(() => map && roadsOf(map), [map]);
  if (!data || !roads) return <p className="text-mute">{t.busPulseNote}</p>;
  const running = busesOnTable(data.runs, roads, s).length;
  const next = nextRun(data.runs, s);
  return (
    <>
      <p className="font-medium tabular-nums" data-buses-now={running}>
        {running > 0
          ? t.busesOnRoad(running)
          : next
            ? t.nextBusOut(
                clockOf(next.stops[0].atS),
                next.routeId.toUpperCase(),
                (locale === "ja" && next.startJa) || next.start,
              )
            : t.noMoreBuses}
      </p>
      <p className="mt-1 text-mute">{t.busTimetableNote}</p>
    </>
  );
}
