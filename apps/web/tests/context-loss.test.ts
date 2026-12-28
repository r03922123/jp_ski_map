import type { Map as MapLibreMap } from "maplibre-gl";
import { beforeEach, expect, it, vi } from "vitest";
import { CONTEXT_LOSS_KEY, watchContext } from "@/lib/context-loss";

const saved = () =>
  JSON.parse(localStorage.getItem(CONTEXT_LOSS_KEY) ?? "null");

function fakeMap() {
  const heard = new Map<string, () => void>();
  const gl = { gone: false, isContextLost: () => gl.gone };
  const map = {
    on: (name: string, then: () => void) => heard.set(name, then),
    off: (name: string) => heard.delete(name),
    getCanvas: () => ({ getContext: () => gl }),
  } as unknown as MapLibreMap;
  return { map, gl, fire: (name: string) => heard.get(name)?.(), heard };
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

it("counts each loss and each return, over visits", () => {
  localStorage.setItem(
    CONTEXT_LOSS_KEY,
    JSON.stringify({ lost: 2, restored: 1 }),
  );
  const { map, gl, fire, heard } = fakeMap();
  const back = vi.fn();
  const stop = watchContext(map, () => true, back);
  gl.gone = true;
  fire("webglcontextlost");
  expect(saved()).toMatchObject({ lost: 3, restored: 1, lastOnTable: true });
  expect(Date.parse(saved().lastAt)).not.toBeNaN();
  gl.gone = false;
  fire("webglcontextrestored");
  expect(saved()).toMatchObject({ lost: 3, restored: 2 });
  expect(back).toHaveBeenCalledTimes(1);
  stop();
  expect(heard.size).toBe(0);
});

it("does not count MapLibre's new workers, which need the new map as well", () => {
  const { map, fire } = fakeMap();
  const back = vi.fn();
  watchContext(map, () => true, back);
  fire("webglcontextlost");
  fire("webglcontextrestored");
  expect(saved()).toBeNull();
  expect(back).toHaveBeenCalledTimes(1);
});
