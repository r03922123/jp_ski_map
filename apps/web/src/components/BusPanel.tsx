"use client";

import { cn } from "cn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BusFare } from "@/components/BusFare";
import { ChangeTrips } from "@/components/ChangeTrips";
import { DateTimeField } from "@/components/DateTimeField";
import { LeaveBy } from "@/components/LeaveBy";
import { type Leg, LegStrip } from "@/components/LegStrip";
import { StopLines } from "@/components/StopLines";
import { StopList } from "@/components/StopList";
import type {
  BusOption,
  BusResult,
  JourneyResult,
  NightResult,
  PlaceBusResult,
  Resort,
} from "@/lib/api";
import {
  type BusSort,
  elapsedSeconds,
  sortOptions,
  tightMinutes,
} from "@/lib/bus-sort";
import { changeTrips } from "@/lib/change-trips";
import { clampDepart, departRange, type SeasonSpan } from "@/lib/depart-at";
import { boardingWalk, formatDuration } from "@/lib/format";
import { type I18nValue, type Locale, useI18n } from "@/lib/i18n";
import { busLineColor, MODE_COLORS } from "@/lib/mode-colors";
import { alightIndexOf } from "@/lib/nav/bus-journey";
import { useOffline } from "@/lib/offline";
import { useNow } from "@/lib/use-now";

const SHUTTLE_PAGE = "https://www.hakubavalley.com/en/access_en/shuttlebus_en/";
/** Who rides free, and how the rest pay: read there on 2026-12-28. */
const FARES_PAGE = `${SHUTTLE_PAGE}#shuttle_pay`;

type Loadable<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; retry?: () => void }
  | { status: "success"; data: T };

/** A destination that isn't a resort: the panel lists the shuttles to it (SPEC-web-app v1.11). */
type BusPlace = {
  name: string;
  result: Loadable<PlaceBusResult>;
  onClear: () => void;
};

export type BusPanelProps = {
  resorts: Resort[];
  result: Loadable<BusResult>;
  /** a resort in the To box: list only its buses (SPEC-web-app v1.13 rule 5) */
  onlyResortId?: string | null;
  place?: BusPlace | null;
  /** trips to the destination that change buses; idle with no destination */
  journeys?: Loadable<JourneyResult>;
  night: Loadable<NightResult>;
  showNight: boolean;
  onShowNightChange: (show: boolean) => void;
  /** hide the paid Hakuba Valley Line; the API filters before it caps the options */
  freeOnly: boolean;
  onFreeOnlyChange: (freeOnly: boolean) => void;
  /** local Hakuba time, "YYYY-MM-DDTHH:mm" */
  departAt: string;
  onDepartAtChange: (value: string) => void;
  /** official season span of the timetable, constraining the Leave after box */
  seasonSpan?: SeasonSpan | null;
  selected: BusOption | null;
  onSelect: (option: BusOption) => void;
  /** optional routeId -> hex color map for line badges */
  lineColors?: Record<string, string>;
  /** the same trip the other way round; absent when it can't be turned */
  onPlanReturn?: () => void;
  /** Guide the chosen journey step by step (SPEC-pilot "bus pilot"). */
  onStart?: () => void;
  /** why Start didn't start (e.g. far from the stop) */
  startNote?: string | null;
};

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const hhmm = (iso: string) => clock.format(new Date(iso));
// "Dec 13": no year, timetables repeat each season
const monthDay = (ymd: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-US", {
    timeZone: "Asia/Tokyo",
    month: "short",
    day: "numeric",
  }).format(new Date(`${ymd}T00:00:00+09:00`));
function nextMorningDepart(
  departAt: string,
  range: { min: string; max: string },
): string | null {
  const ymd = departAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + 1);
  const next = `${d.toISOString().slice(0, 10)}T08:00`;
  return next >= range.min && next <= range.max ? next : null;
}
const walk = (s: number, locale: Locale) =>
  s < 60 ? (locale === "ja" ? "1分未満" : "<1 min") : formatDuration(s, locale);

