"use client";

import { useQuery } from "@tanstack/react-query";
import type { ExpressionSpecification, Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Layer, type MapRef, Source } from "react-map-gl/maplibre";
import { LODGING_LAYER } from "@/components/map/LodgingLayer";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { busMapQuery, busRunsQuery, type HourForecast } from "@/lib/api";
import {
  BLOCK_ZOOM,
  type Block,
  boundsOf,
  cosLat,
  groundTiles,
  HAKUBA,
} from "@/lib/block";
import { busesOnTable, hakubaClock, onBlock, roadsOf } from "@/lib/bus-runs";
import { lineLights, useLiftClock } from "@/lib/lift-lines";
import {
  LIFT_LIGHTS,
  type LiftLight,
  type Projection,
  snowColor,
} from "@/lib/projection";
import { middleOf, type SnowAhead } from "@/lib/snow-ahead";
import type { ResortSnow } from "@/lib/snow-contract";
import { backlog, fenceOf } from "@/lib/table-light/pace";
import { prefersReducedMotion } from "@/lib/use-map-camera";
import { useNow } from "@/lib/use-now";

const HAKUBA_COS = cosLat(HAKUBA);
const FADE = { duration: 300, delay: 0 };

/** Resort id → a colour, over the ski lines' own `resortId`. */
function byResort(
  resorts: { id: string }[],
  color: (id: string) => string,
  other: string,
): ExpressionSpecification | string {
  if (resorts.length === 0) return other;
  return [
    "match",
    ["get", "resortId"],
    ...resorts.flatMap((r) => [r.id, color(r.id)]),
    other,
  ] as unknown as ExpressionSpecification; // spread pairs: TS can't see them
}

/** A width on the ground, m at 36.7° N: doubles with each zoom. */
const ground = (m: number): ExpressionSpecification => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  9,
  m / 122.6,
  16,
  (m / 122.6) * 128,
];

/**
 * The table's projections (SPEC-hakuba-table T3), at most one at a time, each fading in and
 * out over 0.3 s. They draw what the API says; its numbers stand in the labels and the
 * legend card, never on the ground.
 */
