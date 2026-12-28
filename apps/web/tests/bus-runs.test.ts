import { describe, expect, it } from "vitest";
import {
  type BusRuns,
  busesAt,
  clockOf,
  hakubaClock,
  measured,
  nextRun,
} from "@/lib/bus-runs";

const run = (
  routeId: string,
  ...stops: [number, number][]
): BusRuns["runs"][number] => ({
  routeId,
  lineId: "line-v",
  shapeId: `line-v-${routeId}`,
  toward: "Cortina",
  towardJa: null,
  start: "Hakuba Station",
  startJa: null,
  stops: stops.map(([atS, along]) => ({
    stopId: "x",
    atS,
    along,
    printed: true,
  })),
});
const V2 = run("v2", [1000, 0], [1100, 0.5], [1100, 0.6], [1300, 1]);

describe("hakubaClock", () => {
  it("is Hakuba's day and second, whatever the device's zone", () => {
    expect(hakubaClock(Date.parse("2026-12-28T15:00:30Z"))).toEqual({
      day: "2026-12-29",
      s: 30,
    });
  });
});

describe("busesAt", () => {
  const place = (s: number) => busesAt([V2], s).map((b) => b.along);

  it("puts a bus between its two stops by the share of the time gone", () => {
    expect(place(1050)).toEqual([0.25]);
    expect(place(1200)).toEqual([0.8]);
  });

  it("shows no bus before it leaves or once it has arrived", () => {
    expect(place(999)).toEqual([]);
    expect(place(1000)).toEqual([0]);
    expect(place(1300)).toEqual([]);
  });

  it("passes two stops printed with one time without dividing by nothing", () => {
    expect(place(1100)).toEqual([0.6]);
  });
});

describe("nextRun", () => {
  it("is the first to set out after now", () => {
    const later = run("l1", [2000, 0], [2100, 1]);
    expect(nextRun([V2, later], 1000)?.routeId).toBe("l1");
    expect(nextRun([V2, later], 2000)).toBeUndefined();
  });
});

describe("clockOf", () => {
  it("writes the second of the day as a clock", () => {
    expect(clockOf(7 * 3600 + 5 * 60)).toBe("07:05");
  });
});

describe("measured", () => {
  it("finds a place by distance, not by the count of points", () => {
    const at = measured([
      [138, 36],
      [138, 36.1],
      [138, 36.4],
    ]);
    expect(at(0)).toEqual([138, 36]);
    expect(at(0.5)[1]).toBeCloseTo(36.2);
    expect(at(1)[1]).toBeCloseTo(36.4);
  });
});
