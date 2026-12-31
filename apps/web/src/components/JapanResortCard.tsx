"use client";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { MountainSnow, Scroll } from "lucide-react";
import type { ReactNode } from "react";
import { AdultTickets } from "@/components/AdultTickets";
import { ForecastProfile } from "@/components/ForecastProfile";
import { HeroStat } from "@/components/HeroStat";
import { MapCard } from "@/components/MapCard";
import { estimatedCm } from "@/components/NewSnow";
import { SlopeNotes, slopePins } from "@/components/ResortCard";
import { ShareLink } from "@/components/ShareLink";
import { HourStrip, minus, SkiDayStrip } from "@/components/SkiDayStrip";
import { SnowHistory } from "@/components/SnowHistory";
import { SourceLabel } from "@/components/SourceLabel";
import {
  type JapanResort,
  type JapanSnow,
  japanForecastQuery,
  japanProfileQuery,
  type ResortReport,
  type ResortWeather,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { canSki, depthText, hasTerrain, runsOpenOf } from "@/lib/japan";
import { pastEstimates, snowRecord, weatherRecord } from "@/lib/japan-snow";
import { compassPoint } from "@/lib/projection";
import { liftName, runBands } from "@/lib/ski-stats";
import { useNow } from "@/lib/use-now";
import { weatherKindOf } from "@/lib/weather-ui";

const LOOK =
  "inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-100 px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-200";

const mapsLink = ({ coord: { lat, lng } }: JapanResort) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** Why the 3D table gave way to the flat map: its ground didn't load, or it drew too slowly. */
export type NoTable = "failed" | "slow";

/**
 * A resort outside Hakuba Valley (SPEC-japan-resorts): what it reports, the snow to come, and
 * what OpenStreetMap has of its lifts and runs. What nobody reports is said to be unknown.
 */
export function JapanResortCard({
  resort,
  snow,
  snowFailed = false,
  onClose,
  onTable,
  noTable = null,
  mappedRuns,
  save,
  full = false,
  onFullChange,
  focusOnOpen,
}: {
  resort: JapanResort;
  /** undefined while it loads */
  snow: JapanSnow | undefined;
  snowFailed?: boolean;
  onClose: () => void;
  /** shows the resort on the 3D table; absent while it is there */
  onTable?: () => void;
  noTable?: NoTable | null;
  mappedRuns?: ReactNode;
  save?: ReactNode;
  /** the whole report, as on a Hakuba resort's page, or its half */
  full?: boolean;
  onFullChange?: (full: boolean) => void;
  focusOnOpen?: boolean;
}) {
  const { locale, t } = useI18n();
  const canForecast = hasTerrain(resort);
  const forecast = useQuery({
    ...japanForecastQuery(resort.id),
    enabled: canForecast,
  });
  const report = snow?.resorts.find((r) => r.resortId === resort.id);
  const runsOpen = runsOpenOf(report);
  const depth = depthText(report);
  const days = forecast.data;
  const lifted = Object.keys(resort.lifts).length > 0;
  const profile = useQuery({
    ...japanProfileQuery(resort.id),
    enabled: lifted,
  });
  const slope = profile.data;
  const now = useNow(60_000);
  const record = snowRecord(resort, snow, days);
  const weather = weatherRecord(resort, snow, days);
  const fresh = record.newSnowCm;
  const [title, other] =
    locale === "ja"
      ? [resort.name.ja, resort.name.en]
      : [resort.name.en, resort.name.ja];
  const { baseElevationM: base, topElevationM: top } = resort;
  const bands = runBands(resort.runKm);
  const km = bands.reduce((sum, b) => sum + b.km, 0);
  const lifts = Object.entries(resort.lifts).sort(([, a], [, b]) => b - a);

  return (
    <MapCard
      title={title}
      subtitle={[other !== title && other, resort.prefecture.name[locale]]
        .filter(Boolean)
        .join(" · ")}
      onClose={onClose}
      focusOnOpen={focusOnOpen}
      full={full}
      sky={
        <>
          <ShareLink
            title={title}
            text={[title, depth && `${t.snowReportedDepth} ${depth} cm`]
              .filter(Boolean)
              .join(" · ")}
            path={`/?jp=${resort.id}`}
            className="absolute top-14.5 right-2.5 rounded-full bg-white/15 text-white hover:bg-white/25"
          />
          {(report || resort.spots.length === 0 || snowFailed) && (
            <div className="mx-5 mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span
                data-runs-open={runsOpen ?? "unknown"}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] leading-none font-semibold",
                  canSki(runsOpen)
                    ? "bg-[#dff3e4] text-[#125c2a]"
                    : "bg-[#e4e8ee] text-[#3a475c]",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 rounded-full",
                    canSki(runsOpen) ? "bg-run-easy" : "bg-[#8390a3]",
                  )}
                />
                {runsOpen ? t.runsOpen[runsOpen] : t.runsOpenUnknown}
              </span>
              {runsOpen !== null && depth === null && snow && (
                <SourceLabel source={snow.source} at={snow.asOf} onSky />
              )}
            </div>
          )}
          <div className="grid grid-cols-[minmax(max-content,1fr)_1fr] items-end gap-x-4 gap-y-2.5 px-5 pt-3 pb-4">
            <HeroStat
              data-japan-depth={depth ?? ""}
              label={t.sortDepth}
              value={depth}
              unit="cm"
              // two depths side by side need the room
              size={depth?.includes("–") ? "second" : "hero"}
              source={depth === null ? null : snow?.source}
              at={depth === null ? null : snow?.asOf}
              onSky
            />
            <HeroStat
              data-snow-new={fresh === null ? "none" : "model"}
              size="second"
              label={t.newSnow24h}
              value={fresh === null ? null : estimatedCm(fresh)}
              unit=" cm"
              source={record.newSnowSource}
              at={record.newSnowAsOf}
              estimate
              onSky
            />
            <HeroStat
              size="line"
              label={t.summitWord}
              value={
                record.temperatureC === null ? null : minus(record.temperatureC)
              }
              unit="°"
              source={record.temperatureSource}
              at={record.temperatureAsOf}
              onSky
            />
          </div>
        </>
      }
      slope={
        slope ? (
          <ForecastProfile
            forecast={full ? days?.profileForecast : null}
            now={now}
            profile={slope}
            pins={
              full
                ? slopePins({
                    slope,
                    snow: record,
                    weather,
                    baseM: null,
                    summitM: null,
                    now,
                    locale,
                    t,
                  }).map((pin) =>
                    // of several areas the pin has them all, as the number at the top
                    pin.key === "depth"
                      ? { ...pin, value: `${depth} cm` }
                      : pin,
                  )
                : undefined
            }
          />
        ) : (
          lifted &&
          profile.isPending && (
            <div
              aria-hidden="true"
              className={cn(
                "bg-linear-to-b from-[#2a63a5] to-[#7fb0dd]",
                full ? "h-[230px]" : "h-[74px]",
              )}
            />
          )
        )
      }
    >
      <div className="flex flex-col gap-6 px-5 pt-4 pb-5">
        {noTable && hasTerrain(resort) && (
          <p
            // "slow" holds for a day: no alert again on each resort
            role={noTable === "failed" ? "alert" : undefined}
            data-no-table={noTable}
            className="m-0 text-sm text-mute"
          >
            {noTable === "slow" ? t.tableTooSlow : t.tableFailed}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <div className="flex gap-2.5">
            {save}
            {onFullChange && (
              <button
                type="button"
                aria-expanded={full}
                onClick={() => onFullChange(!full)}
                className="min-h-12 flex-auto rounded-[14px] bg-[#e3edf9] px-3 font-bold whitespace-nowrap max-[359px]:text-sm text-[#134c9f] hover:bg-[#d3e2f6]"
              >
                {full ? t.lessWord : t.fullReport}
              </button>
            )}
          </div>
          {mappedRuns}
          {full && slope && (
            <SlopeNotes snow={record} slope={slope} weather={weather} />
          )}
          <AdultTickets id={`jp:${resort.id}`} now={now} />
        </div>
        {hasTerrain(resort) ? (
          <p className="m-0 flex flex-wrap gap-2">
            {onTable && (
              <button
                type="button"
                data-on-table
                onClick={onTable}
                className={LOOK}
              >
                <MountainSnow size={18} aria-hidden />
                {t.seeIn3D}
              </button>
            )}
            {/* a whole page load, as in the layers panel */}
            <a href={`/parchment?resort=jp:${resort.id}`} className={LOOK}>
              <Scroll size={18} aria-hidden />
              {t.parchmentMap}
            </a>
          </p>
        ) : (
          <p data-no-terrain className="m-0 text-sm text-mute">
            {t.noTerrainHere}
          </p>
        )}
        {resort.spots.length === 0 && (
          <p data-no-reports className="m-0 text-sm text-mute">
            {t.noReportsHere}
          </p>
        )}
        {resort.spots.length > 0 && snowFailed && (
          <p role="alert" className="m-0 text-sm text-mute">
            {t.reportsFailed}
          </p>
        )}
        {!canForecast ? (
          <p data-no-forecast className="m-0 text-sm text-mute">
            {t.noForecastHere}
          </p>
        ) : (
          !days &&
          forecast.isError && (
            <p role="alert" className="m-0 text-sm text-mute">
              {t.forecastFailed}
            </p>
          )
        )}
        {report && report.spots.length > 1 && (
          <Areas resort={resort} report={report} />
        )}
        {full && (
          <>
            <section data-lift-status="unknown">
              <h3 className="m-0 text-[17px] leading-tight font-bold">
                {t.liftsRunning}
              </h3>
              <p className="m-0 mt-1 text-sm text-mute">
                {resort.spots.length > 0
                  ? t.liftsNotReported
                  : t.liftsNotListed}
              </p>
              {resort.website && (
                <p className="m-0 text-sm">
                  <Away href={resort.website}>{t.lookOnOfficialSite}</Away>
                </p>
              )}
            </section>
            <SnowHistory
              resortId={record.resortId}
              snow={record}
              days={days ?? null}
              estimates={pastEstimates(days)}
            />
            {days?.hours[0] && weather && (
              <CurrentWeather
                weather={weather}
                source={days.hoursSource}
                at={days.hoursAsOf}
              />
            )}
            {days?.days[0] ? (
              <SkiDayStrip day={days.days[0]} />
            ) : (
              canForecast &&
              forecast.isPending && (
                <output
                  // room for what comes: Open-Meteo can take ten seconds
                  className="block h-[170px] text-sm text-mute"
                >
                  {t.forecastLoading}
                </output>
              )
            )}
            {days && <HourStrip days={days} />}
            <section className="flex flex-col gap-2">
              <h3 className="m-0 text-[17px] leading-tight font-bold">
                {t.aboutMountain}
              </h3>
              <dl
                data-resort-stats
                className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"
              >
                <Row label={t.verticalDrop}>
                  {base !== null && top !== null
                    ? `${top - base} m (${base}–${top} m)`
                    : "—"}
                </Row>
                <Row label={t.downhillRuns}>
                  {km > 0 ? `${km.toFixed(1)} km` : "—"}
                  {km > 0 && (
                    <>
                      <span
                        aria-hidden="true"
                        className="mt-1 mb-0.5 flex h-2 overflow-hidden rounded-full"
                      >
                        {bands.map((b) => (
                          <span
                            key={b.label}
                            style={{
                              width: `${(b.km / km) * 100}%`,
                              background: b.colour,
                            }}
                          />
                        ))}
                      </span>
                      <span className="sr-only">
                        {bands
                          .map(
                            (b) =>
                              `${t[`run${b.label}`]} ${b.km.toFixed(1)} km`,
                          )
                          .join(", ")}
                      </span>
                    </>
                  )}
                </Row>
                <Row label={t.mappedLifts}>
                  {lifts.length > 0
                    ? lifts
                        .map(([type, n]) => {
                          const name = liftName(type);
                          return `${t.skiWords[name] ?? name} × ${n}`;
                        })
                        .join(", ")
                    : "—"}
                </Row>
              </dl>
              <p className="m-0 text-xs text-mute">{t.fromOpenSkiMap}</p>
              <p className="m-0 flex flex-wrap gap-x-4 text-sm">
                <Away href={mapsLink(resort)}>{t.openInGoogleMaps}</Away>
              </p>
            </section>
          </>
        )}
      </div>
    </MapCard>
  );
}

