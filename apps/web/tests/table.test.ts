import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Box,
  entryStart,
  firstVisit,
  hopelessMove,
  panorama,
  placeFieldLabels,
  placeLabels,
  resetTableLookForTests,
  setTableLook,
  strikes,
  useTableLook,
} from "@/lib/table";

const phone = {
  width: 390,
  height: 844,
  padding: { top: 118, right: 60, bottom: 455, left: 16 },
};

describe("panorama", () => {
  it("looks from the east, or up the valley on an upright phone", () => {
    const desk = {
      width: 1440,
      height: 900,
      padding: { top: 60, right: 80, bottom: 60, left: 24 },
    };
    expect(panorama(desk)).toMatchObject({ pitch: 60, bearing: -74 });
    const upright = { ...phone, padding: { ...phone.padding, bottom: 170 } };
    expect(panorama(upright)).toMatchObject({ pitch: 60, bearing: -16 });
    // a projection turns the slopes to face you there as well
    expect(panorama({ ...upright, across: true }).bearing).toBe(-74);
  });

  it("alone, stands as the window does", () => {
    const alone = (width: number, height: number) =>
      panorama({
        width,
        height,
        padding: { top: 100, right: 0, bottom: 60, left: 0 },
        alone: true,
      }).bearing;
    expect(alone(402, 874)).toBe(5);
    expect(alone(1440, 900)).toBe(-72);
    // a phone on its side, however wide
    expect(alone(932, 402)).toBe(-84);
    expect(alone(874, 292)).toBe(-76);
  });

  it("has the valley's middle in view", () => {
    const cam = panorama(phone);
    expect(cam.center[0]).toBeGreaterThan(137.72);
    expect(cam.center[0]).toBeLessThan(137.95);
    expect(cam.center[1]).toBeGreaterThan(36.6);
    expect(cam.center[1]).toBeLessThan(36.75);
  });

  it("comes closer when there is more room", () => {
    const roomy = { ...phone, padding: { ...phone.padding, bottom: 170 } };
    const desk = {
      width: 1280,
      height: 800,
      padding: { top: 60, right: 60, bottom: 60, left: 440 },
    };
    expect(panorama(roomy).zoom).toBeGreaterThanOrEqual(panorama(phone).zoom);
    expect(panorama(desk).zoom).toBeGreaterThan(panorama(phone).zoom + 0.5);
  });

  it("stays finite when the panels leave nothing", () => {
    const cam = panorama({
      width: 300,
      height: 300,
      padding: { top: 200, right: 100, bottom: 200, left: 200 },
    });
    expect([...cam.center, cam.zoom].every(Number.isFinite)).toBe(true);
  });

  it("enters from higher up and flatter", () => {
    const to = panorama(phone);
    const from = entryStart(to);
    expect(from.zoom).toBeLessThan(to.zoom);
    expect(from.pitch).toBeLessThan(to.pitch);
  });
});

describe("the frame guard", () => {
  const frames = (ms: number, n: number) => Array.from({ length: n }, () => ms);
  it("waits for a second of movement, then judges the typical frame", () => {
    expect(strikes(frames(16, 30))).toBeNull();
    // however few frames a very slow device draws in it
    expect(strikes(frames(400, 5))).toBe(2);
    expect(strikes(frames(120, 30))).toBe(1);
    expect(strikes(frames(16, 80))).toBe(0);
  });
  it("forgives the first frames and a few hiccups", () => {
    expect(strikes([900, 700, ...frames(16, 80)])).toBe(0);
    expect(strikes([...frames(16, 25), ...frames(300, 5)])).toBe(0);
  });
  it("calls a second hopeless only if no frame in it was quicker", () => {
    // an iPhone 12 loading a resort, right after the light gave way (#352)
    expect(strikes([67, 46, 158, 143, 297, 466])).toBe(1);
    expect(strikes([67, 46, 258, 243, 297, 466])).toBe(2);
  });
});

describe("a whole camera move", () => {
  it("is hopeless by its frames, however few, and not judged when short", () => {
    expect(hopelessMove(2500, 4)).toBe(true);
    expect(hopelessMove(2500, 0)).toBe(true);
    expect(hopelessMove(2500, 140)).toBe(false);
    expect(hopelessMove(1400, 23)).toBe(false); // five pauses in a fast flight
    expect(hopelessMove(700, 2)).toBe(false);
  });
});

