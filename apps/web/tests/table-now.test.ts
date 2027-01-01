import { describe, expect, it } from "vitest";
import type { HourForecast, ResortWeather } from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";
import {
  airOver,
  cloudShare,
  keyLight,
  sunColour,
  sunNow,
  windKnown,
} from "@/lib/table-light/now";
import { span, valleyNow } from "@/lib/valley-now";

const hour = (at: string, azimuthDeg: number, altitudeDeg: number) =>
  ({ at, sun: { azimuthDeg, altitudeDeg } }) as HourForecast;
const wx = (w: Partial<ResortWeather>) => w as ResortWeather;

describe("the sun of this hour (SPEC-hakuba-table T7)", () => {
  // what the API sent for 23 December 2026: the middle of each hour
  const hours = [
    hour("2026-12-23T10:00:00+09:00", 160.0, 27.2),
    hour("2026-12-23T11:00:00+09:00", 175.4, 29.7),
    hour("2026-12-23T12:00:00+09:00", 191.2, 29.0),
    hour("2026-12-23T13:00:00+09:00", 206.0, 25.2),
    hour("2026-12-23T14:00:00+09:00", 219.1, 18.7),
    hour("2026-12-23T15:00:00+09:00", 230.3, 10.2),
    hour("2026-12-23T16:00:00+09:00", 240.0, 0.4),
  ];
  // the almanac's formula, worked out apart from the API's code
  it.each([
    ["10:00", 24.8],
    ["10:30", 27.2],
    ["12:00", 29.8],
    ["14:00", 22.2],
    ["16:00", 5.5],
    ["16:30", 0.4],
  ])("is where the almanac has it at %s", (clock, altitudeDeg) => {
    const sun = sunNow(hours, new Date(`2026-12-23T${clock}:00+09:00`));
    expect(Math.abs((sun?.altitudeDeg ?? 99) - altitudeDeg)).toBeLessThan(0.2);
  });
  it("goes the short way round north", () => {
    const sun = sunNow(
      [350, 0, 10].map((az, i) => hour(`2026-12-23T1${i}:00:00+09:00`, az, 5)),
      new Date("2026-12-23T11:00:00+09:00"),
    );
    expect(sun?.azimuthDeg).toBeCloseTo(355);
  });
  it("is unknown outside the data's hours, as in an old answer kept offline", () => {
    expect(sunNow(hours, new Date("2026-12-23T09:59:00+09:00"))).toBeNull();
    expect(sunNow(hours, new Date("2026-12-23T17:00:00+09:00"))).toBeNull();
    expect(sunNow([], new Date())).toBeNull();
  });
  it("still places the sun when the device clock is under a minute behind the first hour", () => {
    const sun = sunNow(hours, new Date("2026-12-23T09:59:30+09:00"));
    expect(sun).not.toBeNull();
    expect(Math.abs((sun?.altitudeDeg ?? 99) - 24.8)).toBeLessThan(0.2);
  });
});

describe("the key light", () => {
  it("comes from where the sun is", () => {
    const { key, ground, night } = keyLight({
      azimuthDeg: 180,
      altitudeDeg: 30,
    });
    expect(key[0]).toBeCloseTo(0);
    expect(key[1]).toBeCloseTo(1); // v is south
    expect(ground.north).toBeCloseTo(-1);
    expect(ground.rise).toBeCloseTo(Math.tan(Math.PI / 6));
    expect(key[2]).toBeCloseTo(1.5 * ground.rise);
    expect(night).toBe(0);
  });
  it("is redder when low, and cold and even by night", () => {
    const [low, high] = [4, 30].map((altitudeDeg) =>
      keyLight({ azimuthDeg: 120, altitudeDeg }),
    );
    expect(low.tint[2]).toBeLessThan(high.tint[2]);
    const dark = keyLight({ azimuthDeg: 300, altitudeDeg: -40 });
    expect(dark.night).toBe(1);
    expect(dark.tint[2]).toBeGreaterThan(dark.tint[0]);
  });
  it("loses blue before green, and both before red, in more air", () => {
    const [noon, evening] = [60, 5].map(sunColour);
    expect(noon[2]).toBeGreaterThan(0.75);
    expect(evening[0]).toBe(1);
    expect(evening[1]).toBeGreaterThan(evening[2]);
    expect(evening[2]).toBeLessThan(0.25);
  });
  it("is the room's lamp without a sun", () => {
    expect(keyLight(null).night).toBe(0);
    expect(keyLight(null).ground.east).toBeLessThan(0);
  });
});