/** A resort of several areas: each one's runs and depth. */
function Areas({
  resort,
  report,
}: {
  resort: JapanResort;
  report: ResortReport;
}) {
  const { locale, t } = useI18n();
  return (
    <ul data-resort-areas className="m-0 flex list-none flex-col gap-1 p-0">
      {report.spots.map((spot) => (
        <li key={spot.spotId} className="flex items-baseline gap-2 text-sm">
          <b className="flex-1">
            {resort.spots.find((s) => s.id === spot.spotId)?.name?.[locale]}
          </b>
          <span className="text-mute">
            {spot.status ? t.runsOpen[spot.status] : t.runsOpenUnknown}
          </span>
          <span className="min-w-14 text-right font-semibold tabular-nums">
            {spot.depthCm === null ? "—" : `${spot.depthCm} cm`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** This hour's forecast weather, separate from reported observations, with its own source and time. */
function CurrentWeather({
  weather,
  source,
  at,
}: {
  weather: ResortWeather;
  source: string | null;
  at: string | null;
}) {
  const { t } = useI18n();
  const windText =
    weather.windSpeedMs == null
      ? "—"
      : weather.windDirDeg == null
        ? `${Math.round(weather.windSpeedMs)} m/s`
        : `${Math.round(weather.windSpeedMs)} m/s (${t.compass[compassPoint(weather.windDirDeg)]})`;
  return (
    <section data-current-weather className="flex flex-col gap-1.5">
      <h3 className="m-0 text-[17px] leading-tight font-bold text-ink">
        {t.projectionTitle.air}
      </h3>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <Row label={t.projections.air}>
          {weather.weatherCode == null
            ? "—"
            : t.weatherKind[weatherKindOf(weather.weatherCode)]}
        </Row>
        <Row label={t.summitWord}>
          {weather.summitTempC == null ? "—" : `${minus(weather.summitTempC)}°`}
        </Row>
        <Row label={t.baseWord}>
          {weather.baseTempC == null ? "—" : `${minus(weather.baseTempC)}°`}
        </Row>
        <Row label={t.wind}>{windText}</Row>
      </dl>
      <SourceLabel source={source} at={at} />
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 flex flex-col tabular-nums">{children}</dd>
    </>
  );
}

function Away({ href, children }: { href: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2"
    >
      {children} ↗<span className="sr-only"> {t.opensNewTab}</span>
    </a>
  );
}