export function ProjectionLayers({
  mapRef,
  shown,
  resorts,
  snowByResort,
  snowAhead = null,
  hour,
  elsewhere = null,
}: {
  mapRef: RefObject<MapRef | null>;
  shown: Projection | null;
  resorts: { id: string }[];
  snowByResort?: Map<string, ResortSnow>;
  /** a ski day to come, instead of the past 24 hours */
  snowAhead?: SnowAhead | null;
  /** the hour whose sun lights the table */
  hour: HourForecast | null;
  /** another resort's block, instead of the valley's; each needs its own layers (their key) */
  elsewhere?: {
    block: Block;
    lines: SkiLineFeature[];
    /** how much of each resort is open: nobody counts the lifts there */
    lights: Map<string, LiftLight>;
  } | null;
}) {
  const block = elsewhere?.block;
  // the same looks on a smaller model, and at its own latitude
  const small = block ? (block.scale * HAKUBA_COS) / cosLat(block) : 1;
  const lines = useMemo(
    () =>
      elsewhere
        ? { type: "FeatureCollection" as const, features: elsewhere.lines }
        : "/api/ski-lines",
    [elsewhere],
  );
  // react-map-gl makes a source before it takes the last one away: two tables can't share a name
  const own = (id: string) => (block ? `${id}-${block.id}` : id);
  const clock = useLiftClock(snowByResort?.values());
  const lights = useMemo(
    () => lineLights(snowByResort?.values() ?? [], clock),
    [snowByResort, clock],
  );
  function liftPaint(glow: boolean): ExpressionSpecification | string {
    const color = (state: LiftLight) =>
      glow && state !== "all" && state !== "some"
        ? "rgba(0,0,0,0)"
        : LIFT_LIGHTS[state];
    if (elsewhere)
      return byResort(
        resorts,
        (id) => color(elsewhere.lights.get(id) ?? "unknown"),
        color("unknown"),
      );
    if (!lights.size) return color("unknown");
    return [
      "match",
      ["concat", ["get", "resortId"], ":", ["slice", ["get", "id"], 0, 7]],
      ...[...lights].flatMap(([id, state]) => [id, color(state)]),
      color("unknown"),
    ] as unknown as ExpressionSpecification;
  }
  // each is mounted from its first showing on, so that it can fade out as well
  const [wanted, setWanted] = useState<Projection[]>([]);
  if (shown && !wanted.includes(shown)) setWanted([...wanted, shown]);
  const used = wanted.length > 0;
  useEffect(() => {
    const map = used ? mapRef.current?.getMap() : null;
    // whichever changed, the drape shows it
    if (
      map?.getTerrain() &&
      (shown || hour || snowByResort || snowAhead || lights.size)
    )
      return redrawDrape(map);
  }, [mapRef, used, shown, hour, snowByResort, snowAhead, lights]);
  const on = (p: Projection, value: number) => (shown === p ? value : 0);
  const sun = hour?.sun;
  const up = sun != null && sun.altitudeDeg > 0;
  const isKind = (kind: "run" | "lift"): ExpressionSpecification => [
    "==",
    ["get", "kind"],
    kind,
  ];
  return (
    <>
      {wanted.includes("sun") && (
        // its own source: MapLibre keeps the terrain's tiles for the terrain
        <Source
          id={own("sun-dem")}
          type="raster-dem"
          tiles={[
            block?.id
              ? groundTiles(block.id)
              : "pmtiles:///map/hakuba-dem-v1.pmtiles/{z}/{x}/{y}",
          ]}
          encoding="terrarium"
          tileSize={256}
          minzoom={8}
          maxzoom={block ? BLOCK_ZOOM : 12}
          bounds={
            block ? boundsOf(block) : [137.7027, 36.545, 137.9882, 36.8444]
          }
        >
          <Layer
            id={own("projection-sun")}
            type="hillshade"
            beforeId="table-top"
            paint={{
              "hillshade-method": "standard",
              "hillshade-illumination-anchor": "map",
              "hillshade-illumination-direction": sun?.azimuthDeg ?? 180,
              "hillshade-illumination-altitude": Math.max(
                1,
                sun?.altitudeDeg ?? 45,
              ),
              "hillshade-exaggeration": on("sun", up ? 0.6 : 0),
              "hillshade-exaggeration-transition": FADE,
              "hillshade-shadow-color": "#1b2547",
              "hillshade-highlight-color": "#fff0cf",
              "hillshade-accent-color": "#5d6488",
            }}
          />
        </Source>
      )}
      {(wanted.includes("snow") || wanted.includes("lifts")) && (
        <Source id={own("projection-ski")} type="geojson" data={lines}>
          <Layer
            id={own("projection-snow")}
            type="line"
            beforeId="table-top"
            filter={isKind("run")}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": byResort(
                resorts,
                (id) =>
                  snowColor(
                    snowAhead
                      ? middleOf(snowAhead.byResort.get(id))
                      : snowByResort?.get(id)?.newSnowCm,
                  ),
                snowColor(null),
              ),
              "line-width": ground(1500 * small),
              "line-blur": ground(1100 * small),
              "line-opacity": on("snow", 0.8),
              "line-opacity-transition": FADE,
            }}
          />
          <Layer
            id={own("projection-lifts-glow")}
            type="line"
            beforeId={LODGING_LAYER}
            filter={isKind("lift")}
            layout={{ "line-cap": "round" }}
            paint={{
              "line-color": liftPaint(true),
              "line-width": 14,
              "line-blur": 11,
              "line-opacity": on("lifts", 0.7),
              "line-opacity-transition": FADE,
            }}
          />
          <Layer
            id={own("projection-lifts")}
            type="line"
            beforeId={LODGING_LAYER}
            filter={isKind("lift")}
            layout={{ "line-cap": "round" }}
            paint={{
              "line-color": liftPaint(false),
              "line-width": 3,
              "line-opacity": on("lifts", 1),
              "line-opacity-transition": FADE,
            }}
          />
        </Source>
      )}
      {wanted.includes("buses") && (
        <BusPulses mapRef={mapRef} on={shown === "buses"} />
      )}
    </>
  );
}

/** A line's own colour as light: the darkest would be lost on the dark table. */
const lit = (color = "#ffffff") => `color-mix(in oklab, ${color}, white 45%)`;

const REDRAW_MS = 50;

/** One for each map: a change that follows another has to know that the graphics are still behind. */
const queues = new WeakMap<MapLibreMap, ReturnType<typeof backlog>>();
function queueOf(map: MapLibreMap) {
  const gl = map.getCanvas().getContext("webgl2"); // the map's own
  const queue = queues.get(map) ?? (gl ? backlog(fenceOf(gl)) : undefined);
  if (queue) queues.set(map, queue);
  return queue;
}

