import { memo } from "react";
import type { LineLights } from "@/lib/lift-lines";
import {
  type InkLine,
  type InkLines,
  type Place,
  pointsOf,
  type Strokes,
} from "./ink-data";
import type { Land } from "./land";
import type { Point } from "./project";
import { GHOST_OPACITY, NO_INK, type SnowInk } from "./snow-ink";
import type { Level } from "./view";

const INK = "#3b2a18";
const PAPER = "#f2e3c0";
const WATER = "#54686a";
const RUST = "#8c3b2a";

/**
 * The slopes in strokes: straight down the fall line, close and heavy where it is steep (made
 * from the terrain's heights, pipeline/src/hakuba_pipeline/parchment.py). `px` is one pixel.
 */
export const InkGround = memo(function InkGround({
  away,
  near,
  level,
  px,
}: {
  away: Strokes;
  near: Strokes;
  level: Level;
  px: number;
}) {
  const heavier = { valley: 1, area: 1.35, resort: 1.7 }[level];
  return (
    <g data-ink-ground="" stroke="#4a3421" fill="none" strokeLinecap="round">
      {[0, 1, 2].map((w) => (
        <g
          key={w}
          strokeWidth={[0.45, 0.6, 0.8][w] * heavier * px}
          opacity={[0.38, 0.48, 0.58][w]}
        >
          {[...away, ...near].map((s, i) =>
            s.w === w ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
              <path key={i} d={`M0 0${s.d}`} />
            ) : null,
          )}
        </g>
      ))}
    </g>
  );
});

function WaterPattern({ px }: { px: number }) {
  return (
    <pattern
      id="parchment-water"
      width={40 * px}
      height={3.2 * px}
      patternUnits="userSpaceOnUse"
    >
      <rect width="100%" height="100%" fill="#d8cfae" />
      <path
        d={`M0 ${1.6 * px}h${40 * px}`}
        stroke={WATER}
        strokeWidth={0.6 * px}
        opacity={0.55}
      />
    </pattern>
  );
}

function InkRail({ d, px }: { d: string; px: number }) {
  return (
    <>
      <path d={d} stroke={INK} strokeWidth={0.9 * px} opacity={0.7} />
      <path
        d={d}
        stroke={INK}
        strokeWidth={3.6 * px}
        strokeDasharray={`${0.9 * px} ${6 * px}`}
        strokeLinecap="butt"
        opacity={0.7}
      />
    </>
  );
}

/** Water, railway and paths round a resort outside the valley (land.ts). */
export const InkLand = memo(function InkLand({
  land,
  close,
  px,
}: {
  land: Land;
  /** streams and paths would be a tangle from further off */
  close: boolean;
  px: number;
}) {
  return (
    <g
      data-ink-land=""
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <WaterPattern px={px} />
      <g stroke={WATER}>
        {close && (
          <path d={land.stream} strokeWidth={0.8 * px} opacity={0.55} />
        )}
        <path
          d={land.river}
          stroke={PAPER}
          strokeWidth={5 * px}
          opacity={0.8}
        />
        <path d={land.river} strokeWidth={2 * px} opacity={0.9} />
        <path d={land.water} fill="url(#parchment-water)" stroke="none" />
        <path d={land.shore} strokeWidth={1.3 * px} />
      </g>
      <InkRail d={land.rail} px={px} />
      {close && (
        <path
          data-way="path"
          d={land.paths}
          stroke="#5f4527"
          strokeWidth={1.2 * px}
          strokeDasharray={`${3.5 * px} ${3.5 * px}`}
          opacity={0.8}
        />
      )}
    </g>
  );
});

