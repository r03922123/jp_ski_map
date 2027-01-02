"use client";

import { cn } from "cn";
import { CornerUpRight, Video } from "lucide-react";
import type { ReactNode } from "react";
import { AdultTickets } from "@/components/AdultTickets";
import { ConditionChip } from "@/components/ConditionChip";
import type { SlopePin } from "@/components/ElevationProfile";
import { ForecastProfile } from "@/components/ForecastProfile";
import { HeroStat } from "@/components/HeroStat";
import { LiftStatusBar } from "@/components/LiftStatusBar";
import { MapCard } from "@/components/MapCard";
import { estimatedCm, useNewSnowName } from "@/components/NewSnow";
import { ShareCard } from "@/components/ShareCard";
import { HourStrip, minus, SkiDayStrip } from "@/components/SkiDayStrip";
import { SnowHistory } from "@/components/SnowHistory";
import { SourceLabel } from "@/components/SourceLabel";
import type {
  ElevationProfile as Profile,
  Resort,
  ResortSkiDays,
  ResortWeather,
} from "@/lib/api";
import { type Messages, useI18n } from "@/lib/i18n";
import { liftsText, type ResortSummary } from "@/lib/ski-stats";
import {
  fmtCm,
  headlineDepth,
  headlineNewSnow,
  pointLabel,
  type ResortSnow,
  reportedHeight,
} from "@/lib/snow-contract";
import { isStale } from "@/lib/snow-source";
import { trailMaps } from "@/lib/trail-maps";
import { useNow } from "@/lib/use-now";

/**
 * A resort's page (SPEC-snow-presentation; direction B, "the mountain leads"). It opens as a
 * half sheet: the snow depth, the summit's temperature and the slope. The full page pins the
 * numbers to the slope and goes on with lifts, the ski day, the hours and the resort's facts.
 */
