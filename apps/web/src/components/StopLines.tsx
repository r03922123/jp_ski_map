"use client";

import { useEffect, useState } from "react";
import {
  fetchStopLines,
  type StopLines as Lines,
  type StopLine,
} from "@/lib/api";

/** The official map shows live bus positions; we only have timetables (SPEC-bus-schedules v1.3). */
export const OFFICIAL_MAP = "https://gelandemap.com/v/hakubavalley";

const RULE: Record<StopLine["rule"], string> = {
  board_and_alight: "",
  board_only: " · boarding only",
  alight_only: " · drop-off only",
};

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00+09:00`).toLocaleDateString("en", {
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
  return (
    <>
      {lines.status === "loading" && (
        <p className="text-muted-foreground">Loading…</p>
      )}
      {lines.status === "error" && (
        <p className="text-muted-foreground">Couldn't load the lines.</p>
      )}
      {lines.status === "success" && lines.data.lines.length === 0 && (
        <p className="text-muted-foreground">No line stops here that day.</p>
      )}
      {lines.status === "success" && lines.data.lines.length > 0 && (
        <ul
          aria-label="Lines at this stop"
          className="mt-1 flex flex-col gap-1"
        >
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
              to {l.toward}
              {RULE[l.rule]}
              <br />
              <span className="text-muted-foreground">
                {l.nextTimes.length > 0
                  ? `${l.rule === "alight_only" ? "Arrives" : "Next"} ${l.nextTimes.join(", ")}`
                  : l.lastTime
                    ? "Service ended"
                    : "No time printed at this stop"}
                {l.lastTime &&
                  ` · Last ${l.rule === "alight_only" ? "arrival" : "departure"} ${l.lastTime}`}
                {" · runs "}
                {shortDate(l.serviceFrom)}–{shortDate(l.serviceTo)}
                {l.freeWithPass
                  ? " · free with a Hakuba Valley pass"
                  : ` · ¥${l.adultJpy}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-muted-foreground">
        {lines.status === "success" && lines.data.basis === "expected"
          ? "Times expected from last season's Hakuba Valley Promotion Board timetables; this season's aren't out yet."
          : "Times from the Hakuba Valley Promotion Board's published timetables."}{" "}
        Live bus positions:{" "}
        <a
          className="underline"
          href={OFFICIAL_MAP}
          target="_blank"
          rel="noopener"
        >
          Hakuba Valley Promotion Board map
        </a>
      </p>
    </>
  );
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
  return (
    <div className="text-xs" data-stop-lines={stopId}>
      <LinesList lines={lines} colors={colors} />
    </div>
  );
}

/**
 * Every line at the boarding stop, loaded when opened: the stop popup the official map
 * has, from the same timetables our trip answer uses, so the two never disagree.
 */
export function StopLines({ stopId, at }: { stopId: string; at: string }) {
  const { lines, load } = useStopLines(stopId, at);
  return (
    <details
      className="text-xs"
      onToggle={(e) => e.currentTarget.open && load()}
      data-stop-lines={stopId}
    >
      <summary className="cursor-pointer text-teal-800 underline">
        All lines at this stop
      </summary>
      <LinesList lines={lines} />
    </details>
  );
}
