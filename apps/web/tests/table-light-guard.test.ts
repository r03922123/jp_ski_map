import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTableLight } from "@/components/map/TableLight";
import { HAKUBA } from "@/lib/block";
import { LIGHT_CHANGED, resetTableLookForTests } from "@/lib/table";
import { guardFrames } from "@/lib/use-table-stage";

const gpu = vi.hoisted(() => ({
  now: 0,
  free: 0,
  mark: 0,
  gpuMs: 8,
  hung: false,
}));

const scene = vi.hoisted(() => ({
  draw: vi.fn(() => {
    gpu.free = Math.max(gpu.free, gpu.now) + gpu.gpuMs;
  }),
  resize: vi.fn(),
  dispose: vi.fn(),
  setPlain: vi.fn(),
  setKey: vi.fn(),
  clear: vi.fn(),
  fence: {
    set() {
      gpu.mark = gpu.free;
    },
    passed: () => !gpu.hung && gpu.now >= gpu.mark,
  },
}));

vi.mock("@/lib/table-light/scene", () => ({ createScene: () => scene }));
vi.mock("@/lib/table-light/print", () => ({ drawPrint() {} }));
vi.mock("@/lib/use-map-camera", () => ({ prefersReducedMotion: () => false }));

type Listener = (e: object) => void;

function fakeMap(canvas: HTMLCanvasElement) {
  const on: Record<string, Listener[]> = {};
  return {
    moving: true,
    asked: 0,
    style: true,
    getCanvas: () => canvas,
    getContainer: () => canvas,
    getBearing: () => 0,
    getZoom: () => 12,
    getLayer: () => null,
    removeLayer() {},
    isMoving() {
      return this.moving;
    },
    triggerRepaint() {
      this.asked++;
    },
    on(type: string, fn: Listener) {
      on[type] = [...(on[type] ?? []), fn];
    },
    once(type: string, fn: Listener) {
      on[type] = [...(on[type] ?? []), fn];
    },
    off(type: string, fn: Listener) {
      on[type] = (on[type] ?? []).filter((f) => f !== fn);
    },
    fire(type: string, e: object = {}) {
      for (const fn of [...(on[type] ?? [])]) fn(e);
    },
    addLayer(layer: { render: (...args: unknown[]) => void }) {
      layer.render(null, {
        defaultProjectionData: {
          mainMatrix: new Float32Array([
            1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
          ]),
        },
      });
    },
  };
}

const verdict = () => localStorage.getItem("hakuba:table-look");

