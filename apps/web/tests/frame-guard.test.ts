import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTableLookForTests } from "@/lib/table";
import { guardFrames } from "@/lib/use-table-stage";

/** Just the events the guard hears, on a clock the test moves. */
function fakeMap() {
  const on: Record<string, ((e: object) => void)[]> = {};
  return {
    isMoving: () => true,
    on: (type: string, f: (e: object) => void) => {
      on[type] = [...(on[type] ?? []), f];
    },
    off: () => {},
    fire: (type: string, e: object = {}) => {
      for (const f of on[type] ?? []) f(e);
    },
  };
}

/** The guard's verdict, kept with its date; none is null. */
const verdict = () => localStorage.getItem("hakuba:table-look");

describe("guardFrames", () => {
  let now = 0;
  let map: ReturnType<typeof fakeMap>;
  let stop: () => void;
  const frames = (count: number, ms: number) => {
    for (let i = 0; i < count; i++) {
      now += ms;
      map.fire("render");
    }
  };
  beforeEach(() => {
    localStorage.clear();
    resetTableLookForTests();
    now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    map = fakeMap();
    stop = guardFrames(map as never);
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it("flattens the table when a flight is slow", () => {
    map.fire("movestart");
    frames(12, 180);
    map.fire("moveend");
    expect(verdict()).toContain("slow");
  });

  it("judges a move that was under way before it listened", () => {
    frames(12, 180);
    map.fire("moveend");
    expect(verdict()).toContain("slow");
  });

  it("does not judge a flight the user left for another app", () => {
    map.fire("movestart");
    frames(20, 16);
    document.dispatchEvent(new Event("visibilitychange"));
    now += 60_000;
    frames(1, 16);
    map.fire("moveend");
    expect(verdict()).toBeNull();
  });

  it("does not judge a drag, which draws only when the hand moves", () => {
    map.fire("movestart", { originalEvent: {} });
    frames(30, 200);
    map.fire("moveend", { originalEvent: {} });
    expect(verdict()).toBeNull();
  });
});
