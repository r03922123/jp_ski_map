import { describe, expect, it } from "vitest";
import type { Heights } from "@/lib/table-light/heights";
import {
  imbalance,
  streamline,
  streamlines,
  windAt,
  windField,
} from "@/lib/table-light/wind";

const ground = (height: (u: number, v: number) => number): Heights => {
  const [width, height_] = [96, 128];
  return {
    width,
    height: height_,
    m: Float32Array.from({ length: width * height_ }, (_, i) =>
      height((i % width) / width, Math.floor(i / width) / height_),
    ),
  };
};
const flat = ground(() => 700);
// a ridge from north to south with a pass in its middle
const ridge = ground(
  (u, v) =>
    700 +
    2200 *
      Math.exp(-(((u - 0.5) / 0.09) ** 2)) *
      (1 - 0.85 * Math.exp(-(((v - 0.5) / 0.1) ** 2))),
);
const west = { east: 1, north: 0, speedMs: 6 }; // blows to the east
const valley = [0.2, 0.5, 0.8].map((v) => ({ u: 0.8, v, wind: west }));

describe("the wind between the resorts (SPEC-hakuba-table T7)", () => {
  it("stays as it is over flat ground", () => {
    const field = windField(valley, flat);
    for (const at of [0.1, 0.5, 0.9]) {
      const [e, s] = windAt(field, at, 0.5);
      expect(e).toBeCloseTo(6, 1);
      expect(s).toBeCloseTo(0, 1);
    }
  });
  it("makes and loses almost no air over a ridge", () => {
    const solved = windField(valley, ridge);
    const spread = {
      ...solved,
      east: new Float32Array(solved.east.length).fill(6),
      south: new Float32Array(solved.south.length),
    };
    expect(imbalance(solved, ridge)).toBeLessThan(
      imbalance(spread, ridge) * 0.25,
    );
  });
  it("quickens where the layer is thin and turns towards the pass", () => {
    const field = windField(valley, ridge);
    const over = windAt(field, 0.5, 0.2)[0];
    const before = windAt(field, 0.25, 0.2)[0];
    expect(over).toBeGreaterThan(before);
    // north of the pass the air coming to the ridge bears south, and south of it north
    expect(windAt(field, 0.4, 0.36)[1]).toBeGreaterThan(0.05);
    expect(windAt(field, 0.4, 0.64)[1]).toBeLessThan(-0.05);
  });
  it("is still without wind, and draws no path", () => {
    const calm = windField(
      valley.map((s) => ({ ...s, wind: null })),
      ridge,
    );
    expect(Math.max(...calm.east.map(Math.abs))).toBe(0);
    expect(streamlines(calm, 50, 20, () => 0.5)).toEqual([]);
  });
  it("follows the wind for as far as the time takes it", () => {
    const { points, speedMs } = streamline(
      windField(valley, flat),
      [0.1, 0.5],
      4,
    );
    expect(points).toHaveLength(5);
    // 4 steps of half a second, 300 times as fast: 3.6 km of 25.48
    expect(points[4][0] - 0.1).toBeCloseTo(3600 / 25_480, 2);
    expect(speedMs).toBeCloseTo(6, 1);
  });
});