export function ResortCard({
  resortId,
  name,
  website,
  stats = null,
  summary,
  failed,
  weather = null,
  snow = null,
  profile = null,
  skiDays = null,
  loading = false,
  full = false,
  onFullChange,
  mappedRuns,
  save,
  hotel,
  mapsLinks,
  checkIn,
  liveCamerasCount = 0,
  onOpenCam,
  onDirections,
  onClose,
  focusOnOpen,
}: {
  resortId?: string;
  name: { en: string; ja: string };
  website: string;
  stats?: Resort["stats"] | null;
  /** null until the lines have loaded */
  summary: ResortSummary | null;
  /** the lines could not be loaded */
  failed: boolean;
  weather?: ResortWeather | null;
  snow?: ResortSnow | null;
  /** the slope; without one, a straight line between the stated heights */
  profile?: Profile | null;
  skiDays?: ResortSkiDays | null;
  /** the slope or the ski days are still coming: keep their room */
  loading?: boolean;
  full?: boolean;
  onFullChange?: (full: boolean) => void;
  mappedRuns?: ReactNode;
  save?: ReactNode;
  /** My hotel, for someone who stays at the resort */
  hotel?: ReactNode;
  /** the resort in Google Maps */
  mapsLinks?: ReactNode;
  checkIn?: ReactNode;
  liveCamerasCount?: number;
  onOpenCam?: () => void;
  onDirections?: () => void;
  onClose: () => void;
  focusOnOpen?: boolean;
}) {
  const { locale, t } = useI18n();
  const trailMap = resortId ? trailMaps[resortId] : undefined;
  const host = new URL(website).hostname.replace(/^www\./, "");

  const baseM = stats?.baseElevationM ?? summary?.lowM ?? null;
  const summitM = stats?.topElevationM ?? summary?.highM ?? null;
  const verticalM =
    stats?.verticalM ??
    summary?.verticalM ??
    (baseM != null && summitM != null ? summitM - baseM : null);

  const catalogLiftsTotal =
    stats != null ? (stats.gondolas ?? 0) + (stats.chairLifts ?? 0) : null;
  // the total and its breakdown come from one source, so they add up: the catalogue's count,
  // else OpenSkiMap's
  const catalogLifts =
    stats && catalogLiftsTotal
      ? `${catalogLiftsTotal} (${[
          stats.gondolas ? t.gondolas(stats.gondolas) : null,
          stats.chairLifts ? t.chairLifts(stats.chairLifts) : null,
        ]
          .filter(Boolean)
          .join(", ")})`
      : null;

  const primaryTitle = locale === "ja" ? name.ja : name.en;
  const secondaryTitle = locale === "ja" ? name.en : name.ja;

  const slope =
    profile ?? (loading ? null : straightProfile(baseM, summitM, name.en));
  const isOpen = weather?.isOpen ?? null;
  const lifts = snow?.lifts ?? null;
  const today = skiDays?.days[0];
  const report = weather?.surfaceReport;
  const depth = headlineDepth(snow);
  const fresh = headlineNewSnow(snow);
  const newSnowName = useNewSnowName();
  const now = useNow(60_000);

  return (
    <MapCard
      title={primaryTitle}
      subtitle={secondaryTitle}
      onClose={onClose}
      focusOnOpen={focusOnOpen}
      full={full}
      sky={
        <>
          {snow && (
            <ShareCard
              area={snow.resortId}
              className="absolute top-14.5 right-2.5 rounded-full bg-white/15 text-white hover:bg-white/25"
            />
          )}
          <ResortStatus
            isOpen={isOpen}
            lifts={lifts}
            className="mx-5 mt-2 py-1 text-[13px]"
          />
          <div
            data-resort-snow={snow?.resortId}
            className="grid grid-cols-2 items-end gap-x-4 gap-y-2.5 px-5 pt-3"
          >
            <HeroStat
              // the number on the resort's map label
              data-snow-depth=""
              label={
                depth && !depth.reported
                  ? t.depthAtSummit
                  : snow?.reportedDepthAt
                    ? `${t.sortDepth} · ${pointLabel(snow.reportedDepthAt, locale)}`
                    : t.sortDepth
              }
              value={depth && `${Math.round(depth.cm)}`}
              unit="cm"
              source={snow?.source}
              at={snow?.asOf}
              onSky
            />
            <HeroStat
              data-snow-new={
                fresh ? (fresh.reported ? "reported" : "model") : "none"
              }
              size="second"
              label={fresh ? newSnowName(snow, now) : t.newSnowWord}
              value={
                fresh &&
                (fresh.reported
                  ? `${Math.round(fresh.cm)}`
                  : estimatedCm(fresh.cm))
              }
              unit=" cm"
              source={snow?.newSnowSource}
              at={snow?.newSnowAsOf}
              estimate={fresh?.reported === false}
              onSky
            />
            <HeroStat
              data-snow-temp=""
              size="line"
              label={t.summitWord}
              value={
                snow?.temperatureC == null ? null : minus(snow.temperatureC)
              }
              unit="°"
              source={snow?.temperatureSource}
              at={snow?.temperatureAsOf}
              onSky
            />
          </div>
        </>
      }
      slope={
        slope ? (
          <ForecastProfile
            key={slope.resortId}
            forecast={full ? skiDays?.profileForecast : null}
            now={now}
            profile={slope}
            pins={
              full
                ? slopePins({
                    slope,
                    snow,
                    weather,
                    baseM,
                    summitM,
                    now,
                    locale,
                    t,
                  })
                : undefined
            }
          />
        ) : (
          <div
            aria-hidden="true"
            className={cn(
              "bg-linear-to-b from-[#2a63a5] to-[#7fb0dd]",
              full ? "h-[230px]" : "h-[74px]",
            )}
          />
        )
      }
    >
      <div className="flex flex-col gap-7 px-5 pt-3 pb-5">
        <div className="flex flex-col gap-2">
          <div className="flex gap-2.5">
            {onDirections && (
              <button
                type="button"
                onClick={onDirections}
                className="flex min-h-12 flex-auto items-center justify-center gap-1.5 rounded-[14px] bg-primary px-3 font-bold whitespace-nowrap max-[359px]:text-sm text-primary-foreground hover:bg-primary/90"
              >
                <CornerUpRight aria-hidden="true" className="size-4" />
                {t.goHere}
              </button>
            )}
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
          {/* a phone's half sheet has no row to spare: it is on the full page */}
          {(hotel || mapsLinks) && (
            <div
              className={cn("flex flex-col gap-1", !full && "max-md:hidden")}
            >
              {hotel && <div className="flex">{hotel}</div>}
              {mapsLinks}
            </div>
          )}
          {mappedRuns}
          {full && slope && (
            <SlopeNotes snow={snow} slope={slope} weather={weather} />
          )}
          {resortId && <AdultTickets id={resortId} now={now} />}
        </div>
        {full && (
          <>
            <LiftStatusBar lifts={lifts} />
            {report?.text && (
              <section data-surface-report>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="m-0 mr-auto text-[17px] font-bold text-ink">
                    {t.snowSurfaceHeading}
                  </h3>
                  <ConditionChip surface={weather?.surface} />
                  <q className="wrap-anywhere text-sm">{report.text}</q>
                </div>
                <SourceLabel
                  source={report.source}
                  at={report.asOf}
                  checkedAt={report.fetchedAt}
                />
              </section>
            )}
            <SnowHistory resortId={resortId} snow={snow} days={skiDays} />
            {today ? (
              <SkiDayStrip day={today} />
            ) : (
              loading && <div aria-hidden="true" className="h-[170px]" />
            )}
            {skiDays && <HourStrip days={skiDays} />}
            <section className="flex flex-col gap-2">
              <h3 className="m-0 text-[17px] leading-tight font-bold">
                {t.aboutMountain}
              </h3>
              {(summary || stats) && (
                <dl
                  data-resort-stats
                  className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"
                >
                  <Row label={t.verticalDrop}>
                    <span data-resort-vertical-m>
                      {verticalM != null
                        ? baseM != null && summitM != null
                          ? `${verticalM} m (${baseM}–${summitM} m)`
                          : `${verticalM} m`
                        : "—"}
                    </span>
                  </Row>
                  {stats && (
                    <>
                      <Row label={t.baseElevation}>
                        <span data-resort-base-m>
                          {baseM != null ? `${baseM} m` : "—"}
                        </span>
                      </Row>
                      <Row label={t.summitElevation}>
                        <span data-resort-summit-m>
                          {summitM != null ? `${summitM} m` : "—"}
                        </span>
                      </Row>
                    </>
                  )}
                  {stats?.runs != null && (
                    <Row label={t.totalRuns}>{`${stats.runs}`}</Row>
                  )}
                  {summary && summary.totalRunKm > 0 && (
                    <Row label={t.downhillRuns}>
                      {`${summary.totalRunKm.toFixed(1)} km`}
                      <span
                        aria-hidden="true"
                        className="mt-1 mb-0.5 flex h-2 overflow-hidden rounded-full"
                      >
                        {summary.runKmByColour.map((b) => (
                          <span
                            key={b.label}
                            style={{
                              width: `${(b.km / summary.totalRunKm) * 100}%`,
                              background: b.colour,
                            }}
                          />
                        ))}
                      </span>
                      <span className="sr-only">
                        {summary.runKmByColour
                          .map(
                            (b) =>
                              `${t[`run${b.label}`]} ${b.km.toFixed(1)} km`,
                          )
                          .join(", ")}
                      </span>
                    </Row>
                  )}
                  <Row label={lifts ? t.lifts : t.liftsOnMountain}>
                    <span data-resort-lifts>
                      {lifts?.total ??
                        catalogLifts ??
                        (summary?.liftsByType.length
                          ? liftsText(summary.liftsByType)
                          : "—")}
                    </span>
                    {lifts && (
                      <SourceLabel source={lifts.source} at={lifts.asOf} />
                    )}
                  </Row>
                </dl>
              )}
              {!summary && (!stats || failed) && (
                <p className="m-0 text-sm text-muted-foreground">
                  {failed ? t.failedRunsLifts : t.loadingRunsLifts}
                </p>
              )}
              {trailMap && (
                <a
                  href={trailMap}
                  target="_blank"
                  rel="noreferrer"
                  data-trail-map
                  className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-primary underline underline-offset-2"
                >
                  {locale === "ja"
                    ? "公式ゲレンデマップ ↗"
                    : "Official trail map ↗"}
                </a>
              )}
              {liveCamerasCount > 0 && onOpenCam && (
                <button
                  type="button"
                  onClick={onOpenCam}
                  className="flex min-h-12 items-center gap-1.5 self-start rounded-full border bg-background px-4 text-sm font-medium text-primary hover:bg-muted"
                >
                  <Video size={16} aria-hidden />
                  <span>{t.liveCams(liveCamerasCount)}</span>
                </button>
              )}
              {checkIn}
              <p className="m-0 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <a
                  href={website}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-primary underline underline-offset-2"
                >
                  {host}
                </a>
                {summary && <span>{t.measuredFromOsm}</span>}
              </p>
            </section>
          </>
        )}
      </div>
    </MapCard>
  );
}