export const InkWater = memo(function InkWater({
  lines,
  level,
  px,
}: {
  lines: InkLines;
  level: Level;
  px: number;
}) {
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <WaterPattern px={px} />
      <g stroke={WATER}>
        {lines.rivers.map((r) => {
          const main = r.long > 2000;
          if (level === "valley" && r.long < 450) return null;
          return (
            <g key={r.ja} data-river={r.ja}>
              {main && (
                <path
                  d={r.d}
                  stroke={PAPER}
                  strokeWidth={5 * px}
                  opacity={0.8}
                />
              )}
              <path
                d={r.d}
                strokeWidth={(main ? 2 : 0.9) * px}
                opacity={main ? 0.9 : 0.6}
              />
            </g>
          );
        })}
      </g>
      {lines.lakes.map((k) => (
        <path
          key={k.ja}
          data-lake={k.ja}
          d={k.d}
          fill="url(#parchment-water)"
          stroke={WATER}
          strokeWidth={1.3 * px}
        />
      ))}
      <InkRail d={lines.rail} px={px} />
    </g>
  );
});

const CABINS = new Set(["gondola", "cable_car"]);

/** One resort's runs, lifts and lift stations, as dark as its report of new snow. */
const InkResort = memo(function InkResort({
  id,
  lines,
  ink,
  lights,
  level,
  px,
  unitM,
}: {
  id: string;
  lines: InkLine[];
  ink: SnowInk;
  lights?: LineLights;
  level: Level;
  px: number;
  unitM: number;
}) {
  const runs = lines
    .filter((s) => s.kind === "run")
    .map((s) => s.d)
    .join("");
  const lifts = lines.filter((s) => s.kind === "lift");
  const ghost = !ink.reported;
  const far = level === "valley";
  const dash = ghost ? `${3 * px} ${2.6 * px}` : undefined;
  // a run is some 30 m wide: that, or as wide as it takes to see it
  const wide = far ? 0 : Math.max(2 * px, 24 / unitM);
  return (
    <g
      data-ink-resort={id}
      data-snow-ink={ghost ? "none" : ink.tone.toFixed(2)}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {!ghost && ink.tone > 0 && (
        // a wash that fades out to its edge
        <g stroke="#24170b" opacity={0.12 + 0.88 * ink.tone}>
          {[48, 42, 36, 30, 24, 18, 12, 6].map((w) => (
            <path
              key={w}
              d={runs}
              strokeWidth={(w * 10) / unitM}
              opacity={0.1}
            />
          ))}
        </g>
      )}
      <g opacity={ghost ? GHOST_OPACITY : 0.75 + 0.25 * ink.tone}>
        <path
          d={runs}
          stroke={INK}
          strokeWidth={far ? 1.1 * px : wide + 1.5 * px}
          strokeDasharray={dash}
        />
        {!far && <path d={runs} stroke={PAPER} strokeWidth={wide} />}
        {lifts.map((s) => {
          const state = lights?.get(id + ":" + s.id);
          const cabin = CABINS.has(s.type ?? "");
          return (
            <g
              key={s.id}
              data-ink-lift={s.id}
              data-lift-state={state ?? "unknown"}
              stroke={
                state === "all" ? "#006341" : state === "none" ? "#766b60" : INK
              }
            >
              {state === "all" && (
                <path
                  d={s.d}
                  stroke="#35d07f"
                  strokeWidth={6 * px}
                  opacity={0.65}
                />
              )}
              <path
                d={s.d}
                strokeWidth={(cabin ? 2 : 1.3) * px}
                strokeDasharray={
                  state === "none" ? 2 * px : state ? undefined : dash
                }
              />
              {!far && (
                // the pylons
                <path
                  d={s.d}
                  strokeWidth={(cabin ? 7 : 5) * px}
                  strokeDasharray={`${1.1 * px} ${9 * px}`}
                  strokeLinecap="butt"
                />
              )}
              <Stations d={s.d} cabin={cabin} far={far} px={px} />
            </g>
          );
        })}
      </g>
    </g>
  );
});

function Stations({
  d,
  cabin,
  far,
  px,
}: {
  d: string;
  cabin: boolean;
  far: boolean;
  px: number;
}) {
  if (far && !cabin) return null;
  const points = pointsOf(d);
  return [points[0], points.at(-1)].map(
    (p, i) =>
      p && (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: the lower one, then the upper one
          key={i}
          data-ink-station=""
          transform={`translate(${p.x} ${p.y}) scale(${px * (cabin ? 1.35 : 1) * (far ? 0.6 : 1)})`}
          d={
            cabin
              ? "M-4.5 4.5V-1.5L0 -6L4.5 -1.5V4.5ZM-1.4 4.5V1h2.8v3.5"
              : "M-3 3V-3H3V3Z"
          }
          fill={PAPER}
          strokeWidth={1.3}
        />
      ),
  );
}

