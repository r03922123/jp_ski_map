"use client";

import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { Resort } from "@/lib/api";
import type { Projection } from "@/lib/projection";
import type { ResortSnow } from "@/lib/snow-contract";
import { LIGHT_CHANGED, TABLE_EXAGGERATION } from "@/lib/table";
import {
  BLOCK_ORIGIN,
  BLOCK_SPAN,
  castShadows,
  type Heights,
  heightAt,
  inBlock,
  invert,
  loadHeights,
  multiply,
  pick,
} from "@/lib/table-light/heights";
import { pacer } from "@/lib/table-light/pace";
import {
  createScene,
  KEY_ON_GROUND,
  type TableScene,
  type Wave,
} from "@/lib/table-light/scene";
import { prefersReducedMotion } from "@/lib/use-map-camera";

const PROBE = "table-light-probe";
const FRAME_MS = 33;
const REVEAL_MS = 2_000;
const REST_WAIT_MS = 5_000;
const ALL_BUILT_M = 4_000;
/** Left alone this long, the light comes to rest, so a map lying on a table costs nothing. */
const REST_AFTER_MS = 30_000;
const EARTH_M = 40_075_016.686;
const LATITUDE_COS = Math.cos((36.695 * Math.PI) / 180);
/** Snow that fills the air over a resort, cm in 24 h. */
const HEAVY_SNOW_CM = 30;

/**
 * Light, haze and dust over the table (SPEC-hakuba-table T6), on a canvas of its own: the
 * terrain under it is not drawn again for them. It knows the mountains' shape, so they hide
 * what is behind them. Decoration only: what it shows of a number comes from the contract.
 */
