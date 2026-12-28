"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { distances, stopsAlong, walk } from "./footsteps";
import { type Point, pathOf } from "./project";
import type { Leg } from "./trip";

const STRIDE_PX = 16; // from one print to the next

/**
 * A toy bear's foot, toes towards +x: four oval toes over one big, domed pad. Our own drawing,
 * at print size, with gaps between its parts that still show on a phone.
 */
const PAD =
  "M0.8 0C0.8 2.6 -0.8 4.6 -3 5.7C-5 6.6 -7.8 6.2 -8.2 4.2C-8.5 2 -8.5 -2 -8.2 -4.2C-7.8 -6.2 -5 -6.6 -3 -5.7C-0.8 -4.6 0.8 -2.6 0.8 0Z";
const TOES = [
  { x: 2.6, y: -5.6, turn: -14 },
  { x: 5.4, y: -2.3, turn: -8 },
  { x: 5.4, y: 2.3, turn: 8 },
  { x: 2.6, y: 5.6, turn: 14 },
] as const;

function BearPrint() {
  return (
    <>
      <path d={PAD} />
      {TOES.map(({ x, y, turn }) => (
        <ellipse
          key={turn}
          data-toe
          rx={2.2}
          ry={1.75}
          transform={`translate(${x} ${y}) rotate(${turn})`}
        />
      ))}
    </>
  );
}

export type RoutePath = { routeId: string; points: Point[] };

/** The shuttle lines in dashed ink, the chosen one bold with its stops. `px` is one pixel. */
export const BusLines = memo(function BusLines({
  routes,
  chosen,
  stops,
  faded: back = false,
  px,
}: {
  routes: RoutePath[];
  /** the chosen line in the chosen direction */
  chosen: RoutePath | null;
  /** its stops in order; null while they are unknown, or it doesn't run today */
  stops: Point[] | null;
  /** a trip is drawn over them: they step back as for a chosen line */
  faded?: boolean;
  px: number;
}) {
  const faded = useMemo(
    () => routes.map((r) => ({ id: r.routeId, d: pathOf(r.points) })),
    [routes],
  );
  const bold = useMemo(() => chosen && pathOf(chosen.points), [chosen]);
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g
        stroke="#8c3b2a"
        strokeWidth={1.5 * px}
        strokeDasharray={`${5 * px} ${5 * px}`}
        opacity={chosen || back ? 0.3 : 0.75}
      >
        {faded.map((r) => (
          <path key={r.id} data-parchment-line={r.id} d={r.d} />
        ))}
      </g>
      {chosen && bold && (
        <g data-chosen-line={chosen.routeId}>
          <path d={bold} stroke="#f2e3c0" strokeWidth={7 * px} />
          <path
            d={bold}
            stroke="#8c3b2a"
            strokeWidth={3 * px}
            strokeDasharray={`${9 * px} ${6 * px}`}
          />
          {stops?.map((s, i) => (
            <circle
              // biome-ignore lint/suspicious/noArrayIndexKey: a loop stops twice at one place; the order is fixed
              key={i}
              cx={s.x}
              cy={s.y}
              r={4.2 * px}
              fill="#f2e3c0"
              stroke="#8c3b2a"
              strokeWidth={2 * px}
            />
          ))}
        </g>
      )}
    </g>
  );
});

/**
 * A bear's footprints walk a line, or all rides of a trip, from stop to stop: a drawing, not a bus's
 * position. In a layer of their own, so that a step doesn't draw the whole sheet again.
 */
export function Footprints({
  id,
  legs,
  rounds,
  viewBox,
  px,
}: {
  id: string;
  /** one after the other; between two of them they wait for the next bus */
  legs: Leg[];
  /** how often to walk it before they are gone; without it, on and on */
  rounds?: number;
  viewBox: string;
  /** one pixel at the zoom the walk is made for */
  px: number;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const steps = useMemo(() => {
    let length = 0;
    const stops: number[] = [];
    const changes: number[] = [];
    for (const leg of legs) {
      if (length) changes.push(length);
      for (const s of stopsAlong(leg.points, leg.stops)) stops.push(length + s);
      length += distances(leg.points).at(-1) ?? 0;
    }
    return walk(length, stops, STRIDE_PX * px, changes);
  }, [legs, px]);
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
  const d = legs.map((leg) => pathOf(leg.points)).join("");
  const timing = {
    dur: `${steps.seconds}s`,
    keyTimes: steps.keyTimes,
    calcMode: "discrete",
    repeatCount: rounds ?? "indefinite",
  };
  return (
    <svg
      ref={svg}
      aria-hidden="true"
      data-footprints={id}
      viewBox={viewBox}
      className="absolute inset-0 size-full"
      fill="#3b2a18"
    >
      {steps.prints.map((print, foot) => (
        <g
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of feet
          key={foot}
          data-footprint={foot % 2 ? "right" : "left"}
          opacity={0}
        >
          <g
            transform={`scale(${px}) translate(0 ${foot % 2 ? 7 : -7}) scale(1 ${foot % 2 ? 1 : -1})`}
          >
            <BearPrint />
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