describe("the air over a resort", () => {
  it("blows away from where the wind comes from", () => {
    const { wind } = airOver(wx({ windSpeedMs: 4, windDirDeg: 270 }));
    expect(wind?.east).toBeCloseTo(1); // a west wind blows east
    expect(wind?.north).toBeCloseTo(0);
    expect(wind?.speedMs).toBe(4);
  });
  it("draws nothing for a calm hour or a missing report", () => {
    expect(airOver(undefined)).toEqual({ wind: null, falls: null });
    expect(airOver(wx({ windSpeedMs: 0, windDirDeg: 270 })).wind).toBeNull();
    expect(airOver(wx({ windSpeedMs: 4, windDirDeg: null })).wind).toBeNull();
    expect(airOver(wx({ weatherCode: null })).falls).toBeNull();
  });
  it("tells a calm from a missing report", () => {
    expect(windKnown(wx({ windSpeedMs: 0, windDirDeg: null }))).toBe(true);
    expect(windKnown(wx({ windSpeedMs: 4, windDirDeg: 270 }))).toBe(true);
    expect(windKnown(wx({ windSpeedMs: 4, windDirDeg: null }))).toBe(false);
    expect(windKnown(wx({ windSpeedMs: null, windDirDeg: 270 }))).toBe(false);
    expect(windKnown(undefined)).toBe(false);
  });
  it("falls only where this hour has snow or rain", () => {
    expect(airOver(wx({ weatherCode: 400 })).falls).toBe("snow");
    expect(airOver(wx({ weatherCode: 300 })).falls).toBe("rain");
    expect(airOver(wx({ weatherCode: 200 })).falls).toBeNull();
    expect(airOver(wx({ weatherCode: 950 })).falls).toBe("snow");
    expect(airOver(wx({ weatherCode: 850 })).falls).toBe("rain");
  });
  it("shares the cloud out over the resorts that have a report", () => {
    const codes = (...all: (number | null)[]) =>
      cloudShare(all.map((weatherCode) => wx({ weatherCode })));
    expect(codes()).toBe(0);
    expect(codes(null)).toBe(0);
    expect(codes(100, 200)).toBe(0.5);
    expect(codes(400, 200, null)).toBe(1);
    expect(codes(500, 950)).toBe(0.5);
  });
});

describe("the valley in one line", () => {
  const snow = (s: object) => s as ResortSnow;
  it("adds the lifts of the resorts that report, and takes extremes", () => {
    const now = valleyNow(
      [
        wx({ weatherCode: 200, windSpeedMs: 0 }),
        wx({ weatherCode: 200, windSpeedMs: 3 }),
        wx({ weatherCode: 400, windSpeedMs: null }),
      ],
      [
        snow({ lifts: { open: 8, total: 19 }, newSnowCm: 0, temperatureC: -6 }),
        snow({ lifts: null, newSnowCm: 3, temperatureC: -2 }),
        snow({
          lifts: { open: 0, total: 5 },
          newSnowCm: null,
          temperatureC: null,
        }),
      ],
    );
    expect(now).toEqual({
      kind: "cloudy",
      summitC: { low: -6, high: -2 },
      windMs: { low: 0, high: 3 },
      lifts: { open: 8, total: 24, resorts: 2 },
      newSnow: { cm: 3, reported: false },
    });
  });
  it("says snow on a morning of heavy snow (codes of 2027-01-01)", () => {
    const codes = [400, 950, 950, 950, 950, 950, 950, 950, 950, 400];
    const { kind } = valleyNow(
      codes.map((weatherCode) => wx({ weatherCode })),
      [],
    );
    expect(kind).toBe("snow");
  });
  it("never lets a model's bigger number stand for what resorts reported", () => {
    const newSnowSource = "Reported by the resort (hakubavalley.com)";
    const { newSnow } = valleyNow(
      [],
      [
        snow({ newSnowCm: 35, newSnowSource }),
        snow({ newSnowCm: 5, newSnowSource }),
        snow({ newSnowCm: 39, newSnowSource: "Open-Meteo model estimate" }),
      ],
    );
    expect(newSnow).toEqual({ cm: 35, reported: true });
  });
  it("has nothing to say without data: never a zero", () => {
    expect(valleyNow([], [])).toEqual({
      kind: null,
      summitC: null,
      windMs: null,
      lifts: null,
      newSnow: null,
    });
  });
  it("writes one number when both ends round to it", () => {
    expect(span({ low: 2.6, high: 3.4 })).toBe("3");
    expect(span({ low: -6, high: -0.2 })).toBe("−6…0");
  });
});