/** Draws the terrain's cached drape again until a fade is over: see table-redraw in the style. */
export function redrawDrape(map: MapLibreMap): () => void {
  const queue = queueOf(map);
  let until = Number.POSITIVE_INFINITY;
  const rendered = () => {
    const now = performance.now();
    // the fade begins with the map's next frame, which a busy page draws late
    until = Math.min(until, now + FADE.duration + 2 * REDRAW_MS);
    queue?.drawn(now);
  };
  const flip = () => {
    const now = performance.now();
    // each one is the whole ground: a slow device gets fewer, and always one after the fade
    if (queue?.look(now).behind) return;
    if (now > until) clearInterval(ticking);
    if (!map.style || !map.getLayer("table-redraw")) return;
    const on = map.getLayoutProperty("table-redraw", "visibility") !== "none";
    map.setLayoutProperty(
      "table-redraw",
      "visibility",
      on ? "none" : "visible",
    );
  };
  map.on("render", rendered);
  const ticking = setInterval(flip, REDRAW_MS);
  return () => {
    clearInterval(ticking);
    map.off("render", rendered);
  };
}

const PULSE_SPACING_PX = 90;
const PULSE_PX_PER_S = 26;
const TAIL_PX = 28;
const FRAME_MS = 33; // 30 a second is plenty for lights this slow
const PLATE_PX = { w: 40, h: 18 }; // room for a line's name beside its bus
const BUS_STEP_MS = 500; // a bus crosses about a pixel of the table in this time

type Path = { color: string; xy: number[]; at: number[]; length: number };

/**
 * The shuttle roads, and on them each bus where the timetable puts it now, with its line's
 * name: the operators publish no positions, and the legend says so. While the day's runs are
 * not known, lights run along the roads instead and only say which way the lines go. On a
 * canvas over the map, so that the terrain under it is not drawn again for each frame.
 */