const alightName = (option: BusOption) =>
  option.rideStops[alightIndexOf(option)]?.name ?? "";

/** The stops this option rides through, boarding to getting off. */
export function rideStopRows(
  option: Pick<BusOption, "rideStops" | "alightStopId">,
) {
  return option.rideStops
    .slice(0, alightIndexOf(option) + 1)
    .map(({ stopId, name, time }) => ({ stopId, name, time }));
}

/**
 * The chosen option's answer (its journey and Start). It comes into view when it appears,
 * so a choice is never left below the sheet's fold (v1.9, cluster F; Google shows the
 * chosen trip, BC-L1).
 */
function ChosenTrip({
  revealKey,
  children,
}: {
  /** changes when the answer grows (Start arrives once the walk is known): reveal again */
  revealKey: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(new Set<string>());
  // once per state: a route refetch that hides and brings back Start doesn't jump again
  useEffect(() => {
    if (shown.current.has(revealKey)) return;
    shown.current.add(revealKey);
    ref.current?.scrollIntoView?.({ block: "nearest" });
    // a trip taller than the sheet lines up at its top, which left Start just below a
    // 360×740 screen: the last part (Start, or the note in its place) comes into view too
    ref.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" });
  }, [revealKey]);
  return <div ref={ref}>{children}</div>;
}

/** Google-transit-style timeline for the chosen option: walk → board → ride → arrive. */
function Journey({
  option,
  placeName,
}: {
  option: BusOption;
  placeName?: string;
}) {
  const { locale, t } = useI18n();
  const line = option.routeId.toUpperCase();
  const stops = Math.max(option.rideStops.length - 1, 0);
  const ride = option.timed
    ? `${t.stopsCount(stops)} · ${
        option.rideS != null
          ? formatDuration(option.rideS, locale)
          : t.timeNotPublished
      }`
    : `${t.stopsCount(stops)} · ${t.timesNotPublished}`;
  return (
    <ol
      aria-label={t.journeyLabel}
      className="ml-1 flex flex-col gap-0.5 border-l-2 border-teal-700 pl-3 text-xs"
    >
      <li>
        🚶 {t.walkTo(boardingWalk(option.walkS, locale), option.boardStopName)}
      </li>
      <li>
        🚏 {t.boardAt} {timeOf(option.departsAt, option.departureTimeSource)} ·{" "}
        {t.waitLabel} {walk(option.waitS, locale)}
        {!option.timed && ` (${t.departsFrom(option.firstStopName)})`}
        <StopLines
          key={`${option.boardStopId}-${option.departsAt}`}
          stopId={option.boardStopId}
          at={option.departsAt}
        />
      </li>
      <li>
        🚌 {t.lineWord} {line} · {ride}
        <StopList stops={rideStopRows(option)} className="mt-0.5 mb-1" />
      </li>
      {placeName && option.walkToPlaceS != null ? (
        <>
          <li>
            🚏 {t.getOffAt} {alightName(option)}
            {option.arrivesAt
              ? ` ${timeOf(option.arrivesAt, option.arrivalTimeSource)}`
              : ""}
          </li>
          <li>
            🚶 {t.walkTo(walk(option.walkToPlaceS, locale), placeName)}
            {option.doorArrivesAt
              ? ` · ${t.arriveWord.toLowerCase()} ${timeOf(option.doorArrivesAt, option.arrivalTimeSource)}`
              : ""}
          </li>
        </>
      ) : (
        <li>
          ⛷ {alightName(option) && `${t.getOffAt} ${alightName(option)} · `}
          {t.arriveWord}
          {option.arrivesAt
            ? ` ${timeOf(option.arrivesAt, option.arrivalTimeSource)}`
            : ""}
        </li>
      )}
      {isEstimated(option) && (
        <li className="text-muted-foreground">{t.estimatedNote}</li>
      )}
      {option.sourceUrl && (
        <li>
          📄{" "}
          <a
            className="underline"
            href={option.sourceUrl}
            target="_blank"
            rel="noopener"
          >
            {t.lineTimetable(line)}
            {option.sourceUrl.endsWith(".pdf") ? " (PDF)" : ""}
          </a>
        </li>
      )}
      <li className="text-muted-foreground">{t.busPathApprox}</li>
    </ol>
  );
}

/** The chosen trip's answer: its whole time, then each leg as its share of it. */
function TripTotal({
  option,
  lineColor,
}: {
  option: BusOption;
  lineColor?: string;
}) {
  const { locale } = useI18n();
  const total = elapsedSeconds(option);
  const legs: Leg[] = [
    {
      key: "to-stop",
      mode: "walk",
      seconds: option.walkS,
      color: MODE_COLORS.walk.hex,
      label: boardingWalk(option.walkS, locale),
    },
    {
      key: "ride",
      mode: "bus",
      seconds: option.rideS,
      color: lineColor ?? MODE_COLORS.bus.hex,
      label:
        option.rideS != null
          ? `${option.routeId.toUpperCase()} ${formatDuration(option.rideS, locale)}`
          : option.routeId.toUpperCase(),
    },
  ];
  if (option.walkToPlaceS)
    legs.push({
      key: "from-stop",
      mode: "walk",
      seconds: option.walkToPlaceS,
      color: MODE_COLORS.walk.hex,
      label: walk(option.walkToPlaceS, locale),
    });
  return (
    <div className="flex flex-col gap-1.5 pt-1 pb-2">
      {option.timed && option.departureTimeSource !== "unknown" && (
        <LeaveBy
          departure={option.departsAt}
          walkS={option.walkS}
          estimated={option.departureTimeSource === "estimated"}
        />
      )}
      {total != null && (
        <p
          data-trip-total
          className="m-0 text-lg leading-tight font-semibold text-ink tabular-nums"
        >
          {formatDuration(total, locale)}
        </p>
      )}
      <LegStrip legs={legs} />
    </div>
  );
}

/** A road-time estimate, not a printed time, gets "≈" (SPEC-bus-schedules v1.4). */
const timeOf = (iso: string, source: BusOption["arrivalTimeSource"]) =>
  `${source === "estimated" ? "≈" : ""}${hhmm(iso)}`;

const isEstimated = (o: BusOption) =>
  o.departureTimeSource === "estimated" || o.arrivalTimeSource === "estimated";

function OptionButton({
  departAt,
  option,
  selected,
  lineColor,
  tag,
  onSelect,
}: {
  option: BusOption;
  departAt: string;
  selected: boolean;
  lineColor?: string;
  tag?: string | null;
  onSelect: (o: BusOption) => void;
}) {
  const { locale, t } = useI18n();
  const now = useNow(30_000);
  const offline = useOffline();
  const total = elapsedSeconds(option);
  const spare = tightMinutes(option);
  const line = option.routeId.toUpperCase();
  const bg = lineColor ?? MODE_COLORS.bus.hex;
  const refMs =
    now.getTime() > 0 ? now.getTime() : Date.parse(`${departAt}:00+09:00`);
  const minsUntil = Math.round((Date.parse(option.departsAt) - refMs) / 60_000);
  // an untimed trip's departsAt is its first stop's, not this one's: no countdown to it
  const left = option.timed && minsUntil < 0;
  const showMins = option.timed && !offline && minsUntil <= 180;

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(option)}
      data-departed={left || undefined}
      className={cn(
        "flex min-h-14 w-full items-center rounded-lg px-2 py-1 text-left hover:bg-muted",
        // the same selected look as a resort row (T3)
        selected && "bg-accent ring-1 ring-primary hover:bg-accent",
        left && !offline && "opacity-40",
      )}
    >
      <span className="flex min-h-10 w-full items-center gap-3">
        <span className="w-20 shrink-0 text-lg leading-tight font-bold text-ink tabular-nums">
          {!option.timed
            ? "—"
            : left && !offline
              ? t.departedWord
              : showMins
                ? t.inMinutes(minsUntil)
                : timeOf(option.departsAt, option.departureTimeSource)}
          {offline && option.timed && (
            <span className="block text-[11px] font-semibold text-mute">
              {t.cachedWord}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold text-white"
              style={{ backgroundColor: bg }}
            >
              {line}
            </span>
            {/* a bus you may miss is no recommendation: the warning takes the tag's place */}
            {spare !== null ? (
              <span
                data-tight
                className="truncate rounded-full bg-[#fff4d6] px-2 py-0.5 text-[11px] font-semibold text-[#694700]"
              >
                {t.minutesToSpare(spare)}
              </span>
            ) : (
              tag && (
                <span className="truncate rounded-full bg-[#e8edf3] px-2 py-0.5 text-[11px] font-semibold text-[#34465f]">
                  {tag}
                </span>
              )
            )}
          </span>
          {/* wraps: where to get on is what the row is for */}
          <span data-board className="text-xs text-mute">
            {t.walkLabel} {boardingWalk(option.walkS, locale)} · {t.boardAt}{" "}
            {option.boardStopName}
          </span>
          <BusFare ride={option} />
          {/* to a place: where you get off decides the walk left */}
          {option.walkToPlaceS != null && (
            <span className="text-xs text-mute">
              {`${t.getOffAt} ${alightName(option)} · ${t.walkLabel} ${walk(option.walkToPlaceS, locale)}`}
            </span>
          )}
        </span>
        {option.timed && option.arrivesAt ? (
          <span className="flex shrink-0 flex-col items-end gap-0.5 text-[13px] text-ink tabular-nums">
            <span>
              {`${timeOf(option.departsAt, option.departureTimeSource)} → ${timeOf(option.arrivesAt, option.arrivalTimeSource)}`}
            </span>
            {total != null && (
              <span className="text-xs text-mute">
                {formatDuration(total, locale)} {t.totalLabel}
              </span>
            )}
          </span>
        ) : (
          <span className="max-w-36 shrink-0 text-right text-xs text-mute">
            {t.departsFrom(option.firstStopName)}{" "}
            {timeOf(option.departsAt, option.departureTimeSource)} ·{" "}
            {t.stopTimesNotPublished}
          </span>
        )}
      </span>
    </button>
  );
}

/** Trip numbers repeat across directions, so the boarding stop and time matter too. */
const sameOption = (a: BusOption | null, b: BusOption) =>
  a?.routeId === b.routeId &&
  a.trip === b.trip &&
  a.resortId === b.resortId &&
  a.boardStopId === b.boardStopId &&
  a.departsAt === b.departsAt;

type RowProps = Pick<
  BusPanelProps,
  "departAt" | "selected" | "onSelect" | "onStart" | "startNote"
> & { sort: BusSort };

/** One option, and its journey and Start when it is the chosen one. */
function OptionRow({
  departAt,
  option,
  placeName,
  selected,
  lineColor,
  tag,
  onSelect,
  onStart,
  startNote,
}: Omit<RowProps, "sort"> & {
  option: BusOption;
  placeName?: string;
  lineColor?: string;
  tag?: string | null;
}) {
  const { t } = useI18n();
  const isSelected = sameOption(selected, option);
  return (
    <div>
      <OptionButton
        departAt={departAt}
        option={option}
        selected={isSelected}
        lineColor={lineColor}
        tag={tag}
        onSelect={onSelect}
      />
      {isSelected && (
        <ChosenTrip revealKey={onStart ? "start" : "journey"}>
          <TripTotal option={option} lineColor={lineColor} />
          <Journey option={option} placeName={placeName} />
          {onStart && (
            <button
              type="button"
              aria-label={t.startBusJourney}
              className="mt-1 ml-1 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground shadow hover:bg-primary/90"
              onClick={onStart}
            >
              ▶ {t.startWord}
            </button>
          )}
          {startNote && (
            <output className="mt-1 ml-1 block text-xs text-amber-800">
              {startNote}
            </output>
          )}
        </ChosenTrip>
      )}
    </div>
  );
}

const optionKey = (o: BusOption) =>
  `${o.routeId}-${o.trip}-${o.boardStopId}-${o.departsAt}`;

/** What to show instead of a list, or undefined once there are answers to list. */
function serviceNotice(
  result: Loadable<
    Pick<
      BusResult,
      "status" | "nextServiceDate" | "basis" | "newerSourcePending"
    >
  >,
  { locale, t }: Pick<I18nValue, "locale" | "t">,
  onJumpToDate?: (value: string) => void,
): ReactNode | undefined {
  if (result.status === "idle") return null;
  if (result.status === "loading") {
    return <p className="text-sm text-muted-foreground">{t.findingBuses}</p>;
  }
  if (result.status === "error") {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-sm text-destructive">
          {t.busLoadError}
        </p>
        {result.retry && (
          <button
            type="button"
            className="min-h-11 rounded-full border border-primary/40 bg-primary/5 px-4 text-sm font-medium text-primary hover:bg-primary/10"
            onClick={result.retry}
          >
            {t.tryAgain}
          </button>
        )}
      </div>
    );
  }
  const data = result.data;
  if (data.status === "awaiting_review") {
    return <p className="text-sm text-muted-foreground">{t.awaitingReview}</p>;
  }
  if (data.status === "no_service") {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted-foreground">
          {t.noServiceDate}
          {data.nextServiceDate
            ? t.nextFrom(monthDay(data.nextServiceDate, locale))
            : ""}
          .{data.basis === "expected" && t.dateExpected}
          {data.newerSourcePending && t.newTimetableSoon}
        </p>
        {data.nextServiceDate && onJumpToDate && (
          <button
            type="button"
            className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
            onClick={() => onJumpToDate(`${data.nextServiceDate}T08:00`)}
          >
            {t.seeSchedule(monthDay(data.nextServiceDate, locale))}
          </button>
        )}
      </div>
    );
  }
  return undefined;
}

