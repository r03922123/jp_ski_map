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
