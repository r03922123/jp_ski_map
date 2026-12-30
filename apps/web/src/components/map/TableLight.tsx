"use client";

import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { Resort, ResortWeather } from "@/lib/api";
import {
  type Block,
  cosLat,
  EARTH_M,
  type Ground,
  HAKUBA,
  inBlock,
  realHeight,
} from "@/lib/block";
import type { Projection } from "@/lib/projection";
import { MD_BREAKPOINT_PX, SHORT_SCREEN_PX } from "@/lib/route-geo";
import type { ResortSnow } from "@/lib/snow-contract";
import { isStale } from "@/lib/snow-source";
import { LIGHT_CHANGED, TABLE_EXAGGERATION } from "@/lib/table";
import {
  type Heights,
  heightAt,
  invert,
  loadHeights,
  multiply,
  pick,
} from "@/lib/table-light/heights";
import {
  airOver,
  cloudShare,
  keyLight,
  type Sun,
  sunTowards,
  windKnown,
} from "@/lib/table-light/now";
import {
  BEHIND_MS,
  backlog,
  LATE_MS,
  pacer,
  recoveryBudget,
} from "@/lib/table-light/pace";
import { drawPrint } from "@/lib/table-light/print";
import {
  createScene,
  seeded,
  type TableScene,
  type Wave,
} from "@/lib/table-light/scene";
import { streamlines, windField } from "@/lib/table-light/wind";
import { prefersReducedMotion } from "@/lib/use-map-camera";
import { useNow } from "@/lib/use-now";

const PROBE = "table-light-probe";
const FRAME_MS = 33;
const REVEAL_MS = 2_000;
const REST_WAIT_MS = 5_000;
const TURN_MS = 600;
/** After giving way, the light looks this often, this many times, whether frames are on time again. */
const LOOK_AGAIN_MS = 4_000;
const LOOK_FRAMES = 40;
const ALL_BUILT_M = 4_000;
/** Left alone this long, the light comes to rest, so a map lying on a table costs nothing. */
const REST_AFTER_MS = 30_000;
/** Snow that fills the air over a resort, cm in 24 h. */
const HEAVY_SNOW_CM = 30;
/** How full it is when it snows this hour: the API says that it does, not how much. */
const FALLING_NOW = 0.6;
/** The sun is put this far on before the shadows are drawn again: half a minute of it. */
const SUN_STEP_DEG = 0.12;
/** Where the light comes up when the model has been built, on its way to the sun. */
const EAST: Sun = { azimuthDeg: 105, altitudeDeg: 0 };

/** What the light needs of a resort: its place. */
export type LitResort = {
  id: string;
  accessPoints: { coord: Resort["accessPoints"][number]["coord"] }[];
};

/**
 * Light, haze and dust over the table (SPEC-hakuba-table T6), on a canvas of its own: the
 * terrain under it is not drawn again for them. It knows the mountains' shape, so they hide
 * what is behind them. The sun, the weather and the open resorts in it are this hour's, from
 * the API (T7); the rest is decoration.
 */
