import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  flatValley,
  HAKUBA_VIEW,
  showsValley,
  VALLEY_ENDS,
} from "@/lib/map-config";

// read, not imported: the deploy type-checks this file without the repo's data/ folder
const resorts: { accessPoints: { coord: { lat: number } }[] }[] = JSON.parse(
  readFileSync("../../data/resorts.json", "utf8"),
);

const mercator = (lat: number) =>
  0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);

describe("flatValley", () => {
  it("knows the valley's ends", () => {
    const lats = resorts.map((r) => r.accessPoints[0].coord.lat);
    expect(VALLEY_ENDS).toEqual({
      north: Math.max(...lats),
      south: Math.min(...lats),
    });
  });

  // physical test, 2026-12-26: at 1920 x 1000 Jigatake's label was cut by the bottom edge
  it.each([
    [1920, 1000],
    [1440, 900],
    [1280, 720],
    [1024, 600],
  ])("keeps every label over the credits at %i x %i", (width, height) => {
    const { latitude, zoom } = flatValley(width, height);
    const y = (lat: number) =>
      height / 2 + (mercator(lat) - mercator(latitude)) * 512 * 2 ** zoom;
    expect(y(VALLEY_ENDS.south)).toBeLessThanOrEqual(height - 55.9); // two lines of credits: 40
    expect(y(VALLEY_ENDS.north)).toBeGreaterThanOrEqual(47.9); // a label is 30 px high
  });

  it("is the opening view where that has the room, and on a phone", () => {
    const tall = flatValley(1920, 1300);
    expect(tall.zoom).toBe(HAKUBA_VIEW.zoom);
    expect(tall.latitude).toBeCloseTo(HAKUBA_VIEW.latitude, 9);
    expect(flatValley(390, 844)).toBe(HAKUBA_VIEW);
  });

  // the opening view's centre is south of the village on a laptop, and "ホテル" then found
  // other hotels first
  it("is the whole valley, which a search takes the village for", () => {
    const all = { south: 36.5, north: 36.8, west: 137.7, east: 138 };
    expect(showsValley(all)).toBe(true);
    expect(showsValley({ ...all, south: 36.65 })).toBe(false);
    expect(showsValley({ ...all, west: 137.9 })).toBe(false);
  });
});