type TomorrowProps = {
  tomorrowMorning: string | null;
  onJumpToDate: (value: string) => void;
};

function TomorrowButton({ tomorrowMorning, onJumpToDate }: TomorrowProps) {
  const { t } = useI18n();
  if (!tomorrowMorning) return null;
  return (
    <button
      type="button"
      className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
      onClick={() => onJumpToDate(tomorrowMorning)}
    >
      {t.checkTomorrow}
    </button>
  );
}

/**
 * What there is to say after the direct buses to one destination: the trips with a change, and
 * that there is no bus at all only once those have been asked for too.
 */
function Changes({
  journeys = { status: "idle" },
  direct,
  destination,
  noDirect,
  noBus,
  departAt,
  lineColors,
  tomorrow,
}: {
  journeys?: Loadable<JourneyResult>;
  direct: BusOption[];
  destination: string;
  noDirect: string;
  noBus: string;
  departAt: string;
  lineColors?: Record<string, string>;
  tomorrow: ReactNode;
}) {
  const { t } = useI18n();
  const trips =
    journeys.status === "success" ? changeTrips(journeys.data, direct) : [];
  const list = trips.length > 0 && (
    <ChangeTrips
      // a new answer opens its first trip again
      key={`${departAt}|${destination}`}
      trips={trips}
      destination={destination}
      lineColors={lineColors}
    />
  );
  if (direct.length > 0) return list || null;
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted-foreground">
        {journeys.status === "idle" || (journeys.status === "success" && !list)
          ? noBus
          : noDirect}
      </p>
      {journeys.status === "loading" && (
        <p className="text-sm text-muted-foreground">{t.findingChanges}</p>
      )}
      {journeys.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {t.changesFailed}
        </p>
      )}
      {list && <div className="w-full">{list}</div>}
      {tomorrow}
    </div>
  );
}

