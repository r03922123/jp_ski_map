import { describe, expect, it } from "vitest";
import type { HourForecast } from "@/lib/api";
import {
  compassPoint,
  firstSunnyHour,
  liftLight,
  NO_DATA,
  SNOW_STEPS,
  snowColor,
} from "@/lib/projection";
import type { ResortSnow } from "@/lib/snow-contract";

const withLifts = (open: number, total: number) =>
  ({ lifts: { open, total } }) as ResortSnow;

/** Relative luminance, WCAG 2. */
const light = (hex: string) =>
  [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

describe("colours on the dark table", () => {
  it("gets brighter with more snow, and is dimmest with no report", () => {
    const steps = [NO_DATA, ...SNOW_STEPS.map((s) => s.color)].map(light);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(new Set(steps).size).toBe(steps.length);
  });
});

describe("what the table's projections draw (SPEC-hakuba-table T3)", () => {
  it("no snow and no data are different colours", () => {
    expect(snowColor(null)).toBe(NO_DATA);
    expect(snowColor(undefined)).toBe(NO_DATA);
    expect(snowColor(0)).toBe(SNOW_STEPS[0].color);
    expect(snowColor(4.9)).toBe(SNOW_STEPS[1].color);
    expect(snowColor(5)).toBe(SNOW_STEPS[2].color);
    expect(snowColor(80)).toBe(SNOW_STEPS[4].color);
  });

  it("a resort's lifts are lit by its own count, and unknown without one", () => {
    expect(liftLight(undefined)).toBe("unknown");
    expect(liftLight({ lifts: null } as unknown as ResortSnow)).toBe("unknown");
    expect(liftLight(withLifts(0, 0))).toBe("unknown");
    expect(liftLight(withLifts(0, 6))).toBe("none");
    expect(liftLight(withLifts(2, 6))).toBe("some");
    expect(liftLight(withLifts(6, 6))).toBe("all");
  });

  it("the sunlight opens at the first hour with the sun up", () => {
    const hours = [-20, -5, 4, 14].map((altitudeDeg) => ({
      sun: { altitudeDeg, azimuthDeg: 120 },
    })) as HourForecast[];
    expect(firstSunnyHour(hours)).toBe(2);
    expect(firstSunnyHour(hours.slice(0, 1))).toBe(0);
  });

  it("names the compass point", () => {
    expect([0, 44, 134, 180, 230, 350, 360].map(compassPoint)).toEqual([
      "N",
      "NE",
      "SE",
      "S",
      "SW",
      "N",
      "N",
    ]);
  });
});
