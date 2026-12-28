"use client";

import { type ReactNode, useRef } from "react";
import type { Resort } from "@/lib/api";
import { formatArrival, formatDuration } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import type { LineStops, LiveTrip } from "./live";
import { parchmentWords } from "./strings";
import { RideSample } from "./TripInk";
import { changesOf, type Leg, type Ride, whyNone } from "./trip";

const FARES = "https://www.hakubavalley.com/en/access_en/shuttlebus_en/";
const WORTH_SAYING_S = 60; // a shorter walk is the stop at the door

const clock = (at: string) => formatArrival(new Date(at), 0);
/** "Tue 29 Dec", of a day in Hakuba. */
const dayOf = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "Asia/Tokyo",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(`${day.slice(0, 10)}T12:00:00+09:00`));

type Trip = {
  data: LiveTrip | undefined;
  isError: boolean;
  isPending: boolean;
  refetch: () => void;
};

/** From and To, and in one line what came of them: the trip, or why there is none. */
export function TripForm({
  resorts,
  from,
  to,
  onChoose,
  cleared,
  trip,
  day,
  onDay,
}: {
  resorts: Resort[];
  from: string | null;
  to: string | null;
  onChoose: (from: string | null, to: string | null) => void;
  /** goes up when the page empties the boxes. Safari says nothing of a choice equal to the last
   *  one made by hand in a box, though the page emptied it since: a new box has no last one */
  cleared: number;
  trip: Trip;
  /** the later day asked for; null: from now */
  day: string | null;
  onDay: (day: string | null) => void;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const now = useNow(60_000);
  const { data } = trip;
  const status = useRef<HTMLOutputElement>(null);
  // the pressed button goes away: the keyboard's place is then what came of it
  const press = (act: () => void) => () => {
    act();
    status.current?.focus();
  };
  const rides = data?.result.journeys[0]?.rides;
  const none = data && !rides ? whyNone(data.result) : null;
  const left = rides && Date.parse(rides[0].departs.at) < now.getTime();
  const next = data?.result.nextServiceDate;

  const moment = ({ at, source }: Ride["departs"]) =>
    source === "road-estimate" ? `${clock(at)} ${words.estimate}` : clock(at);

  const pick = (
    label: string,
    value: string | null,
    other: string | null,
    choose: (id: string | null) => void,
    name: string,
  ) => (
    <div className="pm-pick">
      <label htmlFor={`parchment-${name}`}>{label}</label>
      <select
        key={cleared}
        id={`parchment-${name}`}
        data-trip-end={name}
        value={value ?? ""}
        onChange={(e) => choose(e.target.value || null)}
      >
        <option value="">{words.chooseResort}</option>
        {resorts.map((r) => (
          <option key={r.id} value={r.id} disabled={r.id === other}>
            {locale === "ja" ? r.name.ja : r.name.en}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <section aria-label={words.trip} className="pm-trip" data-trip-form>
      <div className="pm-picks">
        {pick(words.from, from, to, (id) => onChoose(id, to), "from")}
        {pick(words.to, to, from, (id) => onChoose(from, id), "to")}
      </div>
      {/* always there, so that a screen reader hears it change */}
      <output ref={status} tabIndex={-1} data-trip-status className="block">
        {trip.isPending && t.loadingWord}
        {data &&
          (rides ? (
            <>
              <b>
                {moment(rides[0].departs)} →{" "}
                {moment(rides[rides.length - 1].arrives)}
              </b>
              {" · "}
              {dayOf(data.at, locale)} · {words.changes(rides.length - 1)}
              {left && ` · ${words.hasLeft}`}
            </>
          ) : (
            none &&
            (none === "awaiting"
              ? t.awaitingReview
              : words[none](dayOf(data.at, locale), data.at.slice(11)))
          ))}
      </output>
      {trip.isError && (
        <div role="alert">
          {words.tripFailed}{" "}
          <button
            type="button"
            className="pm-quiet"
            onClick={press(trip.refetch)}
          >
            {t.tryAgain}
          </button>
        </div>
      )}
      {left && (
        <button
          type="button"
          className="pm-quiet"
          onClick={press(() => (day ? onDay(null) : trip.refetch()))}
        >
          {words.fromNow}
        </button>
      )}
      {data && !rides && !day && next && (
        <button
          type="button"
          data-next-day={next}
          className="pm-quiet"
          onClick={press(() => onDay(next))}
        >
          {words.nextDay(dayOf(next, locale))}
        </button>
      )}
    </section>
  );
}

/** The whole trip in words: all that the drawing says, and what it can't. */
export function TripWords({
  data,
  ends,
  legs,
  stopName,
}: {
  data: LiveTrip;
  ends: [Resort, Resort];
  /** the rides as drawn, null for one that can't be; null while the bus map is on its way */
  legs: (Leg | null)[] | null;
  stopName: (stop: { stopId: string; name: string }) => string;
}) {
  const { locale } = useI18n();
  const words = parchmentWords(locale);
  const trip = data.result.journeys[0];
  if (!trip) return null;
  const { rides } = trip;
  const changes = changesOf(rides);
  const name = (s: Ride["board"]) => stopName({ stopId: s.id, name: s.name });
  const place = (r: Resort) => (locale === "ja" ? r.name.ja : r.name.en);
  const onFoot = (walk: Ride["walk"], to: string) =>
    (walk.durationS ?? walk.slowS) >= WORTH_SAYING_S && (
      <li data-trip-walk>
        {words.walkTo(formatDuration(walk.durationS ?? walk.slowS, locale), to)}
      </li>
    );
  const time = ({ at, source }: Ride["departs"]) => (
    <>
      <time dateTime={at}>
        <b>{clock(at)}</b>
      </time>
      {source === "road-estimate" && ` ${words.estimate}`}
    </>
  );
  return (
    <section aria-labelledby="parchment-trip" data-trip>
      <h2 id="parchment-trip" className="pm-section-title">
        {place(ends[0])} → {place(ends[1])}
      </h2>
      <p className="m-0 text-[15px]">
        {words.leavingAfter(dayOf(data.at, locale), data.at.slice(11))}{" "}
        {words.timetableTimes}
      </p>
      <ol className="pm-rides">
        {onFoot(rides[0].walk, name(rides[0].board))}
        {rides.flatMap((ride, i): ReactNode[] => {
          const line = ride.routeId.toUpperCase();
          const change = changes[i - 1];
          return [
            change && (
              <li key={`change ${ride.departs.at}`} data-trip-wait>
                {change.walkS > 0 &&
                  `${words.walkUpTo(formatDuration(change.walkS, locale), name(ride.board))} `}
                <b>{words.wait(change.waitMin)}</b> {words.at(name(ride.board))}
              </li>
            ),
            <li key={ride.departs.at} data-trip-leg={ride.routeId}>
              <span className="flex items-center gap-2">
                <RideSample index={i} />
                <b>{words.line(line)}</b>
              </span>
              <span className="block">
                {time(ride.departs)} {name(ride.board)}
              </span>
              <span className="block">
                → {time(ride.arrives)} {name(ride.alight)}
              </span>
              <span className="block text-[15px]">
                <Fare line={data.lines.get(ride.routeId)} />
                {ride.sourceUrl && (
                  <>
                    {" · "}
                    <a href={ride.sourceUrl} target="_blank" rel="noopener">
                      {words.timetable(line)}
                    </a>
                  </>
                )}
              </span>
              {legs && !legs[i] && (
                <span data-not-drawn className="block italic">
                  {words.notDrawn}
                </span>
              )}
            </li>,
          ];
        })}
        {onFoot(trip.walkToPlace, place(ends[1]))}
      </ol>
      <p className="mt-2 mb-0 text-[15px]">
        {words.fares}{" "}
        <a href={FARES} target="_blank" rel="noopener">
          {words.faresLink}
        </a>
      </p>
    </section>
  );
}

function Fare({ line }: { line: LineStops | undefined }) {
  const { locale } = useI18n();
  const words = parchmentWords(locale);
  if (!line) return words.fareUnknown;
  if (line.adultJpy === 0) return words.free;
  return `${words.adult(line.adultJpy.toLocaleString("en"))}${line.freeWithPass ? words.passFree : ""}`;
}