function Results({
  departAt,
  resorts,
  result,
  journeys,
  onlyResortId,
  freeOnly,
  selected,
  onSelect,
  onStart,
  startNote,
  sort,
  onJumpToDate,
  tomorrowMorning,
  lineColors,
}: RowProps &
  Pick<
    BusPanelProps,
    | "resorts"
    | "result"
    | "journeys"
    | "onlyResortId"
    | "freeOnly"
    | "lineColors"
  > &
  TomorrowProps) {
  const { locale, t } = useI18n();
  const notice = serviceNotice(result, { locale, t }, onJumpToDate);
  if (notice !== undefined || result.status !== "success") return notice;
  const data = result.data;
  if (data.resorts.length === 0 && !onlyResortId) {
    return (
      <div className="flex flex-col items-start gap-2">
        <SeasonNotice data={data} />
        <p className="text-sm text-muted-foreground">
          {t.noMoreToday(freeOnly)}
        </p>
        <TomorrowButton
          tomorrowMorning={tomorrowMorning}
          onJumpToDate={onJumpToDate}
        />
      </div>
    );
  }
  const names = new Map(
    resorts.map((r) => [r.id, locale === "ja" ? r.name.ja : r.name.en]),
  );
  const listed = onlyResortId
    ? data.resorts.filter((r) => r.resortId === onlyResortId)
    : data.resorts;
  return (
    <div className="flex flex-col gap-3">
      <SeasonNotice data={data} />
      {listed.map((r) => {
        const name = names.get(r.resortId) ?? r.resortId;
        const sorted = sortOptions(r.options, sort);
        const [fastest] = sortOptions(r.options, "arrival");
        // one of each at most, and none on the rest: a tag two rows share says nothing
        const leastWalk = sorted.reduce(
          (best, o) => (o.walkS < best.walkS ? o : best),
          fastest,
        );
        return (
          <section
            key={r.resortId}
            aria-label={name}
            className="flex flex-col gap-1"
          >
            <h3 className="text-sm font-semibold">{name}</h3>
            {sorted.map((o) => {
              const tag =
                o === fastest
                  ? t.tagEarliest
                  : o === leastWalk
                    ? t.tagLeastWalking
                    : null;
              return (
                <OptionRow
                  key={optionKey(o)}
                  departAt={departAt}
                  option={o}
                  selected={selected}
                  lineColor={busLineColor(o.routeId, lineColors)}
                  tag={tag}
                  onSelect={onSelect}
                  onStart={onStart}
                  startNote={startNote}
                />
              );
            })}
          </section>
        );
      })}
      {onlyResortId && (
        <Changes
          journeys={journeys}
          direct={listed.flatMap((r) => r.options)}
          destination={names.get(onlyResortId) ?? onlyResortId}
          noDirect={t.noDirectToResort(freeOnly)}
          noBus={
            data.resorts.length > 0
              ? t.noneToResort(freeOnly)
              : t.noMoreToday(freeOnly)
          }
          departAt={departAt}
          lineColors={lineColors}
          tomorrow={
            <TomorrowButton
              tomorrowMorning={tomorrowMorning}
              onJumpToDate={onJumpToDate}
            />
          }
        />
      )}
    </div>
  );
}

