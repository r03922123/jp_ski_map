"use client";

import { useQuery } from "@tanstack/react-query";
import type { ExpressionSpecification, Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Layer, type MapRef, Source } from "react-map-gl/maplibre";
import { LODGING_LAYER } from "@/components/map/LodgingLayer";
import { busMapQuery, type HourForecast, type Resort } from "@/lib/api";
import {
  LIFT_LIGHTS,
  liftLight,
  type Projection,
  snowColor,
} from "@/lib/projection";
import type { ResortSnow } from "@/lib/snow-contract";
import { BLOCK } from "@/lib/table";
import { prefersReducedMotion } from "@/lib/use-map-camera";

const FADE = { duration: 300, delay: 0 };

/** Resort id → a colour, over the ski lines' own `resortId`. */
function byResort(
  resorts: Resort[],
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
  hour,
}: {
  mapRef: RefObject<MapRef | null>;
  shown: Projection | null;
  resorts: Resort[];
  snowByResort?: Map<string, ResortSnow>;
  /** the hour whose sun lights the table */
  hour: HourForecast | null;
}) {
  // each is mounted from its first showing on, so that it can fade out as well
  const [wanted, setWanted] = useState<Projection[]>([]);
  if (shown && !wanted.includes(shown)) setWanted([...wanted, shown]);
  const used = wanted.length > 0;
  useEffect(() => {
    const map = used ? mapRef.current?.getMap() : null;
    // whichever changed, the drape shows it
    if (map?.getTerrain() && (shown || hour || snowByResort))
      return redrawDrape(map);
  }, [mapRef, used, shown, hour, snowByResort]);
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
          id="sun-dem"
          type="raster-dem"
          tiles={["pmtiles:///map/hakuba-dem-v1.pmtiles/{z}/{x}/{y}"]}
          encoding="terrarium"
          tileSize={256}
          minzoom={8}
          maxzoom={12}
          bounds={[137.7027, 36.545, 137.9882, 36.8444]}
        >
          <Layer
            id="projection-sun"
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
        <Source id="projection-ski" type="geojson" data="/api/ski-lines">
          <Layer
            id="projection-snow"
            type="line"
            beforeId="table-top"
            filter={isKind("run")}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": byResort(
                resorts,
                (id) => snowColor(snowByResort?.get(id)?.newSnowCm),
                snowColor(null),
              ),
              "line-width": ground(1500),
              "line-blur": ground(1100),
              "line-opacity": on("snow", 0.8),
              "line-opacity-transition": FADE,
            }}
          />
          <Layer
            id="projection-lifts-glow"
            type="line"
            beforeId={LODGING_LAYER}
            filter={isKind("lift")}
            layout={{ "line-cap": "round" }}
            paint={{
              "line-color": byResort(
                resorts,
                (id) => {
                  // only a running resort's lamps shine
                  const light = liftLight(snowByResort?.get(id));
                  return light === "all" || light === "some"
                    ? LIFT_LIGHTS[light]
                    : "rgba(0,0,0,0)";
                },
                "rgba(0,0,0,0)",
              ),
              "line-width": 14,
              "line-blur": 11,
              "line-opacity": on("lifts", 0.7),
              "line-opacity-transition": FADE,
            }}
          />
          <Layer
            id="projection-lifts"
            type="line"
            beforeId={LODGING_LAYER}
            filter={isKind("lift")}
            layout={{ "line-cap": "round" }}
            paint={{
              "line-color": byResort(
                resorts,
                (id) => LIFT_LIGHTS[liftLight(snowByResort?.get(id))],
                LIFT_LIGHTS.unknown,
              ),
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

/** Draws the terrain's cached drape again until a fade is over: see table-redraw in the style. */
function redrawDrape(map: MapLibreMap): () => void {
  let on = false;
  const flip = () => {
    if (!map.style || !map.getLayer("table-redraw")) return;
    on = !on;
    map.setLayoutProperty(
      "table-redraw",
      "visibility",
      on ? "visible" : "none",
    );
  };
  const ticking = setInterval(flip, REDRAW_MS);
  const done = setTimeout(
    () => clearInterval(ticking),
    FADE.duration + 3 * REDRAW_MS,
  );
  return () => {
    clearInterval(ticking);
    clearTimeout(done);
  };
}

const PULSE_SPACING_PX = 90;
const PULSE_PX_PER_S = 26;
const TAIL_PX = 28;
const FRAME_MS = 33; // 30 a second is plenty for lights this slow

type Path = { color: string; xy: number[]; at: number[]; length: number };

/**
 * Lights running along the shuttle roads: which way the lines go, not where a bus is (the
 * operators publish no positions). On a canvas over the map, so that the terrain under it
 * is not drawn again for each frame.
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
    const still = prefersReducedMotion();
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
    const draw = (now: number) => {
      if (stale) measure();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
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
    const moved = () => {
      stale = true;
      if (still) requestAnimationFrame(draw);
    };
    map.on("move", moved);
    map.on("idle", moved);
    map.on("resize", moved);
    raf = requestAnimationFrame(still ? draw : frame);
    return () => {
      cancelAnimationFrame(raf);
      map.off("move", moved);
      map.off("idle", moved);
      map.off("resize", moved);
    };
  }, [mapRef, on, data]);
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

/** The lines run on beyond the table's edge; the lights stop at it. */
const onBlock = ([lng, lat]: number[]) =>
  lng > BLOCK.west &&
  lng < BLOCK.east &&
  lat > BLOCK.south &&
  lat < BLOCK.north;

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