describe("TableLight pacing while waiting on a GPU fence", () => {
  let canvas: HTMLCanvasElement;
  let map: ReturnType<typeof fakeMap>;
  let stopGuard: () => void;
  let stopLight: () => void;
  let lightEvents: number[];
  let rafId: number;
  let rafs: Map<number, FrameRequestCallback>;
  let timerId: number;
  let timers: { id: number; at: number; fn: () => void }[];

  const flushTimers = () => {
    while (true) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > gpu.now) break;
      timers.shift();
      next.fn();
    }
  };

  const stepFrame = (
    ms: number,
    options: { fireRender?: boolean; renderFirst?: boolean } = {},
  ) => {
    const { fireRender = true, renderFirst = false } = options;
    gpu.now += ms;
    flushTimers();
    if (fireRender && renderFirst) map.fire("render");
    const pending = [...rafs.entries()];
    rafs.clear();
    for (const [, cb] of pending) cb(gpu.now);
    if (fireRender && !renderFirst) map.fire("render");
  };

  /** Warm past TURN_MS (600 ms) at 60 fps and verify the light actually drew. */
  const warmPastTurn = () => {
    map.moving = false;
    while (gpu.now < 1_000) stepFrame(16, { fireRender: false });
    expect(gpu.now).toBeGreaterThanOrEqual(1_000);
    expect(lightEvents).toEqual([]);
    expect(scene.draw.mock.calls.length).toBeGreaterThan(0);
    expect(canvas.dataset.level).toBeUndefined();
  };

  beforeEach(() => {
    localStorage.clear();
    resetTableLookForTests();
    gpu.now = 0;
    gpu.free = 0;
    gpu.mark = 0;
    gpu.gpuMs = 8;
    gpu.hung = false;
    scene.draw.mockClear();
    scene.resize.mockClear();
    scene.dispose.mockClear();
    scene.setPlain.mockClear();
    scene.setKey.mockClear();
    scene.clear.mockClear();

    rafId = 0;
    rafs = new Map();
    timerId = 0;
    timers = [];
    lightEvents = [];

    vi.spyOn(performance, "now").mockImplementation(() => gpu.now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = ++rafId;
      rafs.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      rafs.delete(id);
    });
    vi.spyOn(window, "setTimeout").mockImplementation(((
      fn: () => void,
      ms = 0,
    ) => {
      const id = ++timerId;
      timers.push({ id, at: gpu.now + Number(ms), fn });
      return id;
    }) as unknown as typeof window.setTimeout);
    vi.spyOn(window, "clearTimeout").mockImplementation(((id?: number) => {
      timers = timers.filter((t) => t.id !== id);
    }) as unknown as typeof window.clearTimeout);

    canvas = document.createElement("canvas");
    map = fakeMap(canvas);
    map.on(LIGHT_CHANGED, () => lightEvents.push(gpu.now));

    stopGuard = guardFrames(map as unknown as MapLibreMap);
    stopLight = runTableLight(
      map as unknown as MapLibreMap,
      canvas,
      { width: 1, height: 1, m: new Float32Array(1) },
      HAKUBA,
      "",
      { side: { current: 1 }, sky: { current: 0 }, sun: { current: null } },
      vi.fn(),
      vi.fn(),
    );
  });

  afterEach(() => {
    stopLight();
    stopGuard();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("steps down before guardFrames' 1 s verdict under slow frames and slow GPU", () => {
    warmPastTurn();
    map.moving = true;
    gpu.gpuMs = 180;
    const flightStart = gpu.now;
    map.fire("movestart");

    for (let i = 0; i < 30 && canvas.dataset.level !== "2"; i++) {
      stepFrame(70);
    }

    expect(lightEvents).toHaveLength(2);
    expect(lightEvents[0] - flightStart).toBeLessThan(1_000);
    expect(lightEvents[1] - lightEvents[0]).toBeLessThan(1_000);
    expect(canvas.dataset.level).toBe("2");
    expect(canvas.dataset.lit).toBe("off");
    expect(verdict()).toBeNull();
  });

  it("steps out quickly under multi-second GPU stalls instead of waiting on 6 fence cycles", () => {
    warmPastTurn();
    map.moving = true;
    gpu.gpuMs = 3_000;
    const flightStart = gpu.now;
    map.fire("movestart");

    for (let i = 0; i < 12 && canvas.dataset.level !== "2"; i++) {
      stepFrame(300);
    }

    expect(lightEvents).toHaveLength(2);
    expect(lightEvents[1] - flightStart).toBeLessThan(2_500);
    expect(canvas.dataset.level).toBe("2");
    expect(canvas.dataset.lit).toBe("off");
  });

  it("waits out a hung GPU fence after giveWay(2), then recovers cleanly once the fence clears", () => {
    warmPastTurn();
    map.moving = true;
    gpu.gpuMs = 180;
    map.fire("movestart");

    for (let i = 0; i < 30 && canvas.dataset.level !== "2"; i++) {
      stepFrame(70);
    }
    expect(canvas.dataset.level).toBe("2");
    expect(canvas.dataset.lit).toBe("off");
    expect(canvas.dataset.awake).toBe("false");
    // Confirm giveWay(2) stopped loop() while the GPU fence was still behind.
    expect(gpu.now).toBeLessThan(gpu.mark);

    // Attempt 1 (after 4 s): GPU is still hung, so lookAgain must refuse recovery.
    map.moving = false;
    gpu.hung = true;
    for (let i = 0; i < 300; i++) stepFrame(16, { fireRender: false });
    expect(canvas.dataset.level).toBe("2");
    expect(canvas.dataset.lit).toBe("off");

    // Attempt 2 (after another 4 s): GPU has cleared; lookAgain must poll the fence and recover.
    gpu.hung = false;
    gpu.gpuMs = 8;
    const drawsBeforeRecovery = scene.draw.mock.calls.length;
    for (let i = 0; i < 320; i++) stepFrame(16, { fireRender: false });

    expect(canvas.dataset.level).toBeUndefined();
    expect(scene.setPlain).toHaveBeenLastCalledWith(false);
    expect(scene.draw.mock.calls.length).toBeGreaterThan(drawsBeforeRecovery);
    expect(canvas.dataset.lit).not.toBe("off");

    // Post-recovery pacing sanity check: two 70 ms frames (140 < 250) must not trip level 1.
    stepFrame(70, { fireRender: false });
    stepFrame(70, { fireRender: false });
    expect(canvas.dataset.level).toBeUndefined();
  });

  it("forgives a real one-off 250 ms GPU stall at 60 fps main thread", () => {
    warmPastTurn();
    const drawsBefore = scene.draw.mock.calls.length;
    gpu.gpuMs = 250;

    // Advance at 60 fps until paint() arms a real one-off 250 ms GPU fence, then return to 8 ms GPU.
    let armedAt = -1;
    for (let i = 0; i < 10 && armedAt < 0; i++) {
      stepFrame(16, { fireRender: false });
      if (scene.draw.mock.calls.length > drawsBefore) armedAt = gpu.now;
    }
    expect(armedAt).toBeGreaterThanOrEqual(1_000);
    expect(gpu.mark - armedAt).toBeGreaterThanOrEqual(250);
    gpu.gpuMs = 8;

    // Stay at 60 fps past BEHIND_MS (100 ms) while the one-off stall is still pending.
    for (let i = 0; i < 8; i++) stepFrame(16, { fireRender: false });
    const stallMark = gpu.mark;
    expect(gpu.now - armedAt).toBeGreaterThan(100);
    expect(gpu.now).toBeLessThan(stallMark);

    // Let the one-off stall finish and fast 60 fps frames drain the single +90 ms hit.
    const drawsDuringStall = scene.draw.mock.calls.length;
    for (let i = 0; i < 40; i++) stepFrame(16, { fireRender: false });

    expect(gpu.now).toBeGreaterThanOrEqual(stallMark);
    expect(scene.draw.mock.calls.length).toBeGreaterThan(drawsDuringStall);
    expect(lightEvents).toEqual([]);
    expect(canvas.dataset.level).toBeUndefined();
  });

  it("still steps down on a sustained 200 ms GPU backlog at 60 fps main thread", () => {
    warmPastTurn();
    gpu.gpuMs = 200;
    let longestBacklog = 0;

    // At 30 fps draw cadence, each behind-cycle queues ~4 frames (~800 ms); 6 cycles take ~5 s.
    for (let i = 0; i < 400; i++) {
      stepFrame(16, { fireRender: false });
      longestBacklog = Math.max(longestBacklog, gpu.free - gpu.now);
    }

    expect(lightEvents).toHaveLength(2);
    expect(canvas.dataset.level).toBe("2");
    expect(canvas.dataset.lit).toBe("off");
    expect(longestBacklog).toBeLessThan(2_000);
  });

  it("respects the LATE_MS (42 vs 43 ms) boundary while waiting on a fence", () => {
    warmPastTurn();
    gpu.gpuMs = 500;
    const drawsBefore = scene.draw.mock.calls.length;
    for (let i = 0; i < 10 && scene.draw.mock.calls.length === drawsBefore; i++)
      stepFrame(16, { fireRender: false });
    expect(scene.draw.mock.calls.length).toBeGreaterThan(drawsBefore);
    expect(gpu.mark - gpu.now).toBeGreaterThanOrEqual(450);

    // Exactly LATE_MS (42 ms) while waiting must not accumulate late time.
    for (let i = 0; i < 10; i++) stepFrame(42, { fireRender: false });
    expect(gpu.now).toBeLessThan(gpu.mark);
    expect(lightEvents).toEqual([]);

    // One ms over LATE_MS (43 ms) accumulates and trips level 1 in 6 ticks (258 >= 250 ms).
    gpu.hung = true;
    for (let i = 0; i < 6; i++) stepFrame(43, { fireRender: false });
    expect(lightEvents).toHaveLength(1);
    expect(canvas.dataset.level).toBe("1");
  });

  it("does not double-count wall-clock time when a fence clears, yet still charges extra GPU stall", () => {
    warmPastTurn();
    gpu.gpuMs = 180;
    const drawsBefore = scene.draw.mock.calls.length;
    for (let i = 0; i < 10 && scene.draw.mock.calls.length === drawsBefore; i++)
      stepFrame(16, { fireRender: false });
    expect(scene.draw.mock.calls.length).toBeGreaterThan(drawsBefore);
    gpu.gpuMs = 8;

    // Two 85 ms ticks while waiting charge 170 ms (< 250 ms).
    stepFrame(85, { fireRender: false });
    stepFrame(85, { fireRender: false });
    expect(gpu.now).toBeLessThan(gpu.mark);
    expect(lightEvents).toEqual([]);

    // Fast 16 ms recovery ticks until the ~188 ms fence clears (extra <= BEHIND_MS):
    // must drain rather than double-counting +90 ms and tripping level 1.
    for (let i = 0; i < 4 && gpu.now < gpu.mark; i++)
      stepFrame(16, { fireRender: false });
    expect(gpu.now).toBeGreaterThanOrEqual(gpu.mark);
    expect(lightEvents).toEqual([]);
    expect(canvas.dataset.level).toBeUndefined();

    // Drain back to 0 at 60 fps, then verify extra GPU stall (> BEHIND_MS) IS charged.
    for (let i = 0; i < 20; i++) stepFrame(16, { fireRender: false });
    gpu.gpuMs = 280;
    const drawsSecond = scene.draw.mock.calls.length;
    for (let i = 0; i < 10 && scene.draw.mock.calls.length === drawsSecond; i++)
      stepFrame(16, { fireRender: false });
    expect(scene.draw.mock.calls.length).toBeGreaterThan(drawsSecond);
    gpu.gpuMs = 8;

    // Two 85 ms ticks charge 170 ms; then 60 fps while GPU stalls another >100 ms.
    stepFrame(85, { fireRender: false });
    stepFrame(85, { fireRender: false });
    expect(lightEvents).toEqual([]);
    for (let i = 0; i < 12 && lightEvents.length === 0; i++)
      stepFrame(16, { fireRender: false });
    expect(lightEvents).toHaveLength(1);
    expect(canvas.dataset.level).toBe("1");
  });

  it("beats guardFrames at 51 ms/frame with 500 ms GPU even when render fires before loop", () => {
    warmPastTurn();
    map.moving = true;
    gpu.gpuMs = 500;
    const flightStart = gpu.now;
    map.fire("movestart");

    for (let i = 0; i < 30 && canvas.dataset.level !== "2"; i++) {
      stepFrame(51, { fireRender: true, renderFirst: true });
    }

    expect(lightEvents).toHaveLength(2);
    expect(lightEvents[0] - flightStart).toBeLessThan(1_000);
    expect(lightEvents[1] - lightEvents[0]).toBeLessThan(1_000);
    expect(canvas.dataset.level).toBe("2");
    expect(verdict()).toBeNull();
  });
});
