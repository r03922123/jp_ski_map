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
    frames(20, 180);
    map.fire("moveend");
    expect(verdict()).toContain("slow");
  });

  // measured on an iPhone 12: landing on a resort loads it, and the phone stalls for a second
  it("keeps the table through one slow second between fast ones", () => {
    for (let flight = 0; flight < 6; flight++) {
      map.fire("movestart");
      frames(60, 17);
      frames(18, 70);
      map.fire("moveend");
      map.fire("movestart");
      frames(80, 17);
      map.fire("moveend");
    }
    expect(verdict()).toBeNull();
  });

  it("does not call a flight slow for its pauses when its typical frame was fast", () => {
    map.fire("movestart");
    frames(18, 22);
    frames(5, 200); // 23 frames in 1.4 s: over 50 ms each on average
    map.fire("moveend");
    map.fire("movestart");
    frames(18, 22);
    frames(5, 200);
    map.fire("moveend");
    expect(verdict()).toBeNull();
  });

  it("flattens the table at once when it stands still", () => {
    map.fire("movestart");
    frames(7, 300);
    expect(verdict()).toContain("slow");
  });

  it("flattens it after one flight with too few frames to call one typical", () => {
    map.fire("movestart");
    frames(2, 600);
    expect(verdict()).toBeNull();
    map.fire("moveend");
    expect(verdict()).toContain("slow");
  });

  it("judges a whole flight, not what is left of it after a verdict", () => {
    map.fire("movestart");
    frames(64, 17); // on time for a second, which is an answer
    frames(1, 1000); // and one long pause as it lands
    map.fire("moveend");
    expect(verdict()).toBeNull();
  });

  it("waits for a second slow second after the first", () => {
    map.fire("movestart");
    frames(12, 180);
    expect(verdict()).toBeNull();
    frames(8, 180);
    expect(verdict()).toContain("slow");
  });

  it("judges a move that was under way before it listened", () => {
    frames(20, 180);
    map.fire("moveend");
    expect(verdict()).toContain("slow");
  });

  it("does not judge a flight the user left for another app", () => {
    for (let flight = 0; flight < 2; flight++) {
      map.fire("movestart");
      frames(3, 16);
      document.dispatchEvent(new Event("visibilitychange"));
      now += 60_000;
      frames(1, 16);
      map.fire("moveend");
    }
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
    const count = askedFrames(180);
    expect(verdict()).toContain("slow");
    expect(count).toBeLessThan(30);
  });

  it("counts a slow second from before the light gave way with one after", () => {
    map.fire("movestart");
    frames(9, 180);
    map.fire(LIGHT_CHANGED);
    expect(verdict()).toBeNull();
    frames(9, 180);
    expect(verdict()).toContain("slow");
  });

  it("does not count a drag as the second slow sample", () => {
    map.fire("movestart");
    frames(10, 150);
    land();
    map.moving = true;
    map.fire("movestart", { originalEvent: {} });
    frames(20, 180);
    map.fire("moveend", { originalEvent: {} });
    expect(verdict()).toBeNull();
  });

  it.each([
    17, 180,
  ])("checks %i ms frames after a short slow flight even without a lighting change", (ms) => {
    map.fire("movestart");
    // One slow sample, but the whole flight averages only 160 ms per frame.
    for (const dt of [17, 67, 46, 145, 275, 295, 310, 150, 150, 145])
      frames(1, dt);
    land();
    expect(verdict()).toBeNull();
    const count = askedFrames(ms);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(100);
    expect(verdict()?.startsWith("slow@") ?? false).toBe(ms === 180);
    expect(map.asked).toBe(0);
  });

  // recorded on an iPhone 12, flying to its first resort (#352)
  const loading = () => {
    map.fire("movestart");
    frames(5, 60);
    map.fire(LIGHT_CHANGED);
    frames(1, 17);
    for (const ms of [67, 46, 158, 143, 297, 466]) frames(1, ms);
  };

  it("keeps the table when a resort loads just after the light gave way", () => {
    loading();
    expect(verdict()).toBeNull();
    land();
    askedFrames(17);
    expect(verdict()).toBeNull();
    expect(map.asked).toBe(0); // and the map rests
  });

  it("still flattens it when the second after that is slow too", () => {
    loading();
    land();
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
