import { describe, expect, it } from "vitest";
import type { HourForecast } from "@/lib/api";
import { type Sun, sunNow } from "@/lib/table-light/now";
import { onOrbit, orbitSpots, printed } from "@/lib/table-light/print";

describe("what hangs over the table (SPEC-hakuba-table T8)", () => {
  it("has the sun where the compass has its bearing", () => {
    const at = (azimuthDeg: number, altitudeDeg = 0) =>
      onOrbit({ azimuthDeg, altitudeDeg });
    // u runs east and v south, from the block's north-west corner
    expect(at(90)[0]).toBeGreaterThan(1);
    expect(at(90)[1]).toBeCloseTo(0.5);
    expect(at(180)[0]).toBeCloseTo(0.5);
    expect(at(180)[1]).toBeGreaterThan(1);
    expect(at(180, 60)[2]).toBeGreaterThan(at(180, 30)[2]);
    expect(at(180, 0)[2]).toBe(0);
  });

  const hours: Sun[] = [
    { azimuthDeg: 230, altitudeDeg: 10 },
    { azimuthDeg: 240, altitudeDeg: 1 },
    { azimuthDeg: 250, altitudeDeg: -9 },
    { azimuthDeg: 110, altitudeDeg: -9 },
    { azimuthDeg: 120, altitudeDeg: 2 },
    { azimuthDeg: 130, altitudeDeg: 12 },
  ];
  it("goes through the hours the API gives, and only while the sun is up", () => {
    const spots = orbitSpots(hours);
    for (const i of [0, 1, 4, 5]) {
      const spot = spots.find((s) => s.hour === i);
      onOrbit(hours[i]).forEach((x, k) => {
        expect(spot?.at[k]).toBeCloseTo(x, 6);
      });
    }
    expect(spots.every((s) => s.at[2] > 0)).toBe(true);
    expect(spots.some((s) => s.hour > 2 && s.hour < 3)).toBe(false);
  });
  it("has the sun of the running hour on it, from the hour's first minute", () => {
    const forecast = [
      ["2026-12-23T11:00:00+09:00", 175.4, 29.7],
      ["2026-12-23T12:00:00+09:00", 191, 29.3],
      ["2026-12-23T13:00:00+09:00", 205.7, 26.3],
    ].map(([at, azimuthDeg, altitudeDeg]) => ({
      at,
      sun: { azimuthDeg, altitudeDeg },
    })) as HourForecast[];
    const spots = orbitSpots(forecast.map((h) => h.sun));
    const now = sunNow(forecast, new Date("2026-12-23T11:00:00+09:00"));
    expect(now).not.toBeNull();
    onOrbit(now as Sun).forEach((x, k) => {
      expect(spots[0].at[k]).toBeCloseTo(x, 6);
    });
  });
  it("has no jump where the bearings start again at north", () => {
    const spots = orbitSpots([
      { azimuthDeg: 340, altitudeDeg: 5 },
      { azimuthDeg: 355, altitudeDeg: 4 },
      { azimuthDeg: 10, altitudeDeg: 4 },
      { azimuthDeg: 25, altitudeDeg: 5 },
    ]);
    const steps = spots
      .slice(1)
      .map((s, i) =>
        Math.hypot(s.at[0] - spots[i].at[0], s.at[1] - spots[i].at[1]),
      );
    expect(Math.max(...steps)).toBeLessThan(0.06);
  });
  it("draws nothing from no hours", () => {
    expect(orbitSpots([])).toEqual([]);
  });

  it("prints whole triangles, all of them from inside the sheet", () => {
    const { at, within, stand, color } = printed();
    const corners = at.length / 3;
    expect(corners % 6).toBe(0);
    expect(within).toHaveLength(corners * 2);
    expect(stand).toHaveLength(corners * 2);
    expect(color).toHaveLength(corners * 4);
    expect(Math.min(...within)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...within)).toBeLessThanOrEqual(1);
  });
});