export const InkSki = memo(function InkSki({
  ski,
  inkByResort,
  lights,
  level,
  px,
  unitM = 10,
}: {
  ski: Map<string, InkLine[]>;
  inkByResort: Map<string, SnowInk>;
  lights?: LineLights;
  level: Level;
  px: number;
  /** the ground under one unit of the sheet, m */
  unitM?: number;
}) {
  return [...ski].map(([id, lines]) => (
    <InkResort
      lights={lights}
      key={id}
      id={id}
      lines={lines}
      ink={inkByResort.get(id) ?? NO_INK}
      level={level}
      px={px}
      unitM={unitM}
    />
  ));
});

/** The ways the locals know: where two resorts' runs meet, summer trails, walks between bases. */
export const InkWays = memo(function InkWays({
  lines,
  level,
  px,
}: {
  lines: InkLines;
  level: Level;
  px: number;
}) {
  const dashed = (d: string, width: number, dash: number[], colour: string) => (
    <>
      <path
        d={d}
        stroke={PAPER}
        strokeWidth={(width + 2.4) * px}
        opacity={0.75}
      />
      <path
        d={d}
        stroke={colour}
        strokeWidth={width * px}
        strokeDasharray={dash.map((v) => v * px).join(" ")}
      />
    </>
  );
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {lines.trails.map((t) => (
        <g key={t.d} data-way="trail">
          {dashed(t.d, level === "valley" ? 1 : 1.5, [3.5, 3.5], "#5f4527")}
        </g>
      ))}
      {level !== "valley" &&
        lines.walks.map((w) => (
          <g key={w.d} data-way="walk">
            {dashed(w.d, 2.2, [0.1, 4.6], INK)}
          </g>
        ))}
      {level !== "valley" &&
        lines.links.map((k) => (
          <g key={k.d} data-way="link">
            {dashed(k.d, 2.4, [6, 5], RUST)}
          </g>
        ))}
    </g>
  );
});

const SYMBOLS: Record<Place["kind"], string> = {
  peak: "M-5 4L0 -5L5 4ZM0 -5L1.5 4",
  hut: "M-4 4V-1L0 -4.5L4 -1V4Z",
  trailhead: "M0 5V-5H5L7 -3L5 -1H0",
  station: "M-3 3V-3H3V3Z",
  rail: "M-5 -2.5H5V2.5H-5Z",
  end: "M0 0",
};

export const InkSymbols = memo(function InkSymbols({
  places,
  stops,
  level,
  px,
}: {
  places: Place[];
  stops: { id: string; at: Point }[];
  level: Level;
  px: number;
}) {
  const size = px * { valley: 0.85, area: 1, resort: 1.25 }[level];
  return (
    <g stroke={INK} strokeLinejoin="round" strokeWidth={1.3}>
      {stops.map(({ id, at }) =>
        level === "valley" ? (
          <circle
            key={id}
            data-ink-stop={id}
            cx={at.x}
            cy={at.y}
            r={1.4 * px}
            fill={RUST}
            stroke="none"
          />
        ) : (
          <g
            key={id}
            data-ink-stop={id}
            transform={`translate(${at.x} ${at.y}) scale(${size})`}
            stroke={RUST}
          >
            <path d="M0 0V-6" />
            <circle cy={-8} r={3} fill={PAPER} />
          </g>
        ),
      )}
      {places.map((p) => (
        <path
          key={p.id}
          data-ink-place={p.kind}
          transform={`translate(${p.x} ${p.y}) scale(${size})`}
          d={SYMBOLS[p.kind]}
          fill={p.kind === "rail" ? INK : PAPER}
        />
      ))}
    </g>
  );
});
