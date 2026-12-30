import { describe, expect, it } from "vitest";
import { nightShare } from "@/components/SkiDayStrip";
import type { ElevationProfile } from "@/lib/api";
import {
  allClear,
  distanceAt,
  LABEL_HEIGHT,
  pinAt,
  placeLabels,
  slopeLine,
} from "@/lib/slope-pins";
import { reportedHeight } from "@/lib/snow-contract";
import { readSource, sourceTime } from "@/lib/snow-source";

const frame = { top: 26, bottom: 172 };
const profile = (heights: number[]): ElevationProfile => ({
  resortId: "x",
  shape: "terrain",
  source: "",
  points: heights.map((elevationM, i) => ({ distanceM: i * 100, elevationM })),
  ridges: [],
  lifts: [],
});
const SLOPES = {
  even: profile([800, 1000, 1200, 1400, 1600, 1800]),
  steepTop: profile([800, 820, 840, 900, 1100, 1800]),
  flatTop: profile([800, 1500, 1650, 1700, 1690, 1720]),
  straight: profile([800, 1800]),
};

describe("placeLabels", () => {
  const shares = [0, 0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1];
  const heights = (slope: ElevationProfile, f: number) => {
    const low = slope.points[0].elevationM;
    const high = slope.points[slope.points.length - 1].elevationM;
    return pinAt(slope, low + f * (high - low), frame);
  };
  for (const [name, slope] of Object.entries(SLOPES))
    it(`always finds room for summit, depth and base: ${name}`, () => {
      const line = slopeLine(slope, frame);
      for (const f of shares)
        for (const width of [60, 110, 150]) {
          const labels = [
            { at: heights(slope, 1), width: 90 },
            { at: heights(slope, f), width },
            { at: heights(slope, 0), width: 80 },
          ];
          const placed = placeLabels(labels, line);
          expect(allClear(labels, placed), `depth at ${f}, ${width}`).toBe(
            true,
          );
          placed.forEach((p, i) => {
            expect(p.top).toBeGreaterThan(labels[i].at.y);
          });
        }
    });

  it("sees a line through another label, an overlap and an edge", () => {
    const a = { at: { x: 50, y: 10 }, width: 100 };
    const b = { at: { x: 90, y: 20 }, width: 40 };
    const at = (left: number, top: number) =>
      ({ anchor: "start", left, top }) as const;
    expect(allClear([a, b], [at(58, 60), at(98, 100)])).toBe(false); // b's line cuts a
    expect(allClear([a, b], [at(58, 100), at(98, 60)])).toBe(true);
    expect(allClear([a, b], [at(58, 60), at(98, 70)])).toBe(false);
    expect(allClear([a], [at(320, 60)])).toBe(false);
    expect(LABEL_HEIGHT).toBeLessThan(40);
  });
});

describe("the slope", () => {
  it("finds where a height is first reached from the base", () => {
    const pts = profile([800, 1000, 950, 1200]).points;
    expect(distanceAt(pts, 900)).toBe(50);
    expect(distanceAt(pts, 700)).toBe(0);
    expect(distanceAt(pts, 9000)).toBe(300);
  });

  it("knows a measuring point's height only when its name says it", () => {
    expect(reportedHeight("Top(1450)", 800)).toBe(1450);
    expect(reportedHeight("山麓", 800)).toBe(800);
    expect(reportedHeight("黒菱", 800)).toBeNull();
    expect(reportedHeight(null, 800)).toBeNull();
  });
});

it("widths follow the snowfall, but neither part gets too thin to read", () => {
  expect(nightShare(12, 8)).toBeCloseTo(0.6);
  expect(nightShare(0, 0)).toBe(0.5);
  expect(nightShare(30, 0)).toBeCloseTo(0.66);
  // one part unknown: no proportion to draw
  expect(nightShare(null, 5)).toBe(0.5);
});

describe("sources", () => {
  it("calls Open-Meteo a model even where the API says forecast", () => {
    expect(readSource("Open-Meteo forecast")?.kind).toBe("model");
    expect(readSource("Reported depth (Weathernews)")?.checkedOnly).toBe(true);
    expect(
      readSource("Reported by the resort (hakubavalley.com)")?.checkedOnly,
    ).toBeUndefined();
    expect(readSource("No depth data")).toBeNull();
    expect(readSource("Someone new")).toBeNull();
  });

  it("dates a time that isn't today's", () => {
    const now = new Date("2026-12-22T10:00:00+09:00");
    expect(sourceTime("2026-12-22T07:00:00+09:00", now)).toBe("07:00");
    expect(sourceTime("2026-12-21T23:05:00+09:00", now)).toBe("21 Dec 23:05");
    expect(sourceTime("2026-12-21T23:05:00+09:00", now, "ja")).toBe(
      "12/21 23:05",
    );
  });
});
