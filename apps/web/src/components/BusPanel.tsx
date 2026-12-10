"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { StopList } from "@/components/StopList";
import type {
  BusOption,
  BusResult,
  NightResult,
  PlaceBusResult,
  Resort,
} from "@/lib/api";
import { clampDepart, departRange, type SeasonSpan } from "@/lib/depart-at";
import { formatDuration } from "@/lib/format";
import { alightIndexOf } from "@/lib/nav/bus-journey";
import { cn } from "@/lib/utils";

export const SHUTTLE_PAGE =
  "https://www.hakubavalley.com/en/access_en/shuttlebus_en/";

type Loadable<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "success"; data: T };

/** A destination that isn't a resort: the panel lists the shuttles to it (SPEC-web-app v1.11). */
export type BusPlace = {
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
const monthDay = (ymd: string) =>
  new Intl.DateTimeFormat("en-US", {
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
const walk = (s: number) => (s < 60 ? "<1 min" : formatDuration(s));

const alightName = (option: BusOption) =>
  option.rideStops[alightIndexOf(option)]?.name ?? "";

/** Walking at both ends of the ride (v1.35). */
const walkOf = (o: BusOption) => o.walkS + (o.walkToPlaceS ?? 0);

const arrivalOf = (o: BusOption) => o.doorArrivesAt ?? o.arrivesAt;

export type BusSort = "arrival" | "walk";

/** Compare by rank arrays: the first key, then the next on a tie. */
const byRank =
  (rank: (o: BusOption) => number[]) => (a: BusOption, b: BusOption) => {
    const rb = rank(b);
    return rank(a).reduce((d, x, i) => d || x - rb[i], 0);
  };

const arrivalRank = (o: BusOption) => [
  Date.parse(arrivalOf(o) ?? o.departsAt),
  walkOf(o),
];

const walkRank = (o: BusOption) => {
  const at = arrivalOf(o);
  return [walkOf(o), at ? 0 : 1, Date.parse(at ?? o.departsAt)];
};

// shortcut: sorts only the options the API returned (3 per resort, 5 to a place);
// ask the API for a longer list if a farther trip with less walking should show up
const sortOptions = (options: BusOption[], sort: BusSort) => {
  if (sort === "walk") return [...options].sort(byRank(walkRank));
  // A trip with no published arrival keeps its place in the API's order (by departure):
  // it may still arrive before a later timed trip. The timed trips fill the other places.
  const timed = options.filter(arrivalOf).sort(byRank(arrivalRank)).values();
  return options.map((o) => (arrivalOf(o) ? (timed.next().value ?? o) : o));
};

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
  const line = option.routeId.toUpperCase();
  const stops = Math.max(option.rideStops.length - 1, 0);
  const ride = option.timed
    ? `${stops} ${stops === 1 ? "stop" : "stops"} · ${
        option.rideS != null
          ? formatDuration(option.rideS)
          : "time not published"
      }`
    : `${stops} ${stops === 1 ? "stop" : "stops"} · times not published`;
  return (
    <ol
      aria-label="Journey"
      className="ml-1 flex flex-col gap-0.5 border-l-2 border-teal-700 pl-3 text-xs"
    >
      <li>
        🚶 Walk {walk(option.walkS)} to {option.boardStopName}
      </li>
      <li>
        🚏 Board {hhmm(option.departsAt)}
        {!option.timed && ` (departs ${option.firstStopName})`}
      </li>
      <li>
        🚌 Line {line} · {ride}
        <StopList stops={rideStopRows(option)} className="mt-0.5 mb-1" />
      </li>
      {placeName && option.walkToPlaceS != null ? (
        <>
          <li>
            🚏 Get off {alightName(option)}
            {option.arrivesAt ? ` ${hhmm(option.arrivesAt)}` : ""}
          </li>
          <li>
            🚶 Walk {walk(option.walkToPlaceS)} to {placeName}
            {option.doorArrivesAt
              ? ` · arrive ${hhmm(option.doorArrivesAt)}`
              : ""}
          </li>
        </>
      ) : (
        <li>⛷ Arrive{option.arrivesAt ? ` ${hhmm(option.arrivesAt)}` : ""}</li>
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
            {line} timetable
            {option.sourceUrl.endsWith(".pdf") ? " (PDF)" : ""}
          </a>
        </li>
      )}
      <li className="text-muted-foreground">
        Bus path on the map is approximate.
      </li>
    </ol>
  );
}

function OptionButton({
  option,
  selected,
  onSelect,
}: {
  option: BusOption;
  selected: boolean;
  onSelect: (o: BusOption) => void;
}) {
  const line = option.routeId.toUpperCase();
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(option)}
      className={cn(
        "flex w-full items-start gap-2 rounded-lg p-2 text-left hover:bg-muted",
        // the same selected look as a resort row (T3)
        selected && "bg-accent ring-1 ring-primary hover:bg-accent",
      )}
    >
      <span className="mt-0.5 rounded bg-teal-700 px-1.5 text-xs font-bold text-white">
        {line}
      </span>
      <span className="flex flex-col gap-0.5 text-sm">
        {option.timed && option.arrivesAt ? (
          <span className="font-semibold tabular-nums">
            {hhmm(option.departsAt)} → {hhmm(option.arrivesAt)}
            {option.rideS != null && (
              <span className="font-normal text-muted-foreground">
                {" "}
                ({formatDuration(walkOf(option) + option.rideS)})
              </span>
            )}
          </span>
        ) : (
          <span>
            <span className="font-semibold">
              Departs {option.firstStopName} {hhmm(option.departsAt)}
            </span>
            <span className="text-muted-foreground">
              {" "}
              · stop times not published
            </span>
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          Board {option.boardStopName} · walk {walk(option.walkS)} · wait{" "}
          {walk(option.waitS)}
        </span>
        {option.walkToPlaceS != null && (
          <span className="text-xs text-muted-foreground">
            {`Get off ${alightName(option)} · walk ${walk(option.walkToPlaceS)}`}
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
  "selected" | "onSelect" | "onStart" | "startNote"
> & { sort: BusSort };

/** One option, and its journey and Start when it is the chosen one. */
function OptionRow({
  option,
  placeName,
  selected,
  onSelect,
  onStart,
  startNote,
}: Omit<RowProps, "sort"> & { option: BusOption; placeName?: string }) {
  const isSelected = sameOption(selected, option);
  return (
    <div>
      <OptionButton option={option} selected={isSelected} onSelect={onSelect} />
      {isSelected && (
        <ChosenTrip revealKey={onStart ? "start" : "journey"}>
          <Journey option={option} placeName={placeName} />
          {onStart && (
            <button
              type="button"
              aria-label="Start bus journey"
              className="mt-1 ml-1 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground shadow hover:bg-primary/90"
              onClick={onStart}
            >
              ▶ Start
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
  onJumpToDate?: (value: string) => void,
): ReactNode | undefined {
  if (result.status === "idle") return null;
  if (result.status === "loading") {
    return <p className="text-sm text-muted-foreground">Finding buses…</p>;
  }
  if (result.status === "error") {
    return (
      <p role="alert" className="text-sm text-destructive">
        Couldn't load shuttle times right now.
      </p>
    );
  }
  const data = result.data;
  if (data.status === "awaiting_review") {
    return (
      <p className="text-sm text-muted-foreground">
        The latest shuttle timetables are transcribed but still awaiting review,
        so they aren't shown yet.
      </p>
    );
  }
  if (data.status === "no_service") {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted-foreground">
          No shuttle service on this date
          {data.nextServiceDate
            ? ` — next from ${monthDay(data.nextServiceDate)}`
            : ""}
          .
          {data.basis === "expected" &&
            " That date is expected from last season's timetable."}
          {data.newerSourcePending &&
            " A new timetable is out and will be added soon."}
        </p>
        {data.nextServiceDate && onJumpToDate && (
          <button
            type="button"
            className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
            onClick={() => onJumpToDate(`${data.nextServiceDate}T08:00`)}
          >
            See {monthDay(data.nextServiceDate)} schedule
          </button>
        )}
      </div>
    );
  }
  return undefined;
}

function Results({
  resorts,
  result,
  onlyResortId,
  freeOnly,
  selected,
  onSelect,
  onStart,
  startNote,
  sort,
  onJumpToDate,
  tomorrowMorning,
}: RowProps &
  Pick<BusPanelProps, "resorts" | "result" | "onlyResortId" | "freeOnly"> & {
    onJumpToDate: (value: string) => void;
    tomorrowMorning: string | null;
  }) {
  const notice = serviceNotice(result, onJumpToDate);
  if (notice !== undefined || result.status !== "success") return notice;
  const data = result.data;
  if (data.resorts.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2">
        <SeasonNotice data={data} />
        <p className="text-sm text-muted-foreground">
          {freeOnly
            ? "No free shuttles after this time today."
            : "No more departures after this time today."}
        </p>
        {tomorrowMorning && (
          <button
            type="button"
            className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
            onClick={() => onJumpToDate(tomorrowMorning)}
          >
            Check tomorrow 08:00
          </button>
        )}
      </div>
    );
  }
  const names = new Map(resorts.map((r) => [r.id, r.name.en]));
  const listed = onlyResortId
    ? data.resorts.filter((r) => r.resortId === onlyResortId)
    : data.resorts;
  return (
    <div className="flex flex-col gap-3">
      <SeasonNotice data={data} />
      {listed.length === 0 && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">
            No {freeOnly ? "free" : "more"} shuttles to this resort after this
            time.
          </p>
          {tomorrowMorning && (
            <button
              type="button"
              className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
              onClick={() => onJumpToDate(tomorrowMorning)}
            >
              Check tomorrow 08:00
            </button>
          )}
        </div>
      )}
      {listed.map((r) => {
        const name = names.get(r.resortId) ?? r.resortId;
        return (
          <section
            key={r.resortId}
            aria-label={name}
            className="flex flex-col gap-1"
          >
            <h3 className="text-sm font-semibold">{name}</h3>
            {sortOptions(r.options, sort).map((o) => (
              <OptionRow
                key={optionKey(o)}
                option={o}
                selected={selected}
                onSelect={onSelect}
                onStart={onStart}
                startNote={startNote}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** The next direct shuttles to a place, such as back to the lodging (v1.11). */
function PlaceResults({
  place,
  freeOnly,
  sort,
  onJumpToDate,
  tomorrowMorning,
  ...rowProps
}: RowProps & {
  place: BusPlace;
  freeOnly: boolean;
  onJumpToDate: (value: string) => void;
  tomorrowMorning: string | null;
}) {
  const toResorts = (
    <button
      type="button"
      className="inline-flex min-h-11 items-center self-start text-xs underline"
      onClick={place.onClear}
    >
      Shuttles to resorts
    </button>
  );
  const { result } = place;
  const notice = serviceNotice(result, onJumpToDate);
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
      {data.options.length === 0 ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">
            No {freeOnly ? "free" : "direct"} shuttle to this place after this
            time.
          </p>
          {tomorrowMorning && (
            <button
              type="button"
              className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
              onClick={() => onJumpToDate(tomorrowMorning)}
            >
              Check tomorrow 08:00
            </button>
          )}
        </div>
      ) : (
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
        <p className="text-xs text-muted-foreground">
          Where stop times aren't published, the stop order may vary.
        </p>
      )}
    </div>
  );
}

/** Whether the times are the published timetable or a projection of last season's. */
function SeasonNotice({
  data,
}: {
  data: Pick<BusResult, "basis" | "newerSourcePending">;
}) {
  if (data.basis !== "expected") {
    return <p className="text-xs text-muted-foreground">Scheduled times.</p>;
  }
  return (
    <p className="text-xs text-muted-foreground">
      <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
        Expected
      </span>
      Based on last season's timetable.{" "}
      {data.newerSourcePending
        ? "A newer timetable is out and will be added soon, so check before you go."
        : "The operator hasn't published this season's yet, so check before you go."}
    </p>
  );
}

export function BusPanel(props: BusPanelProps) {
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
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        {/* v1.26: label beside the box, one row fewer before the options */}
        <div className="flex items-center gap-2">
          <label htmlFor="depart-at" className="font-medium">
            Leave after
          </label>
          <input
            id="depart-at"
            type="datetime-local"
            className="rounded-md border bg-background px-2 py-1"
            value={draftDepart}
            min={range.min}
            max={range.max}
            onChange={(e) => {
              const next = e.target.value;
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
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showNight}
            onChange={(e) => onShowNightChange(e.target.checked)}
          />
          Night bus
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={props.freeOnly}
            // the night list has no paid line to hide
            disabled={showNight}
            onChange={(e) => props.onFreeOnlyChange(e.target.checked)}
          />
          Free shuttles only
        </label>
        {!showNight && (
          <div className="flex items-center gap-2">
            <label htmlFor="bus-sort" className="font-medium">
              Sort
            </label>
            <select
              id="bus-sort"
              className="rounded-md border bg-background px-2 py-1"
              value={sort}
              onChange={(e) => setSort(e.target.value as BusSort)}
            >
              <option value="arrival">Earliest arrival</option>
              <option value="walk">Shortest walk</option>
            </select>
          </div>
        )}
      </div>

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
                  from {d.boardStopName} towards {d.towards}
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · walk {walk(d.walkS)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {night.status === "loading"
              ? "Finding night buses…"
              : "No night bus from nearby stops at this time."}
          </p>
        )
      ) : props.place ? (
        <PlaceResults
          place={props.place}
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
        Timetables may change without notice and buses can be full — arrive
        early. Source:{" "}
        <a
          className="underline"
          href={SHUTTLE_PAGE}
          target="_blank"
          rel="noopener"
        >
          Hakuba Valley shuttle timetables
        </a>
        .
      </p>
    </div>
  );
}