describe("what the device remembers", () => {
  beforeEach(() => {
    localStorage.clear();
    resetTableLookForTests();
    vi.useRealTimers();
  });
  it("plays the entry once per browser", () => {
    expect(firstVisit()).toBe(true);
    expect(firstVisit()).toBe(false);
  });
  it("dates the guard's verdict and keeps the user's choice as it is", () => {
    setTableLook("slow");
    expect(localStorage.getItem("hakuba:table-look")).toMatch(/^slow@\d+$/);
    setTableLook("flat");
    expect(localStorage.getItem("hakuba:table-look")).toBe("flat");
  });
  it("tries the table again a day after the guard's verdict", () => {
    const lookAfter = (hours: number) => {
      localStorage.setItem(
        "hakuba:table-look",
        `slow@${Date.now() - hours * 3_600_000}`,
      );
      resetTableLookForTests();
      return renderHook(() => useTableLook()).result.current;
    };
    expect(lookAfter(23)).toBe("slow");
    expect(lookAfter(25)).toBe("auto");
  });
});

describe("placeLabels", () => {
  const overlap = (a: Box, b: Box) =>
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top;
  const label = (id: string, x: number, y: number) => ({
    id,
    x,
    y,
    w: 100,
    h: 28,
  });
  const clear = { left: 0, top: 0, right: 400, bottom: 400 };
  const place = (labels: ReturnType<typeof label>[], taken: Box[] = []) => {
    const places = placeLabels(labels, taken, clear);
    return labels.map((l) => {
      const p = places.get(l.id);
      if (!p) throw new Error(l.id);
      const [x, y] = [l.x + p.slide, l.y - p.lift];
      return { ...p, left: x - 50, right: x + 50, top: y - 28, bottom: y };
    });
  };

  it("leaves labels with room on their points", () => {
    for (const p of place([label("a", 60, 100), label("b", 300, 100)]))
      expect(p).toMatchObject({ lift: 0, slide: 0 });
  });

  it("parts a crowd, clear of the buttons, each still over its own point", () => {
    const labels = [150, 160, 170, 180, 190, 200].map((x, i) =>
      label(`r${i}`, x, 300 - i * 5),
    );
    const button = { left: 210, top: 240, right: 254, bottom: 284 };
    const boxes = place(labels, [button]);
    for (const [i, a] of boxes.entries()) {
      expect(overlap(a, button)).toBe(false);
      expect(labels[i].x).toBeGreaterThan(a.left);
      expect(labels[i].x).toBeLessThan(a.right);
      expect(a.top).toBeGreaterThanOrEqual(0);
      for (const b of boxes.slice(i + 1)) expect(overlap(a, b)).toBe(false);
    }
  });

  it("slides a label at the edge back into view", () => {
    const [p] = place([label("a", 20, 100)]);
    expect(p.lift).toBe(0);
    expect(p.left).toBeGreaterThanOrEqual(0);
  });

  it("says which labels no room was left for, so that none covers another", () => {
    // room for one row only
    const low = { ...clear, top: 270, bottom: 305 };
    const crowd = ["a", "b", "c"].map((id, i) => label(id, 200 + i * 4, 300));
    const places = placeLabels(crowd, [], low);
    const shown = crowd.filter((l) => !places.get(l.id)?.covered);
    expect(shown).toHaveLength(1);
    // alone it stays, however little room there is
    expect(placeLabels([crowd[0]], [], low).get("a")?.covered).toBeUndefined();
  });

  it("gives up rather than raise a label out of sight", () => {
    const wall = { left: 0, top: -1000, right: 400, bottom: 190 };
    expect(place([label("a", 150, 200)], [wall])[0]).toMatchObject({
      lift: 0,
      slide: 0,
    });
  });
});

describe("flat map resort labels", () => {
  const viewport = { left: 0, right: 390, top: 0, bottom: 844 };
  const at = (id: string, y: number, picked = false) => ({
    id,
    y,
    x: 185,
    w: 140,
    h: 32,
    picked,
  });

  it("separates Norikura and Cortina, then restores their anchors after zooming in", () => {
    const near = placeFieldLabels(
      [at("norikura", 420), at("cortina", 410)],
      viewport,
    );
    expect(near.get("norikura")?.lift).toBe(0);
    expect(near.get("cortina")?.lift).toBeGreaterThan(22);
    const far = placeFieldLabels(
      [at("norikura", 480), at("cortina", 410)],
      viewport,
    );
    expect(far.get("cortina")?.lift).toBe(0);
  });

  it("leaves the selected marker fixed and hides a neighbour with no room", () => {
    const positions = placeFieldLabels(
      [at("a", 33), at("b", 35, true)],
      viewport,
    );
    expect(positions.get("b")).toBeUndefined();
    expect(positions.get("a")?.covered).toBe(true);
  });
});
