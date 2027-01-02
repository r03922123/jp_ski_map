import { memo } from "react";
import { pathOf } from "./project";
import type { Leg } from "./trip";

const PAPER = "#f2e3c0";

/** Each ride has its own dash as well as its own ink: long, dotted, dash and dot, whole. */
const RIDES = [
  { ink: "#8c3b2a", dash: [9, 6], width: 3.4 },
  { ink: "#3b2a18", dash: [0.1, 6], width: 4.4 },
  { ink: "#8c3b2a", dash: [12, 6, 0.1, 6], width: 3.4 },
  { ink: "#3b2a18", dash: [], width: 3 },
] as const;
const rideInk = (index: number, px: number) => {
  const { ink, dash, width } = RIDES[index % RIDES.length];
  return {
    stroke: ink,
    strokeWidth: width * px,
    strokeDasharray: dash.length
      ? dash.map((d) => d * px).join(" ")
      : undefined,
  };
};

/** The trip's rides on their roads; a ride whose road isn't known is left out (null). */
export const TripInk = memo(function TripInk({
  legs,
  px,
}: {
  legs: (Leg | null)[];
  px: number;
}) {
  const drawn = legs.flatMap((leg, i) =>
    leg ? [{ i, leg, d: pathOf(leg.points) }] : [],
  );
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {drawn.map(({ i, d }) => (
        <path
          data-trip-casing=""
          key={i}
          d={d}
          stroke={PAPER}
          strokeWidth={8 * px}
        />
      ))}
      {drawn.map(({ i, d }) => (
        <path key={i} data-trip-ride={i} d={d} {...rideInk(i, px)} />
      ))}
      {drawn.flatMap(({ i, leg }) =>
        [leg.stops[0], leg.stops[leg.stops.length - 1]].map((s, end) => (
          <circle
            key={`${i} ${end ? "off" : "on"}`}
            cx={s.x}
            cy={s.y}
            r={5 * px}
            fill={PAPER}
            stroke="#3b2a18"
            strokeWidth={2.2 * px}
          />
        )),
      )}
    </g>
  );
});

/** The ride's line beside its words, as on the map. */
export function RideSample({ index }: { index: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 44 12" className="pm-sample">
      <path
        d="M4 6H40"
        fill="none"
        strokeLinecap="round"
        {...rideInk(index, 1)}
      />
    </svg>
  );
}
