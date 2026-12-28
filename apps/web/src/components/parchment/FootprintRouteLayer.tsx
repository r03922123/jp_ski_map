"use client";

import { useEffect, useMemo, useRef } from "react";
import { distances, stopsAlong, walk } from "./footsteps";
import { type Point, pathOf, SHEET } from "./project";

export type RoutePath = { routeId: string; points: Point[] };

const VIEW = `0 0 ${SHEET.width} ${SHEET.height}`;
// inside the frame: some lines go on to Omachi, past the sheet's edge
const INSIDE = "inset(2.1% 3.4%)";

/**
 * The shuttle lines in dashed ink, the chosen one bold with its stops. Footprints walk it from
 * stop to stop: a drawing, not a bus's position. `still` draws no footprints.
 */
export function FootprintRouteLayer({
  routes,
  chosen,
  stops,
  still,
}: {
  routes: RoutePath[];
  /** the chosen line in the chosen direction */
  chosen: RoutePath | null;
  /** its stops in order; null while they are unknown, or it doesn't run today */
  stops: Point[] | null;
  still: boolean;
}) {
  const faded = useMemo(
    () => routes.map((r) => ({ id: r.routeId, d: pathOf(r.points) })),
    [routes],
  );
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox={VIEW}
        className="pointer-events-none absolute inset-0 size-full"
        style={{ clipPath: INSIDE }}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g
          stroke="#9a5a43"
          strokeWidth={1.8}
          strokeDasharray="6 6"
          opacity={chosen ? 0.3 : 0.6}
        >
          {faded.map((r) => (
            <path key={r.id} data-parchment-line={r.id} d={r.d} />
          ))}
        </g>
        {chosen && (
          <g data-chosen-line={chosen.routeId}>
            <path d={pathOf(chosen.points)} stroke="#f2e3c0" strokeWidth={8} />
            <path
              d={pathOf(chosen.points)}
              stroke="#8c3b2a"
              strokeWidth={3.2}
              strokeDasharray="10 7"
            />
            {stops?.map((s, i) => (
              <circle
                // biome-ignore lint/suspicious/noArrayIndexKey: a loop stops twice at one place; the order is fixed
                key={i}
                cx={s.x}
                cy={s.y}
                r={4.6}
                fill="#f2e3c0"
                stroke="#8c3b2a"
                strokeWidth={2.2}
              />
            ))}
          </g>
        )}
      </svg>
      {chosen && stops && !still && (
        // a key of its own: another line or direction starts from its first step
        <Footprints
          key={pathOf(chosen.points)}
          routeId={chosen.routeId}
          points={chosen.points}
          stops={stops}
        />
      )}
    </>
  );
}

function Footprints({
  routeId,
  points,
  stops,
}: {
  routeId: string;
  points: Point[];
  stops: Point[];
}) {
  const svg = useRef<SVGSVGElement>(null);
  const steps = useMemo(
    () => walk(distances(points).at(-1) ?? 0, stopsAlong(points, stops)),
    [points, stops],
  );
  // nobody sees a hidden tab's footprints
  useEffect(() => {
    const follow = () => {
      if (document.hidden) svg.current?.pauseAnimations?.();
      else svg.current?.unpauseAnimations?.();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => document.removeEventListener("visibilitychange", follow);
  }, []);
  if (!steps) return null;
  const d = pathOf(points);
  const timing = {
    dur: `${steps.seconds}s`,
    keyTimes: steps.keyTimes,
    calcMode: "discrete",
    repeatCount: "indefinite",
  };
  return (
    <svg
      ref={svg}
      aria-hidden="true"
      data-footprints={routeId}
      viewBox={VIEW}
      className="pointer-events-none absolute inset-0 size-full"
      style={{ clipPath: INSIDE }}
      fill="#3b2a18"
    >
      {steps.prints.map((print, foot) => (
        <g
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of feet
          key={foot}
          data-footprint={foot % 2 ? "right" : "left"}
          opacity={0}
        >
          <g transform={`translate(0 ${foot % 2 ? 5.5 : -5.5})`}>
            <ellipse cx={2.2} rx={5.4} ry={2.9} />
            <ellipse cx={-6} rx={2.4} ry={2.3} />
          </g>
          <animateMotion
            {...timing}
            path={d}
            rotate="auto"
            keyPoints={print.keyPoints}
          />
          <animate {...timing} attributeName="opacity" values={print.opacity} />
        </g>
      ))}
    </svg>
  );
}
