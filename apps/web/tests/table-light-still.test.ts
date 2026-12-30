import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, expect, it, vi } from "vitest";
import { runTableLight } from "@/components/map/TableLight";
import { HAKUBA } from "@/lib/block";

const scene = vi.hoisted(() => ({
  draw: vi.fn(),
  resize() {},
  dispose() {},
  fence: { set() {}, passed: vi.fn(() => false) },
}));
vi.mock("@/lib/table-light/scene", () => ({ createScene: () => scene }));
vi.mock("@/lib/table-light/print", () => ({ drawPrint() {} }));
vi.mock("@/lib/use-map-camera", () => ({ prefersReducedMotion: () => true }));

afterEach(() => void vi.useRealTimers());

it("catches up after a slow stationary map redraw with reduced motion, then sleeps", () => {
  vi.useFakeTimers();
  const canvas = document.createElement("canvas");
  const events = new Map<string, () => void>();
  const map = {
    getCanvas: () => canvas,
    getContainer: () => canvas,
    getBearing: () => 0,
    getZoom: () => 10,
    isMoving: () => false,
    on: (name: string, fn: () => void) => events.set(name, fn),
    off() {},
    triggerRepaint() {},
    addLayer(layer: { render: (...args: unknown[]) => void }) {
      layer.render(null, {
        defaultProjectionData: { mainMatrix: new Float32Array(16) },
      });
    },
  } as unknown as MapLibreMap;
  const stop = runTableLight(
    map,
    canvas,
    { width: 1, height: 1, m: new Float32Array(1) },
    HAKUBA,
    "",
    { side: { current: 1 }, sky: { current: 0 }, sun: { current: null } },
    vi.fn(),
    vi.fn(),
  );
  try {
    vi.advanceTimersByTime(150);
    events.get("render")?.();
    expect(scene.draw).toHaveBeenCalledTimes(1);
    scene.fence.passed.mockReturnValue(true);
    vi.advanceTimersByTime(100);
    expect(scene.draw).toHaveBeenCalledTimes(2);
    expect(canvas.dataset.awake).toBe("false");
    scene.fence.passed.mockReturnValue(false);
    events.get("render")?.();
    vi.advanceTimersByTime(150);
    events.get("render")?.();
    expect(scene.draw).toHaveBeenCalledTimes(3);
    scene.fence.passed.mockReturnValue(true);
    vi.advanceTimersByTime(100);
    expect(scene.draw).toHaveBeenCalledTimes(4);
    expect(canvas.dataset.awake).toBe("false");
  } finally {
    stop();
  }
});