export function TableLight({
  mapRef,
  ground = null,
  name = "HAKUBA VALLEY",
  resorts,
  snowByResort,
  sun,
  sunHours,
  weather,
  projection,
  selectedId,
}: {
  mapRef: RefObject<MapRef | null>;
  /** another resort's block, instead of the valley's; a new one needs a new light (its key) */
  ground?: Ground | null;
  /** what is printed on the table's edge */
  name?: string;
  resorts: LitResort[];
  snowByResort?: Map<
    string,
    Pick<ResortSnow, "asOf" | "newSnowCm" | "reportedDepthCm">
  >;
  /** where the sun is; null if the data doesn't say */
  sun: Sun | null;
  /** the sun hour by hour, for its way over the table */
  sunHours: Sun[];
  /** this hour's, none if it is old */
  weather: ResortWeather[];
  projection: Projection | null;
  selectedId: string | null;
}) {
  const block = ground?.block ?? HAKUBA;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<{
    scene: TableScene;
    heights: Heights;
    wake(): void;
    projectionChanged(): void;
    /** the sun has moved: only as long as the light takes to get there */
    follow(): void;
    phone: boolean;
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
      live.current?.ring(...inBlock(block, [picked.lng, picked.lat]));
  }, [picked, block]);
  const [near, setNear] = useState<string | null>(null);
  // counts the canvases: a new one after the system took the last one's graphics away
  const [life, setLife] = useState(0);
  const side = useRef(1);
  // the projection of the weather is what the table shows anyway
  const now = !projection || projection === "air";
  side.current = now || projection === "sun" ? 1 : 0.5;
  const sky = useRef(0);
  sky.current = now ? cloudShare(weather) : 0;
  const goal = useRef(sun);
  goal.current = sun;
  // it moves every minute, which is no hand on the table: the rest after one goes on
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new place of the sun
  useEffect(() => live.current?.follow(), [sun?.azimuthDeg, sun?.altitudeDeg]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new projection changes the rendering budget
  useEffect(() => live.current?.projectionChanged(), [projection]);
  const blow = useRef<() => void>(() => {});
  blow.current = () => {
    if (!live.current) return;
    const { scene, heights, wake, phone } = live.current;
    const field = windField(
      now
        ? resorts
            .map((r) => {
              const { lng, lat } = r.accessPoints[0].coord;
              const [u, v] = inBlock(block, [lng, lat]);
              const here = weather.find((w) => w.resortId === r.id);
              return { u, v, here };
            })
            // no report is not a calm
            .filter(({ here }) => windKnown(here))
            .map(({ u, v, here }) => ({ u, v, wind: airOver(here).wind }))
        : [],
      heights,
    );
    scene.setWind(
      streamlines(field, phone ? 130 : 280, phone ? 20 : 26, seeded(5)),
    );
    wake();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the wind is made of
  useEffect(() => blow.current(), [resorts, weather, now]);
  const circle = useRef<() => void>(() => {});
  circle.current = () => {
    live.current?.scene.setOrbit(sunHours);
    live.current?.wake();
  };
  const hoursKey = sunHours.map((h) => h.azimuthDeg).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the hours by what they say
  useEffect(() => circle.current(), [hoursKey]);
  // a report grows old while nobody touches the page, and its column with it
  const minute = useNow(60_000);
  const old = resorts
    .filter((r) => isStale(snowByResort?.get(r.id)?.asOf, minute))
    .map((r) => r.id)
    .join();
  const beacons = useRef<() => void>(() => {});
  beacons.current = () => {
    if (!live.current) return;
    const { scene, heights, wake } = live.current;
    scene.setBeacons(
      resorts.map((r) => {
        const { lng, lat } = r.accessPoints[0].coord; // where its label stands
        const [u, v] = inBlock(block, [lng, lat]);
        const cm = snowByResort?.get(r.id)?.newSnowCm;
        const here = weather.find((w) => w.resortId === r.id);
        const { wind, falls } = airOver(now ? here : undefined);
        return {
          u,
          v,
          elevationM: heightAt(heights, u, v),
          power:
            r.id === selectedId || r.id === near
              ? 1
              : here?.isOpen === false
                ? 0
                : selectedId
                  ? 0.22
                  : 0.55,
          falling:
            projection === "snow" && cm
              ? Math.min(1, cm / HEAVY_SNOW_CM)
              : falls
                ? FALLING_NOW
                : 0,
          rain: falls === "rain",
          // the number on its label, when that is the depth
          depthCm: projection ? null : snowByResort?.get(r.id)?.reportedDepthCm,
          old: isStale(snowByResort?.get(r.id)?.asOf, minute),
          wind,
        };
      }),
    );
    wake();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the beacons are made of
  useEffect(
    () => beacons.current(),
    [resorts, snowByResort, weather, projection, selectedId, near, old],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: life: a new canvas starts anew
  useEffect(() => {
    const map = mapRef.current?.getMap();
    const canvas = canvasRef.current;
    if (!map || !canvas) return;
    const stop = new AbortController();
    let undo = () => {};
    // after the first tiles and the entry flight: their late frames are not the light's
    Promise.all([
      ground ? drawnLarge(ground) : loadHeights(stop.signal),
      atRest(map, stop.signal),
    ])
      .then(([heights]) => {
        if (stop.signal.aborted) return;
        undo = runTableLight(
          map,
          canvas,
          heights,
          block,
          name,
          { side, sky, sun: goal },
          setNear,
          (on) => {
            live.current = { heights, ...on };
            beacons.current();
            blow.current();
            circle.current();
          },
        );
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

/**
 * A resort's own block is a small copy of the valley's to the light: its heights and lengths as
 * large as if the block were Hakuba's.
 */
const drawnLarge = ({ block, heights }: Ground): Heights => ({
  ...heights,
  m: heights.m.map((v) => v / block.scale),
});

/** 0 with the whole model in view, 1 close up; one resort's model is never only a hologram. */
const closeness = (zoom: number, one: boolean) =>
  Math.min(1, Math.max(one ? 0.35 : 0, (zoom - 11.2) / 1.6));

/** The survey runs over the valley when the model has been built, and again every so often. */
const SURVEY_EVERY_S = 26;
const SURVEY_FROM_S = 3.2;
const SURVEY_LONG_S = 11;
const NO_SURVEY = [0, 0] as const; // a projection's own colours are on the ground
const STILL_SURVEY = [0.55, 1] as const;
const surveyAt = (
  clock: number,
): readonly [front: number, strength: number] => {
  const at = (clock - SURVEY_FROM_S) % SURVEY_EVERY_S;
  return at < 0 || at > SURVEY_LONG_S
    ? NO_SURVEY
    : [(at / SURVEY_LONG_S) * 1.65, 1];
};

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

export function runTableLight(
  map: MapLibreMap,
  canvas: HTMLCanvasElement,
  heights: Heights,
  place: Block,
  name: string,
  {
    side,
    sky,
    sun,
  }: {
    side: RefObject<number>;
    sky: RefObject<number>;
    sun: RefObject<Sun | null>;
  },
  onNear: (resortId: string | null) => void,
  ready: (live: {
    scene: TableScene;
    wake(): void;
    projectionChanged(): void;
    follow(): void;
    phone: boolean;
    ring(u: number, v: number): void;
  }) => void,
): () => void {
  const { clientWidth, clientHeight } = map.getCanvas();
  const phone =
    clientWidth < MD_BREAKPOINT_PX || clientHeight < SHORT_SCREEN_PX;
  const still = prefersReducedMotion();
  const scene = createScene(
    canvas,
    heights,
    keyLight(sun.current),
    phone,
    drawPrint(name, (m) => realHeight(place, m * place.scale)),
  );
  if (!scene) return () => {};
  const off = new AbortController();
  const { signal } = off;

  // the block's units (metres up) to the map's: 0 to 1 across the world
  const up = (TABLE_EXAGGERATION * place.scale) / (EARTH_M * cosLat(place));
  const block = [
    ...[place.width, 0, 0, 0],
    ...[0, place.height, 0, 0],
    ...[0, 0, up, 0],
    ...[place.x, place.y, 0, 1],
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
  let turned = 0; // when the window last changed its shape
  const sharp = Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 1.75);
  let ratio = sharp;
  let out = false;
  const budget = recoveryBudget();
  let generation = 0;
  let look = 0;
  const scheduleCheck = () => {
    const current = ++generation;
    window.clearTimeout(look);
    look = window.setTimeout(() => {
      if (budget.take()) lookAgain(current);
    }, LOOK_AGAIN_MS);
  };
  const giveWay = (level: 1 | 2) => {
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
    scheduleCheck();
  };
  let pace = pacer(giveWay);
  const queue = backlog(scene.fence);
  let behind = false;
  let owed = false; // a frame not drawn because of that
  let fenceAt = 0; // when the watched fence was armed
  let charged = 0; // late wall-clock ms already fed to pace while waiting on this fence
  /** A page still loading made it late, not the device: back once, and for good if that holds. */
  const lookAgain = (current: number) => {
    let [n, late, was] = [0, 0, 0];
    const watch = (now: number) => {
      if (signal.aborted || generation !== current) return;
      if (!raf) {
        const gpu = queue.look(now);
        behind = gpu.behind;
        if (!gpu.waiting) charged = 0;
      }
      if (behind || (was && now - was > LATE_MS)) late++;
      was = now;
      if (++n < LOOK_FRAMES) {
        requestAnimationFrame(watch);
        return;
      }
      if (late > 1) {
        scheduleCheck();
        return;
      }
      budget.recovered();
      ratio = sharp;
      out = false;
      scene.setPlain(false);
      pace = pacer(giveWay);
      delete canvas.dataset.level;
      map.triggerRepaint();
      wake();
    };
    requestAnimationFrame(watch);
  };

  const fit = () => {
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    if (size === `${w}/${h}/${ratio}`) return;
    if (size && !size.startsWith(`${w}/${h}/`)) turned = performance.now();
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
  let shown: Sun | null = null;
  let cast: Sun | null = null; // the one the shadows were drawn for
  /** Moves the light on towards the sun; an hour picked by hand sweeps over the valley. */
  const shine = (dt: number, built: boolean) => {
    const goal = sun.current;
    if (!goal) {
      if (cast) scene.setKey(keyLight(null));
      shown = cast = null;
      return;
    }
    shown ??= still || goal.altitudeDeg <= 0 ? goal : EAST;
    if (still) shown = goal;
    else if (built) shown = sunTowards(shown, goal, 1 - Math.exp(-dt * 1.5));
    const off = (a: Sun, b: Sun) =>
      Math.max(
        Math.abs(a.azimuthDeg - b.azimuthDeg),
        Math.abs(a.altitudeDeg - b.altitudeDeg),
      );
    if (off(shown, goal) < SUN_STEP_DEG) shown = goal;
    if (cast && (cast === shown || off(cast, shown) < SUN_STEP_DEG)) return;
    cast = shown;
    scene.setKey(keyLight(shown));
  };
  const paint = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (out) return;
    owed = behind;
    if (behind) return;
    shine(dt, now - born > REVEAL_MS * 0.7);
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
      close: closeness(
        map.getZoom() + Math.log2(place.scale),
        place.id !== null,
      ),
      side: side.current,
      sky: sky.current,
      still,
      survey:
        side.current < 1 ? NO_SURVEY : still ? STILL_SURVEY : surveyAt(clock),
      sun: shown && shown.altitudeDeg > 0 ? shown : null,
      lamp,
      waves,
    });
    if (!queue.pending) fenceAt = now;
    queue.drawn(now);
    canvas.dataset.lit = t === 1 || still ? "all" : "building";
  };
  let tick = 0;
  let drawn = false; // by the map, since the last tick
  const loop = (now: number) => {
    // a phone that is being turned drops frames, however fast it is
    const gpu = queue.look(now);
    behind = gpu.behind;
    const frameMs = now - tick;
    if (!gpu.waiting) {
      // Wall-clock time already charged while waiting on this fence does not count again
      // when the fence clears.
      const extra = gpu.ms - charged;
      charged = 0;
      if (tick && now - turned > TURN_MS)
        pace(Math.max(frameMs, extra > BEHIND_MS ? extra : 0));
    } else if (tick && now - turned > TURN_MS && frameMs > LATE_MS) {
      // Fast rAF ticks while a fence is pending must not drain `late`, but late ticks still count
      // so the light gives way before the frame guard's 1 s verdict.
      pace(frameMs);
      charged += Math.min(frameMs, Math.max(0, now - fenceAt));
    }
    tick = now;
    // a moving map paints it itself, but not under a finger that rests
    if (
      now - last >= FRAME_MS - 4 &&
      !drawn &&
      (!still || owed || map.isMoving())
    )
      paint(now);
    drawn = false;
    const on = still
      ? queue.pending || owed || map.isMoving()
      : owed || now - touched < REST_AFTER_MS + 2_500 || shown !== sun.current;
    raf = on && !out ? requestAnimationFrame(loop) : 0;
    canvas.dataset.awake = String(raf !== 0);
  };
  const start = (now: number) => {
    if (raf || out) return;
    if (!still) last = now;
    tick = 0; // the rest before it was no frame
    raf = requestAnimationFrame(loop);
    canvas.dataset.awake = "true";
  };
  const follow = () => {
    const now = performance.now();
    if (still) paint(now);
    start(now);
  };
  const wake = () => {
    touched = performance.now();
    follow();
  };
  // a moving map is drawn with it, in the same frame, so that the light stays on the ground
  const moved = () => {
    if (!still && !map.isMoving()) return;
    const now = performance.now();
    paint(now);
    drawn = true;
    // A stationary fade can render after the light has gone to sleep.
    if (still && (queue.pending || owed)) start(now);
  };
  // until MapView has made a new map, and with it a new light
  const lost = () => {
    matrix = null;
    scene.clear();
  };
  map.on("webglcontextlost", lost);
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
  ready({
    scene,
    wake,
    follow,
    projectionChanged() {
      budget.projectionChanged();
      if (canvas.dataset.level) scheduleCheck();
    },
    phone,
    ring(u, v) {
      if (still || out) return;
      waves.push({ u, v, bornS: clock });
      wake();
    },
  });
  map.triggerRepaint();
  wake();
  return () => {
    off.abort();
    cancelAnimationFrame(raf);
    window.clearTimeout(look);
    map.off("render", moved);
    map.off("webglcontextlost", lost);
    map.off("move", wake);
    map.off("resize", wake);
    if (map.style && map.getLayer(PROBE)) map.removeLayer(PROBE);
    scene.dispose();
  };
}