const hourInHakuba = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  hour12: false,
});
/**
 * When "Open" can be said of a mountain: from the ski day's 06:00 to 17:00. Nobody gives us the
 * lifts' hours, so outside it (night skiing too) only the season is known.
 */
const isSkiHour = (now: Date) => {
  const hour = Number(hourInHakuba.format(now));
  return hour >= 6 && hour < 17;
};

/** Open, partly open or closed, by the season, the hour and the resort's own lift count. */
export function ResortStatus({
  isOpen,
  lifts,
  className,
}: {
  isOpen: boolean | null;
  lifts: ResortSnow["lifts"] | null;
  className?: string;
}) {
  const { t } = useI18n();
  const now = useNow(60_000);
  if (isOpen === null) return null;
  const inSeason = isOpen && lifts?.open !== 0;
  const running = inSeason && isSkiHour(now);
  const partly = running && lifts != null && lifts.open < lifts.total;
  return (
    <span
      data-resort-status
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 leading-none font-semibold",
        partly
          ? "bg-[#fff4d6] text-[#694700]"
          : running
            ? "bg-[#dff3e4] text-[#125c2a]"
            : "bg-[#e4e8ee] text-[#3a475c]",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          partly ? "bg-[#c98a00]" : running ? "bg-run-easy" : "bg-[#8390a3]",
        )}
      />
      {partly
        ? t.partlyOpen
        : running
          ? t.openNow
          : inSeason
            ? t.inSeason
            : isOpen
              ? t.noLiftsRunning // in season, but the resort's own count is 0
              : t.closedNow}
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 flex flex-col tabular-nums">{children}</dd>
    </div>
  );
}

