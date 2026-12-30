import { describe, expect, it } from "vitest";
import type { ResortSkiDays, SkiDay } from "@/lib/api";
import { snowRange, threeDays } from "@/lib/snow-estimates";

const MODEL = "Open-Meteo model estimate";
const NEWS = "Weathernews forecast";
const AT = "2026-12-29T03:00:00+09:00";
const DAWN = "2026-12-29T06:00:00+09:00";
const NIGHT = new Date(AT);

/** A segment from what each forecast says, the preferred one first. */
const part = (says: [string, number][]): SkiDay["overnight"] => ({
  start: AT,
  end: DAWN,
  snowCm: says[0]?.[1] ?? null,
  summitMinC: null,
  summitMaxC: null,
  source: says[0]?.[0] ?? null,
  asOf: says.length > 0 ? AT : null,
  estimates: says.map(([source, snowCm]) => ({ source, snowCm, asOf: AT })),
});
const day = (
  night: [string, number][],
  daytime: [string, number][],
): SkiDay => ({
  date: "2026-12-29",
  overnight: part(night),
  daytime: { ...part(daytime), end: "2026-12-29T16:00:00+09:00" },
  windMaxMs: null,
  flags: [],
});
const resort = (...days: SkiDay[]): ResortSkiDays => ({
  resortId: "goryu",
  days,
  hours: [],
  hoursSource: null,
  hoursAsOf: null,
});

describe("snowRange", () => {
  it("runs from the lowest forecast to the highest, whichever comes first", () => {
    const s = part([
      [NEWS, 30],
      [MODEL, 13],
    ]);
    expect(snowRange(s)).toEqual({ low: 13, high: 30 });
  });

  it("is null when nobody covers the time, not 0", () => {
    expect(snowRange(part([]))).toBeNull();
  });

  it("reads an answer saved before the forecasts were given apart", () => {
    const { estimates: _, ...saved } = part([[NEWS, 30]]);
    expect(snowRange(saved as SkiDay["overnight"])).toEqual({
      low: 30,
      high: 30,
    });
  });
});

describe("threeDays", () => {
  it("never adds one forecast's night to another's day", () => {
    // the running night is the model's alone; Weathernews has the rest
    const both = (news: number, model: number): [string, number][] => [
      [NEWS, news],
      [MODEL, model],
    ];
    const got = threeDays(
      resort(
        day([[MODEL, 12]], both(30, 13)),
        day(both(38, 14), both(3, 1)),
        day(both(0, 0), both(1, 2)),
      ),
      NIGHT,
    );
    expect(got).toEqual({ source: MODEL, asOf: AT, cm: [25, 15, 2] });
  });

  it("counts what is under way as the card does: the hours still to come", () => {
    const running = day([[MODEL, 21]], [[NEWS, 3]]);
    running.overnight.ahead = {
      start: AT,
      estimates: part([[NEWS, 42]]).estimates,
    };
    expect(threeDays(resort(running), NIGHT)).toEqual({
      source: NEWS,
      asOf: AT,
      cm: [45, null, null],
    });
  });

  it("leaves out a night that is over: its snow has fallen", () => {
    const today = resort(
      day(
        [[MODEL, 21]],
        [
          [NEWS, 15],
          [MODEL, 9],
        ],
      ),
    );
    expect(threeDays(today, new Date(DAWN))).toEqual({
      source: NEWS,
      asOf: AT,
      cm: [15, null, null],
    });
  });

  it("has nothing for a day that is over, in an answer kept since before", () => {
    const tomorrow: SkiDay = {
      ...day([[NEWS, 4]], [[NEWS, 6]]),
      date: "2026-12-30",
      overnight: { ...part([[NEWS, 4]]), end: "2026-12-30T06:00:00+09:00" },
      daytime: { ...part([[NEWS, 6]]), end: "2026-12-30T16:00:00+09:00" },
    };
    const both = resort(day([[MODEL, 21]], [[MODEL, 15]]), tomorrow);
    expect(threeDays(both, new Date("2026-12-29T16:00:00+09:00"))).toEqual({
      source: NEWS,
      asOf: AT,
      cm: [null, 10, null],
    });
  });

  it("is unknown when no one forecast has a whole day", () => {
    const got = threeDays(resort(day([[MODEL, 12]], [[NEWS, 30]])), NIGHT);
    expect(got).toEqual({ source: null, asOf: null, cm: [null, null, null] });
  });

  it("takes the preferred forecast when both cover as much", () => {
    const says: [string, number][] = [
      [NEWS, 4],
      [MODEL, 2],
    ];
    expect(threeDays(resort(day(says, says)), NIGHT).source).toBe(NEWS);
  });

  it("is unknown before the answer is here", () => {
    expect(threeDays(undefined, NIGHT).cm).toEqual([null, null, null]);
  });
});
