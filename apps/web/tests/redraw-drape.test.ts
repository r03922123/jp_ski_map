import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { redrawDrape } from "@/components/map/ProjectionLayers";

/** A map that draws when told to, on graphics that finish when told to. */
function fakeMap(visibility = "none") {
  const rendered = new Set<() => void>();
  const gl = {
    SIGNALED: 1,
    fences: 0,
    done: true,
    fenceSync: () => ({ n: ++gl.fences }),
    deleteSync() {},
    flush() {},
    isContextLost: () => false,
    getSyncParameter: () => (gl.done ? 1 : 0),
  };
  const flips: string[] = [];
  const map = {
    style: {},
    getCanvas: () => ({ getContext: () => gl }),
    getLayer: () => ({}),
    getLayoutProperty: () => visibility,
    setLayoutProperty(_: string, __: string, value: string) {
      // as MapLibre: nothing is drawn for a value that is there already
      if (value !== visibility) flips.push(value);
      visibility = value;
    },
    on: (_: string, f: () => void) => rendered.add(f),
    off: (_: string, f: () => void) => rendered.delete(f),
  } as unknown as MapLibreMap;
  return { map, gl, flips, render: () => rendered.forEach((f) => void f()) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("draws the ground once more after a fade that began late", () => {
  const { map, flips, render } = fakeMap();
  redrawDrape(map);
  vi.advanceTimersByTime(600); // the page was held up: no frame, so no fade yet
  render();
  vi.advanceTimersByTime(300); // the fade is over now
  const during = flips.length;
  vi.advanceTimersByTime(200);
  expect(flips.length).toBeGreaterThan(during);
  const after = flips.length;
  vi.advanceTimersByTime(5_000);
  expect(flips.length).toBe(after); // and then rests
});

it("redraws from the first step, whatever the last fade left", () => {
  const { map, flips } = fakeMap("visible");
  redrawDrape(map);
  vi.advanceTimersByTime(50);
  expect(flips).toEqual(["none"]);
});

it("remembers from one change to the next that the graphics are behind", () => {
  const { map, gl, flips, render } = fakeMap();
  let stop = redrawDrape(map);
  vi.advanceTimersByTime(50);
  gl.done = false;
  render();
  vi.advanceTimersByTime(150);
  const before = flips.length;
  for (let i = 0; i < 10; i++) {
    stop();
    stop = redrawDrape(map);
    vi.advanceTimersByTime(120);
    render();
  }
  expect(flips.length).toBe(before);
  gl.done = true;
  vi.advanceTimersByTime(100);
  expect(flips.length).toBeGreaterThan(before);
});