/** A resort with no slope from the API is still a base and a summit, joined by a line. */
function straightProfile(
  baseM: number | null,
  summitM: number | null,
  resortId: string,
): Profile | null {
  if (baseM == null || summitM == null) return null;
  return {
    resortId,
    shape: "straight",
    source: "",
    points: [
      { distanceM: 0, elevationM: baseM },
      { distanceM: 1, elevationM: summitM },
    ],
    ridges: [],
    lifts: [],
  };
}

/** The numbers that belong to a height, each pinned there. */
export function slopePins({
  slope,
  snow,
  weather,
  baseM,
  summitM,
  now,
  locale,
  t,
}: {
  slope: Profile;
  snow: ResortSnow | null;
  weather: ResortWeather | null;
  baseM: number | null;
  summitM: number | null;
  now: Date;
  locale: "en" | "ja";
  t: Messages;
}): SlopePin[] {
  const low = slope.points[0].elevationM;
  const high = slope.points[slope.points.length - 1].elevationM;
  const kindAt = (kind: "reported" | "model", at?: string | null) =>
    isStale(at, now) ? "old" : kind;
  const pins: SlopePin[] = [
    {
      key: "summit",
      elevationM: high,
      kind: kindAt("model", snow?.temperatureAsOf),
      value: snow?.temperatureC == null ? "—" : `${minus(snow.temperatureC)}°`,
      note: `${t.summitWord} ${summitM ?? high} m`,
    },
  ];
  if (snow?.reportedDepthCm != null) {
    const height = reportedHeight(snow.reportedDepthAt, low);
    pins.push({
      key: "depth",
      elevationM: height ?? (low + high) / 2,
      heightUnknown: height === null,
      kind: kindAt("reported", snow.asOf),
      value: fmtCm(snow.reportedDepthCm),
      note: snow.reportedDepthAt
        ? `${pointLabel(snow.reportedDepthAt, locale)} · ${t.kindReported}`
        : t.snowReportedDepth,
    });
  } else if (snow?.summitDepthCm != null) {
    pins.push({
      key: "depth",
      elevationM: high,
      kind: kindAt("model", snow.asOf),
      value: fmtCm(snow.summitDepthCm),
      note: `${t.depthAtSummit} · ${t.kindModel}`,
    });
  }
  // the lift that climbs the most: where its top stands on the slope
  const main = slope.lifts[0];
  if (main && main.topElevationM < high - (high - low) * 0.08)
    pins.push({
      key: "lift",
      elevationM: main.topElevationM,
      kind: "place",
      value: `${main.topElevationM} m`,
      note: liftName(main.name, locale) ?? t.modeLift,
    });
  pins.push({
    key: "base",
    elevationM: low,
    kind: kindAt("model", snow?.temperatureAsOf),
    value: weather?.baseTempC == null ? "—" : `${minus(weather.baseTempC)}°`,
    note: `${t.baseWord} ${baseM ?? low} m`,
  });
  return pins;
}