/** The next direct shuttles to a place, such as back to the lodging (v1.11). */
function PlaceResults({
  place,
  journeys,
  lineColors,
  freeOnly,
  sort,
  onJumpToDate,
  tomorrowMorning,
  ...rowProps
}: RowProps &
  TomorrowProps & {
    place: BusPlace;
    journeys?: Loadable<JourneyResult>;
    lineColors?: Record<string, string>;
    freeOnly: boolean;
  }) {
  const { locale, t } = useI18n();
  const toResorts = (
    <button
      type="button"
      className="inline-flex min-h-11 items-center self-start text-xs underline"
      onClick={place.onClear}
    >
      {t.shuttlesToResorts}
    </button>
  );
  const { result } = place;
  const notice = serviceNotice(result, { locale, t }, onJumpToDate);
  if (notice !== undefined || result.status !== "success") {
    return (
      <div className="flex flex-col gap-2">
        {toResorts}
        {notice}
      </div>
    );
  }
  const data = result.data;
  return (
    <div className="flex flex-col gap-2">
      {toResorts}
      <SeasonNotice data={data} />
      {data.options.length > 0 && (
        <div className="flex flex-col gap-1">
          {sortOptions(data.options, sort).map((o) => (
            <OptionRow
              key={optionKey(o)}
              option={o}
              placeName={place.name}
              {...rowProps}
            />
          ))}
        </div>
      )}
      {data.options.some((o) => !o.timed) && (
        <p className="text-xs text-muted-foreground">{t.stopOrderVaries}</p>
      )}
      <Changes
        journeys={journeys}
        direct={data.options}
        destination={place.name}
        noDirect={t.noneToPlace(freeOnly)}
        noBus={t.noneToPlace(freeOnly)}
        departAt={rowProps.departAt}
        lineColors={lineColors}
        tomorrow={
          <TomorrowButton
            tomorrowMorning={tomorrowMorning}
            onJumpToDate={onJumpToDate}
          />
        }
      />
    </div>
  );
}

