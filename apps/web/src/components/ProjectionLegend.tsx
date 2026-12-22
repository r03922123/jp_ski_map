import { X } from "lucide-react";
import { SourceLabel } from "@/components/SourceLabel";
import type { HourForecast, Resort } from "@/lib/api";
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
import { oldestBySource } from "@/lib/snow-source";
import { weatherKindOf } from "@/lib/weather-ui";

/**
 * What the projection on the table means, where its numbers come from and how old they are
 * (SPEC-hakuba-table T3): a solid card, like every number in the app.
 */
export function ProjectionLegend({
  shown,
  snow,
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
            of={snow.map((s) => ({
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
      {shown === "buses" && <p className="text-mute">{t.busPulseNote}</p>}
      {shown === "sun" &&
        (now ? (
          <>
            <label className="mt-1 flex items-center gap-2">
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
                onChange={(e) => onHour(Number(e.target.value))}
                className="h-11 min-w-0 flex-1 accent-(--primary)"
              />
            </label>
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

function Sources({ of }: { of: Parameters<typeof oldestBySource>[0] }) {
  return oldestBySource(of).map((s) => (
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
