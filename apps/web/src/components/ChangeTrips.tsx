"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { BusFare } from "@/components/BusFare";
import { LeaveBy } from "@/components/LeaveBy";
import type { ChangeTrip } from "@/lib/api";
import { arrivalOfTrip } from "@/lib/change-trips";
import { boardingWalk, formatDuration } from "@/lib/format";
import { type Locale, useI18n } from "@/lib/i18n";
import { busLineColor } from "@/lib/mode-colors";

type Ride = ChangeTrip["rides"][number];

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
/** A road-time estimate, not a printed time, gets "≈", as on a direct bus. */
const timeOf = ({ at, source }: Ride["departs"]) =>
  `${source === "road-estimate" ? "≈" : ""}${clock.format(new Date(at))}`;

const secondsBetween = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 1000;

const isEstimated = (trip: ChangeTrip) =>
  trip.rides.some(
    (r) =>
      r.departs.source === "road-estimate" ||
      r.arrives.source === "road-estimate",
  );

function LineBadge({
  ride,
  lineColors,
}: {
  ride: Ride;
  lineColors?: Record<string, string>;
}) {
  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold text-white"
      style={{ backgroundColor: busLineColor(ride.routeId, lineColors) }}
    >
      {ride.routeId.toUpperCase()}
    </span>
  );
}

/** Getting off one bus and onto the next: how long there is, and how much of it is a walk. */
function changeText(
  last: Ride,
  next: Ride,
  locale: Locale,
  t: ReturnType<typeof useI18n>["t"],
) {
  const minutes = formatDuration(
    secondsBetween(last.arrives.at, next.departs.at),
    locale,
  );
  return last.alight.id === next.board.id
    ? t.changeHere(minutes, next.board.name)
    : // the slow end of the range: the plan allows for it
      t.changeOnFoot(
        minutes,
        next.board.name,
        formatDuration(Math.max(60, next.walk.slowS), locale),
      );
}

function Trip({
  trip,
  open,
  onToggle,
  lineColors,
  destination,
}: {
  trip: ChangeTrip;
  open: boolean;
  onToggle: () => void;
  lineColors?: Record<string, string>;
  destination: string;
}) {
  const { locale, t } = useI18n();
  const { rides } = trip;
  const [first, last] = [rides[0], rides[rides.length - 1]];
  const toStop = first.walk.durationS ?? 0;
  const toPlace = trip.walkToPlace.durationS ?? 0;
  // from when you have to leave for the first bus, as a direct trip's total
  const total = secondsBetween(first.departs.at, arrivalOfTrip(trip)) + toStop;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-1 text-left hover:bg-muted"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-1">
            {rides.map((ride, i) => (
              <span key={ride.departs.at} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden="true">›</span>}
                <LineBadge ride={ride} lineColors={lineColors} />
              </span>
            ))}
          </span>
          <span className="text-xs text-mute">
            {t.changesCount(trip.changes)} · {t.boardAt} {first.board.name}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 text-[13px] text-ink tabular-nums">
          <span>{`${timeOf(first.departs)} → ${timeOf(last.arrives)}`}</span>
          <span className="text-xs text-mute">
            {formatDuration(total, locale)} {t.totalLabel}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-mute ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mx-2 py-1">
          <LeaveBy
            departure={first.departs.at}
            walkS={first.walk.durationS}
            estimated={first.departs.source === "road-estimate"}
          />
          <ol
            aria-label={t.journeyLabel}
            className="mb-1 ml-3 flex flex-col gap-1 border-l-2 border-teal-700 pl-3 text-xs"
          >
            {first.walk.durationS != null && (
              <li>
                🚶 {t.walkTo(boardingWalk(toStop, locale), first.board.name)}
              </li>
            )}
            {rides.map((ride, i) => (
              <li key={ride.departs.at} className="flex flex-col gap-1">
                {i > 0 && (
                  <span className="font-semibold">
                    🔁 {changeText(rides[i - 1], ride, locale, t)}
                  </span>
                )}
                <span>
                  🚌 {t.lineWord} {ride.routeId.toUpperCase()} ·{" "}
                  {timeOf(ride.departs)} {ride.board.name} →{" "}
                  {timeOf(ride.arrives)} {ride.alight.name}
                  {ride.sourceUrl && (
                    <>
                      {" · "}
                      <a
                        className="underline"
                        href={ride.sourceUrl}
                        target="_blank"
                        rel="noopener"
                      >
                        {t.lineTimetable(ride.routeId.toUpperCase())}
                      </a>
                    </>
                  )}
                </span>
                <BusFare ride={ride} />
              </li>
            ))}
            {rides.filter(
              (ride) => ride.routeId === "v1" || ride.routeId === "v2",
            ).length > 1 && <li className="text-mute">{t.transferFare}</li>}
            {toPlace > 0 && (
              <li>
                🚶 {t.walkTo(formatDuration(toPlace, locale), destination)}
              </li>
            )}
            {isEstimated(trip) && (
              <li className="text-muted-foreground">{t.estimatedNote}</li>
            )}
          </ol>
        </div>
      )}
    </li>
  );
}

/** The trips that change buses, soonest first; the first is open, so its change is in view. */
export function ChangeTrips({
  trips,
  destination,
  lineColors,
}: {
  trips: ChangeTrip[];
  destination: string;
  lineColors?: Record<string, string>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section aria-label={t.withAChange} className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">{t.withAChange}</h3>
      <ul className="flex flex-col gap-1">
        {trips.map((trip, i) => (
          <Trip
            key={trip.rides.map((r) => r.departs.at + r.routeId).join()}
            trip={trip}
            destination={destination}
            lineColors={lineColors}
            open={open === i}
            onToggle={() => setOpen(open === i ? null : i)}
          />
        ))}
      </ul>
    </section>
  );
}