export function TableLight({
  mapRef,
  resorts,
  snowByResort,
  projection,
  selectedId,
}: {
  mapRef: RefObject<MapRef | null>;
  resorts: Resort[];
  snowByResort?: Map<string, ResortSnow>;
  projection: Projection | null;
  selectedId: string | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<{
    scene: TableScene;
    heights: Heights;
    wake(): void;
    /** a ring of light over the ground, from a place in the block */
    ring(u: number, v: number): void;
  }>(null);
  const acted = useRef(false);
  useEffect(() => {
    const act = () => {
      acted.current = true;
    };
    const once = { once: true, capture: true };
    window.addEventListener("pointerdown", act, once);
    window.addEventListener("keydown", act, once);
    return () => {
      window.removeEventListener("pointerdown", act, once);
      window.removeEventListener("keydown", act, once);
    };
  }, []);
  const picked = resorts.find((r) => r.id === selectedId)?.accessPoints[0]
    .coord;
  useEffect(() => {
    // a resort the link brought was not touched by anyone
    if (picked && acted.current)
      live.current?.ring(...inBlock(picked.lng, picked.lat));
  }, [picked]);
  const [near, setNear] = useState<string | null>(null);
  // counts the canvases: a new one after the system took the last one's graphics away
  const [life, setLife] = useState(0);
  const side = useRef(1);
  side.current = projection === "sun" ? 0 : projection ? 0.5 : 1;
  const beacons = useRef<() => void>(() => {});
  beacons.current = () => {
    if (!live.current) return;
    const { scene, heights, wake } = live.current;
    scene.setBeacons(
      resorts.map((r) => {
        const { lng, lat } = r.accessPoints[0].coord; // where its label stands
        const [u, v] = inBlock(lng, lat);
        const cm = snowByResort?.get(r.id)?.newSnowCm;
        return {
          u,
          v,
          elevationM: heightAt(heights, u, v),
          power:
            r.id === selectedId || r.id === near ? 1 : selectedId ? 0.22 : 0.55,
          snow:
            projection === "snow" && cm ? Math.min(1, cm / HEAVY_SNOW_CM) : 0,
        };
      }),
    );
    wake();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the beacons are made of
  useEffect(
    () => beacons.current(),
    [resorts, snowByResort, projection, selectedId, near],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: life: a new canvas starts anew
  useEffect(() => {
    const map = mapRef.current?.getMap();
    const canvas = canvasRef.current;
    if (!map || !canvas) return;
    const stop = new AbortController();
    let undo = () => {};
    // after the first tiles and the entry flight: their late frames are not the light's
    Promise.all([loadHeights(stop.signal), atRest(map, stop.signal)])
      .then(([heights]) => {
        if (stop.signal.aborted) return;
        undo = run(map, canvas, heights, side, setNear, (scene, wake, ring) => {
          live.current = { scene, heights, wake, ring };
          beacons.current();
        });
      })
      // no file or no WebGL2: the table stands without it
      .catch((error) => {
        if (!stop.signal.aborted) console.warn(error);
      });
    const again = () => setLife((n) => n + 1);
    canvas.addEventListener("webglcontextrestored", again);
    return () => {
      canvas.removeEventListener("webglcontextrestored", again);
      stop.abort();
      live.current = null;
      undo();
    };
  }, [mapRef, life]);
  return (
    <canvas
      key={life}
      ref={canvasRef}
      aria-hidden
      data-table-light
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}

/** When the map has come to rest, or after a while on a slow line. */
const atRest = (map: MapLibreMap, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const over = () => {
      clearTimeout(late);
      map.off("idle", over);
      done();
    };
    const late = setTimeout(over, REST_WAIT_MS);
    signal.addEventListener("abort", over, { once: true });
    map.on("idle", over);
    map.triggerRepaint();
  });

function run(
  map: MapLibreMap,
  canvas: HTMLCanvasElement,
  heights: Heights,
  side: RefObject<number>,
  onNear: (resortId: string | null) => void,
  ready: (
    scene: TableScene,
    wake: () => void,
    ring: (u: number, v: number) => void,
  ) => void,
): () => void {
  const phone = map.getCanvas().clientWidth < 768;
  const still = prefersReducedMotion();
  const spanM = [BLOCK_SPAN[0] * EARTH_M * LATITUDE_COS, 0] as const;
  const scene = createScene(
    canvas,
    heights,
    castShadows(heights, KEY_ON_GROUND, spanM),
    phone,
  );
  if (!scene) return () => {};
  const off = new AbortController();
  const { signal } = off;

  // the block's units (metres up) to the map's: 0 to 1 across the world
  const up = TABLE_EXAGGERATION / (EARTH_M * LATITUDE_COS);
  const block = [
    ...[BLOCK_SPAN[0], 0, 0, 0],
    ...[0, BLOCK_SPAN[1], 0, 0],
    ...[0, 0, up, 0],
    ...[BLOCK_ORIGIN[0], BLOCK_ORIGIN[1], 0, 1],
  ];
  let matrix: number[] | null = null;
  // draws nothing: MapLibre hands its camera only to a layer
  const probe: CustomLayerInterface = {
    id: PROBE,
    type: "custom",
    renderingMode: "3d",
    render: (_, { defaultProjectionData }) => {
      matrix = multiply(defaultProjectionData.mainMatrix, block);
    },
  };
  const attach = () => {
    if (signal.aborted || (map.style && map.getLayer(PROBE))) return;
    try {
      map.addLayer(probe);
    } catch {
      map.once("style.load", attach); // it is being built, or built again
    }
  };
  attach();

  const born = performance.now();
  let clock = still ? 40 : 0; // seconds of the light's own time, which slows to a rest
  let last = born;
  let touched = born;
  let raf = 0;
  let waves: Wave[] = [];
  const lamp = { u: 0.5, v: 0.5, power: 0 };
  let aim: { u: number; v: number; power: number } = { ...lamp };
  let pointer: { x: number; y: number } | null = null;
  let size = "";
  let ratio = Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 1.75);
  let out = false;
  const pace = pacer((level) => {
    canvas.dataset.level = String(level);
    if (level === 1) {
      ratio = Math.min(ratio, 0.75);
      scene.setPlain(true);
    } else {
      out = true;
      scene.clear();
      canvas.dataset.lit = "off";
    }
    // the frame guard judges the table as it is from here
    map.fire(LIGHT_CHANGED as "move");
  });

  const fit = () => {
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    if (size === `${w}/${h}/${ratio}`) return;
    size = `${w}/${h}/${ratio}`;
    scene.resize(w, h, ratio);
  };
  /** The model's place under a point of the map. */
  const under = (at: { x: number; y: number }) => {
    const inverse = matrix && invert(matrix);
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    return (
      inverse && pick(inverse, heights, (at.x / w) * 2 - 1, 1 - (at.y / h) * 2)
    );
  };
  const paint = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (out) return;
    if (!still) {
      const rest = Math.max(0, (now - touched - REST_AFTER_MS) / 2_000);
      clock += dt * Math.max(0, 1 - rest);
      if (pointer) {
        const at = under(pointer);
        aim = at ? { u: at[0], v: at[1], power: 1 } : { ...aim, power: 0 };
      }
      if (lamp.power < 0.02) Object.assign(lamp, { u: aim.u, v: aim.v });
      // the light follows the finger a little late, as a heavy lamp does
      const [k, dim] = [1 - Math.exp(-dt * 11), 1 - Math.exp(-dt * 5)];
      lamp.u += (aim.u - lamp.u) * k;
      lamp.v += (aim.v - lamp.v) * k;
      lamp.power += (aim.power - lamp.power) * dim;
      waves = waves.filter((w) => clock - w.bornS < 4.5);
    }
    if (!matrix) return;
    fit();
    const t = Math.min(1, (now - born) / REVEAL_MS);
    scene.draw({
      matrix,
      timeS: clock,
      revealM: still || t === 1 ? ALL_BUILT_M : 3_300 * (t * t * (3 - 2 * t)),
      bearingDeg: map.getBearing(),
      close: Math.min(1, Math.max(0, (map.getZoom() - 11.2) / 1.6)),
      side: side.current,
      lamp,
      waves,
    });
    canvas.dataset.lit = t === 1 || still ? "all" : "building";
  };
  let tick = 0;
  let drawn = false; // by the map, since the last tick
  const loop = (now: number) => {
    if (tick) pace(now - tick);
    tick = now;
    // a moving map paints it itself, but not under a finger that rests
    if (now - last >= FRAME_MS - 4 && !drawn && (!still || map.isMoving()))
      paint(now);
    drawn = false;
    const on = still ? map.isMoving() : now - touched < REST_AFTER_MS + 2_500;
    raf = on && !out ? requestAnimationFrame(loop) : 0;
  };
  const wake = () => {
    touched = performance.now();
    if (still) paint(touched);
    if (raf || out) return;
    if (!still) last = touched;
    tick = 0; // the rest before it was no frame
    raf = requestAnimationFrame(loop);
  };
  // a moving map is drawn with it, in the same frame, so that the light stays on the ground
  const moved = () => {
    if (!still && !map.isMoving()) return;
    paint(performance.now());
    drawn = true;
  };
  // MapLibre rebuilds its style after losing its graphics or its workers, without custom layers
  const lost = () => {
    matrix = null;
    scene.clear();
  };
  const restored = () => {
    attach();
    map.triggerRepaint();
    wake();
  };
  map.on("webglcontextlost", lost);
  map.on("webglcontextrestored", restored);
  map.on("render", moved);
  map.on("move", wake);
  map.on("resize", wake);

  const box = map.getContainer();
  const at = (e: PointerEvent) => {
    const { left, top } = box.getBoundingClientRect();
    return { x: e.clientX - left, y: e.clientY - top };
  };
  const onControl = (e: Event) =>
    (e.target as Element).closest?.(".maplibregl-control-container") != null;
  const dark = () => {
    pointer = null;
    aim = { ...aim, power: 0 };
  };
  if (!still) {
    let near: string | null = null;
    /** The resort whose label is under the pointer: its beam answers. */
    const label = (e: PointerEvent) => {
      const id =
        (e.target as Element)
          .closest?.("[data-resort-marker]")
          ?.getAttribute("data-resort-marker") ?? null;
      if (id !== near) onNear(id);
      near = id;
    };
    box.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType === "mouse") label(e);
        // a finger lights where it presses; a mouse wherever it is
        pointer = e.pointerType === "mouse" || e.buttons ? at(e) : null;
        wake();
      },
      { signal, passive: true },
    );
    box.addEventListener(
      "pointerdown",
      (e) => {
        if (onControl(e)) return;
        pointer = at(e);
        wake();
      },
      { signal, passive: true },
    );
    for (const end of ["pointerup", "pointercancel", "pointerleave"] as const)
      box.addEventListener(
        end,
        (e) => {
          if (end === "pointerleave" || e.pointerType !== "mouse") dark();
          if (end === "pointerleave") {
            onNear(null);
            near = null;
          }
        },
        { signal, passive: true },
      );
    // a click is a tap that did not drag
    box.addEventListener(
      "click",
      (e) => {
        // a button on the map, or a key pressed on one, is no tap on the ground
        if (e.detail === 0 || onControl(e)) return;
        const spot = under(at(e as PointerEvent));
        if (spot && !out) waves.push({ u: spot[0], v: spot[1], bornS: clock });
        wake();
      },
      { signal, passive: true },
    );
  }
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault(), {
    signal,
  });
  onNear(null); // a canvas that replaces a lost one starts with no label under the pointer
  ready(scene, wake, (u, v) => {
    if (still || out) return;
    waves.push({ u, v, bornS: clock });
    wake();
  });
  map.triggerRepaint();
  wake();
  return () => {
    off.abort();
    cancelAnimationFrame(raf);
    map.off("render", moved);
    map.off("webglcontextlost", lost);
    map.off("webglcontextrestored", restored);
    map.off("move", wake);
    map.off("resize", wake);
    if (map.style && map.getLayer(PROBE)) map.removeLayer(PROBE);
    scene.dispose();
  };
}