/** Whether the times are the published timetable or a projection of last season's. */
function SeasonNotice({
  data,
}: {
  data: Pick<BusResult, "basis" | "newerSourcePending">;
}) {
  const { t } = useI18n();
  if (data.basis !== "expected") {
    return <p className="text-xs text-muted-foreground">{t.scheduledTimes}</p>;
  }
  return (
    <p className="text-xs text-muted-foreground">
      <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
        {t.expectedWord}
      </span>
      {t.basedOnLast} {data.newerSourcePending ? t.newerOut : t.notPublishedYet}
    </p>
  );
}

const CHIP =
  "flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 whitespace-nowrap has-checked:border-primary has-checked:bg-accent has-disabled:opacity-50 md:min-h-9";

export function BusPanel(props: BusPanelProps) {
  const { locale, t } = useI18n();
  const { departAt, onDepartAtChange, showNight, onShowNightChange, night } =
    props;
  // computed per render: a page left open overnight moves its range on
  const range = departRange(undefined, props.seasonSpan);
  const tomorrowMorning = nextMorningDepart(departAt, range);
  const jumpToDate = (value: string) => {
    const clamped = clampDepart(value, range);
    setDraftDepart(clamped);
    onDepartAtChange(clamped);
  };
  const [sort, setSort] = useState<BusSort>("arrival");
  // Keep a local draft so stepping month/day/year in datetime-local does not snap back mid-edit.
  const [draftDepart, setDraftDepart] = useState(departAt);
  useEffect(() => {
    setDraftDepart(departAt);
  }, [departAt]);
  // The season can load after an edit, which was then held to today–a year ahead: hold it to
  // the season too. "Now" (no edit) stays, and the panel says when the shuttles start.
  const edited = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the range moves, not on each edit
  useEffect(() => {
    if (!edited.current || document.activeElement?.id === "depart-at") return;
    const clamped = clampDepart(departAt, range);
    if (clamped !== departAt) onDepartAtChange(clamped);
  }, [range.min, range.max]);
  return (
    <div className="flex flex-col gap-3">
      {/* v1.45.1: on a phone one row that scrolls sideways, so that the buses come first */}
      <fieldset
        aria-label={t.busOptions}
        className="-mx-4 my-0 flex min-w-0 items-center gap-2 border-0 px-4 py-0.5 text-sm max-md:overflow-x-auto max-md:[scrollbar-width:none] md:flex-wrap"
      >
        <div className="flex shrink-0 items-center gap-2">
          <label htmlFor="depart-at" className="font-medium">
            {t.leaveAfter}
          </label>
          <DateTimeField
            id="depart-at"
            className="min-h-11 rounded-md border bg-background px-2 py-1 md:min-h-9"
            value={draftDepart}
            min={range.min}
            max={range.max}
            onChange={(e) => {
              const next = e.target.value;
              edited.current = true;
              if (next !== "" && next > range.max) {
                setDraftDepart(range.max);
                onDepartAtChange(range.max);
                return;
              }
              setDraftDepart(next);
              if (next === "" || next >= range.min) {
                onDepartAtChange(next);
              }
            }}
            onBlur={() => {
              const clamped = clampDepart(draftDepart, range);
              setDraftDepart(clamped);
              if (clamped !== departAt) onDepartAtChange(clamped);
            }}
          />
        </div>
        {props.onPlanReturn && !showNight && (
          <button
            type="button"
            className={cn(CHIP, "font-semibold text-primary")}
            onClick={props.onPlanReturn}
          >
            {t.planReturn}
          </button>
        )}
        <label className={CHIP}>
          <input
            type="checkbox"
            checked={showNight}
            onChange={(e) => onShowNightChange(e.target.checked)}
          />
          {t.nightBus}
        </label>
        <label className={CHIP}>
          <input
            type="checkbox"
            checked={props.freeOnly}
            // the night list has no paid line to hide
            disabled={showNight}
            onChange={(e) => props.onFreeOnlyChange(e.target.checked)}
          />
          {t.freePassOnly}
        </label>
        {!showNight && (
          <div className="flex shrink-0 items-center gap-2">
            <label htmlFor="bus-sort" className="font-medium">
              {t.sortWord}
            </label>
            <select
              id="bus-sort"
              className="min-h-11 rounded-md border bg-background px-2 py-1 md:min-h-9"
              value={sort}
              onChange={(e) => setSort(e.target.value as BusSort)}
            >
              <option value="arrival">{t.sortArrival}</option>
              <option value="walk">{t.sortWalk}</option>
            </select>
          </div>
        )}
      </fieldset>

      {showNight ? (
        night.status === "success" && night.data.departures.length > 0 ? (
          <div className="flex flex-col gap-2">
            <SeasonNotice data={night.data} />
            <ol className="flex flex-col gap-1 text-sm">
              {night.data.departures.map((d) => (
                <li key={`${d.routeId}-${d.departsAt}-${d.boardStopId}`}>
                  <span className="font-semibold tabular-nums">
                    {hhmm(d.departsAt)}
                  </span>{" "}
                  {t.fromTowards(d.boardStopName, d.towards)}
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · {t.walkLabel} {walk(d.walkS, locale)}
                  </span>
                  <BusFare ride={d} />
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {night.status === "loading" ? t.findingNight : t.noNight}
          </p>
        )
      ) : props.place ? (
        <PlaceResults
          departAt={departAt}
          place={props.place}
          journeys={props.journeys}
          lineColors={props.lineColors}
          freeOnly={props.freeOnly}
          selected={props.selected}
          onSelect={props.onSelect}
          onStart={props.onStart}
          startNote={props.startNote}
          sort={sort}
          onJumpToDate={jumpToDate}
          tomorrowMorning={tomorrowMorning}
        />
      ) : (
        <Results
          {...props}
          sort={sort}
          onJumpToDate={jumpToDate}
          tomorrowMorning={tomorrowMorning}
        />
      )}

      <p className="text-xs text-muted-foreground">
        {t.timetableNote}{" "}
        <a
          className="underline"
          href={SHUTTLE_PAGE}
          target="_blank"
          rel="noopener"
        >
          {t.timetableSource}
        </a>
        .
      </p>
      <p data-fare-note className="text-xs text-muted-foreground">
        {t.fareNote}{" "}
        <a
          className="underline"
          href={FARES_PAGE}
          target="_blank"
          rel="noopener"
        >
          {t.fareSource}
        </a>
      </p>
    </div>
  );
}