function BusPulses({
  mapRef,
  on,
}: {
  mapRef: RefObject<MapRef | null>;
  on: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data } = useQuery(busMapQuery);
  const { day } = hakubaClock(useNow(60_000).getTime());
  const { data: timetable } = useQuery({
    ...busRunsQuery(day),
    enabled: on && day > "1970-01-02", // the clock is read after mount
  });
  useEffect(() => {
    const map = mapRef.current?.getMap();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!on || !map || !canvas || !ctx || !data) return;
    const lines = new Map<string, { color: string; coords: number[][] }>();
    for (const { geometry, properties } of data.features) {
      if (geometry.type !== "LineString" || !geometry.coordinates) continue;
      // the same road, there and back or for two services, is drawn once
      const coords = (geometry.coordinates as number[][]).filter(onBlock);
      if (coords.length < 2) continue;
      const ends = [coords[0], coords[coords.length - 1]].map(String).sort();
      const key = `${properties.color}/${ends}`;
      if ((lines.get(key)?.coords.length ?? 0) < coords.length)
        lines.set(key, { color: lit(properties.color), coords });
    }
    const roads = roadsOf(data);
    const drawBuses = () => {
      if (!timetable) return;
      const { s } = hakubaClock(Date.now());
      const named: { x: number; y: number }[] = [];
      for (const bus of busesOnTable(timetable.runs, roads, s)) {
        const { x, y } = map.project(bus.place as [number, number]);
        // every bus has its light; a name only where it covers no other one
        const free = named.every(
          (n) =>
            Math.abs(n.x - x) > PLATE_PX.w || Math.abs(n.y - y) > PLATE_PX.h,
        );
        if (free) named.push({ x, y });
        drawBus(ctx, x, y, free ? bus.line : null, lit(bus.color));
      }
    };
    const still = prefersReducedMotion() || timetable !== undefined;
    let paths: Path[] = [];
    let stale = true;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = map.getCanvas();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paths = [...lines.values()].map(({ color, coords }) => {
        const xy: number[] = [];
        const at: number[] = [];
        let length = 0;
        // every road point costs a look-up in the terrain: a hundred a line are enough
        const step = Math.max(1, Math.floor(coords.length / 100));
        for (let i = 0; i < coords.length; i += step) {
          const { x, y } = map.project(coords[i] as [number, number]);
          const n = xy.length;
          if (n > 0) length += Math.hypot(x - xy[n - 2], y - xy[n - 1]);
          xy.push(x, y);
          at.push(length);
        }
        return { color, xy, at, length };
      });
      stale = false;
    };
    // Measuring anew for each frame of a flight made an iPhone too slow for the table, which
    // then went flat: the roads and buses are off while the map moves itself, and back on
    // arrival. Under a hand they stay.
    let flying = map.isMoving();
    const draw = (now: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (flying) return;
      if (stale) measure();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const path of paths) {
        ctx.strokeStyle = path.color;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 1.5;
        trace(ctx, path, 0, path.length);
        if (still) continue;
        const first = ((now / 1000) * PULSE_PX_PER_S) % PULSE_SPACING_PX;
        for (let d = first; d < path.length + TAIL_PX; d += PULSE_SPACING_PX) {
          ctx.strokeStyle = path.color;
          ctx.globalAlpha = 0.9;
          ctx.lineWidth = 5;
          trace(ctx, path, d - TAIL_PX, d);
          ctx.strokeStyle = "#fff6df";
          ctx.globalAlpha = 1;
          ctx.lineWidth = 3;
          trace(ctx, path, d - 4, d);
        }
      }
      ctx.globalAlpha = 1;
      drawBuses();
    };
    let raf = 0;
    let last = 0;
    const frame = (now: number) => {
      if (now - last >= FRAME_MS) {
        last = now;
        draw(now);
      }
      raf = requestAnimationFrame(frame);
    };
    // one frame at a time, however many moves ask for it. The first keeps its place: put off
    // by each move, it would never come while the map moves
    let asked = false;
    const redraw = () => {
      if (asked) return;
      asked = true;
      raf = requestAnimationFrame((now) => {
        asked = false;
        draw(now);
      });
    };
    const moved = () => {
      stale = true;
      if (still) redraw();
    };
    const left = (e: { originalEvent?: unknown }) => {
      flying = !e.originalEvent;
    };
    const arrived = () => {
      flying = false;
      moved();
    };
    map.on("movestart", left);
    map.on("move", moved);
    map.on("moveend", arrived);
    map.on("idle", moved);
    map.on("resize", moved);
    if (still) redraw();
    else raf = requestAnimationFrame(frame);
    const steps = timetable ? setInterval(redraw, BUS_STEP_MS) : undefined;
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(steps);
      map.off("movestart", left);
      map.off("move", moved);
      map.off("moveend", arrived);
      map.off("idle", moved);
      map.off("resize", moved);
    };
  }, [mapRef, on, data, timetable]);
  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-bus-pulses={on || undefined}
      className="pointer-events-none absolute inset-0 size-full transition-opacity duration-300"
      style={{ opacity: on ? 1 : 0 }}
    />
  );
}

/** A bus: a light on the road, and its line's name on a dark plate beside it. */
function drawBus(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  name: string | null,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, 2 * Math.PI);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff6df";
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, 2 * Math.PI);
  ctx.fill();
  if (!name) return;
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(name).width + 8;
  ctx.fillStyle = "rgba(8, 14, 24, 0.85)";
  ctx.beginPath();
  ctx.roundRect(x + 8, y - 8, w, 16, 4);
  ctx.fill();
  ctx.fillStyle = "#fff6df";
  ctx.fillText(name, x + 12, y + 0.5);
}

/** Strokes a path between two distances along it. */
function trace(
  ctx: CanvasRenderingContext2D,
  { xy, at, length }: Path,
  from: number,
  to: number,
) {
  const [a, b] = [Math.max(0, from), Math.min(length, to)];
  if (b <= a) return;
  ctx.beginPath();
  let started = false;
  for (let i = 1; i < at.length; i++) {
    if (at[i] < a) continue;
    const [start, end] = [at[i - 1], at[i]];
    const span = end - start || 1;
    const point = (d: number) => {
      const f = Math.min(1, Math.max(0, (d - start) / span));
      return [
        xy[2 * i - 2] + (xy[2 * i] - xy[2 * i - 2]) * f,
        xy[2 * i - 1] + (xy[2 * i + 1] - xy[2 * i - 1]) * f,
      ] as const;
    };
    if (!started) ctx.moveTo(...point(a));
    started = true;
    ctx.lineTo(...point(b));
    if (end >= b) break;
  }
  ctx.stroke();
}
