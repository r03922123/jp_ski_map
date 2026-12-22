import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIGHT_CHANGED, resetTableLookForTests } from "@/lib/table";
import { guardFrames } from "@/lib/use-table-stage";

/** Just the events the guard hears, on a clock the test moves. */
function fakeMap() {
  const on: Record<string, ((e: object) => void)[]> = {};
  return {
    moving: true,
    asked: 0,
    triggerRepaint() {
      this.asked++;
    },
    isMoving() {
      return this.moving;
    },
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

  /** The map lands; from here it draws only the frames somebody asks for. */
  const land = () => {
    map.fire("moveend");
    map.moving = false;
  };
  const askedFrames = (ms: number) => {
    let count = 0;
    while (map.asked && count < 200) {
      map.asked = 0;
      frames(1, ms);
      count++;
    }
    return count;
  };

  it("still flattens a slow table when the light gave way late in the flight", () => {
    map.fire("movestart");
    frames(5, 180);
    map.fire(LIGHT_CHANGED);
    frames(2, 180);
    land();
    expect(verdict()).toBeNull();
    askedFrames(180);
    expect(verdict()).toContain("slow");
  });

  it("keeps a table that is fast without the light, and then lets the map rest", () => {
    map.fire("movestart");
    frames(5, 180);
    map.fire(LIGHT_CHANGED);
    land();
    const count = askedFrames(16);
    expect(verdict()).toBeNull();
    expect(count).toBeGreaterThan(3);
    expect(count).toBeLessThan(100);
  });
});