/** The depth's own source and time, and what about the drawing isn't measured. */
export function SlopeNotes({
  snow,
  slope,
  weather,
}: {
  snow: ResortSnow | null;
  slope: Profile;
  weather: ResortWeather | null;
}) {
  const { locale, t } = useI18n();
  const point = snow?.reportedDepthAt;
  return (
    <div className="flex flex-col gap-0.5 text-[11px] leading-snug text-mute">
      {snow && snow.depthSource !== null && (
        <div data-depth-source={snow.depthSource} className="flex gap-1">
          <span>{t.snowDepthWord}:</span>
          <SourceLabel source={snow.source} at={snow.asOf} />
        </div>
      )}
      {weather?.baseTempC != null && (
        <div className="flex gap-1">
          <span>{t.baseWord}:</span>
          {/* one record holds the base's and the summit's temperature */}
          <SourceLabel
            source={snow?.temperatureSource}
            at={snow?.temperatureAsOf}
          />
        </div>
      )}
      {snow?.reportedDepthCm != null && reportedHeight(point, 0) === null && (
        <span>
          {point
            ? t.pointHeightUnknown(pointLabel(point, locale))
            : t.pointNotSaid}
        </span>
      )}
      {slope.shape === "straight" && <span>{t.straightProfile}</span>}
    </div>
  );
}

/** OpenSkiMap's "八方ゴンドラリフト「アダム」, Gondola Adam", in one language and short. */
function liftName(name: string | null, locale: "en" | "ja"): string | null {
  if (!name) return null;
  const names = name.split(", ");
  const one = locale === "ja" ? names[0] : names[names.length - 1];
  return one.length > 24 ? `${one.slice(0, 23)}…` : one;
}
