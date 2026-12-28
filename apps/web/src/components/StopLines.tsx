"use client";

import { useEffect, useState } from "react";
import {
  fetchStopLines,
  type StopLines as Lines,
  type StopLine,
} from "@/lib/api";
import { dayAfter, nowInHakuba } from "@/lib/depart-at";
import { type Locale, type Messages, useI18n } from "@/lib/i18n";

/** The official map shows live bus positions; we only have timetables (SPEC-bus-schedules v1.3). */
export const OFFICIAL_MAP = "https://gelandemap.com/v/hakubavalley";

const ruleText = (rule: StopLine["rule"], t: Messages) =>
  ({
    board_and_alight: "",
    board_only: t.boardingOnly,
    alight_only: t.dropOffOnly,
  })[rule];

const shortDate = (iso: string, locale: Locale) =>
  new Date(`${iso}T00:00:00+09:00`).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  });

type Loaded =
  | { status: "idle" | "loading" | "error" }
  | { status: "success"; data: Lines };

function useStopLines(stopId: string, at: string) {
  const [lines, setLines] = useState<Loaded>({ status: "idle" });
  const load = () => {
    if (lines.status !== "idle" && lines.status !== "error") return;
    setLines({ status: "loading" });
    fetchStopLines(stopId, at).then(
      (data) => setLines({ status: "success", data }),
      () => setLines({ status: "error" }),
    );
  };
  return { lines, load };
}

/**
 * What passes a stop: each line in its map colour, where it goes, its next times, the days
 * it runs and its fare; then where the data comes from (Hakuba Valley Promotion Board).
 */
function LinesList({
  lines,
  colors,
}: {
  lines: Loaded;
  colors?: Record<string, string>;
}) {
  const { locale, t } = useI18n();
  return (
    <>
      {lines.status === "loading" && (
        <p className="text-muted-foreground">{t.loadingWord}</p>
      )}
      {lines.status === "error" && (
        <p className="text-muted-foreground">{t.linesFailed}</p>
      )}
      {lines.status === "success" && lines.data.lines.length === 0 && (
        <p className="text-muted-foreground">{t.noLines}</p>
      )}
      {lines.status === "success" && lines.data.lines.length > 0 && (
        <ul aria-label={t.linesHere} className="mt-1 flex flex-col gap-1">
          {lines.data.lines.map((l) => (
            <li key={`${l.routeId}-${l.toward}-${l.rule}`}>
              <span
                className="rounded px-1 font-semibold"
                style={
                  colors?.[l.routeId]
                    ? { backgroundColor: colors[l.routeId], color: "#fff" }
                    : undefined
                }
                data-line-badge={l.routeId}
              >
                {l.routeId.toUpperCase()}
              </span>{" "}
              {t.toward(l.toward)}
              {ruleText(l.rule, t)}
              <br />
              <span className="text-muted-foreground">
                {l.nextTimes.length > 0
                  ? t.nextTimes(
                      l.nextTimes.join(", "),
                      l.rule === "alight_only",
                    )
                  : l.lastTime
                    ? t.serviceEnded
                    : t.noTimePrinted}
                {l.lastTime && t.lastTime(l.lastTime, l.rule === "alight_only")}
                {t.runsOn(
                  shortDate(l.serviceFrom, locale),
                  shortDate(l.serviceTo, locale),
                )}
                {l.freeWithPass ? t.freeWithPass : ` · ¥${l.adultJpy}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-muted-foreground">
        {lines.status === "success" && lines.data.basis === "expected"
          ? t.linesExpected
          : t.linesPublished}{" "}
        {t.livePositions}{" "}
        <a
          className="underline"
          href={OFFICIAL_MAP}
          target="_blank"
          rel="noopener"
        >
          {t.officialMap}
        </a>
      </p>
    </>
  );
}

/** The lines you can get on, not only off. */
const boardable = (lines: Lines) =>
  lines.lines.filter((l) => l.rule !== "alight_only");

/** Once a stop's last bus has gone, the next day's first one; null while buses still come. */
function useFirstTomorrow(stopId: string, at: string, today: Loaded) {
  const [first, setFirst] = useState<StopLine | null>(null);
  const lines = today.status === "success" ? boardable(today.data) : [];
  const ended =
    lines.some((l) => l.lastTime) && lines.every((l) => !l.nextTimes.length);
  useEffect(() => {
    if (!ended) return;
    let gone = false;
    const day = dayAfter(nowInHakuba(new Date(at)).slice(0, 10));
    fetchStopLines(stopId, `${day}T00:00:00+09:00`).then(
      (data) => {
        const [soonest] = boardable(data)
          .filter((l) => l.nextTimes.length > 0)
          .sort((a, b) => a.nextTimes[0].localeCompare(b.nextTimes[0]));
        if (!gone) setFirst(soonest ?? null);
      },
      () => {}, // the card says the service has ended either way
    );
    return () => {
      gone = true;
    };
  }, [ended, stopId, at]);
  return first;
}

/** The lines at a stop, loaded as soon as it shows: the map's bus stop card. */
export function StopLinesNow({
  stopId,
  at,
  colors,
}: {
  stopId: string;
  at: string;
  colors?: Record<string, string>;
}) {
  const { lines, load } = useStopLines(stopId, at);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per stop
  useEffect(load, [stopId]);
  // the stop's own moment: the card passes a new `at` each time it renders
  const [openedAt] = useState(at);
  const first = useFirstTomorrow(stopId, openedAt, lines);
  const { t } = useI18n();
  return (
    <div className="text-xs" data-stop-lines={stopId}>
      {first && (
        <p data-first-bus className="m-0 text-sm font-semibold text-ink">
          {t.firstBusTo(
            first.nextTimes[0],
            first.routeId.toUpperCase(),
            first.toward,
          )}
        </p>
      )}
      <LinesList lines={lines} colors={colors} />
    </div>
  );
}

/**
 * Every line at the boarding stop, loaded when opened: the stop popup the official map
 * has, from the same timetables our trip answer uses, so the two never disagree.
 */
export function StopLines({ stopId, at }: { stopId: string; at: string }) {
  const { t } = useI18n();
  const { lines, load } = useStopLines(stopId, at);
  return (
    <details
      className="text-xs"
      onToggle={(e) => e.currentTarget.open && load()}
      data-stop-lines={stopId}
    >
      <summary className="cursor-pointer text-teal-800 underline">
        {t.allLinesAtStop}
      </summary>
      <LinesList lines={lines} />
    </details>
  );
}
