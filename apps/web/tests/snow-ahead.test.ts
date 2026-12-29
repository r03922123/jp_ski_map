import { describe, expect, it } from "vitest";
import type { ResortSkiDays } from "@/lib/api";
import { lastTurn, mostSnow, snowAhead } from "@/lib/snow-ahead";
import type { ResortSnow } from "@/lib/snow-contract";

const AT = "2026-12-29T04:00:00+09:00";
type Cm = Record<string, number>;
const part = (cm: Cm, start: string, end: string) => ({
  start,
  end,
  estimates: Object.entries(cm).map(([source, snowCm]) => ({
    source,
    snowCm,
    asOf: AT,
  })),
});
/** 16:00 of the day before, when a ski day's night begins */
const eve = (date: string) =>
  new Date(Date.parse(`${date}T16:00:00+09:00`) - 86_400_000).toISOString();
const resort = (resortId: string, ...days: [string, Cm, Cm][]) =>
  ({
    resortId,
    days: days.map(([date, night, day]) => ({
      date,
      overnight: part(night, eve(date), `${date}T06:00:00+09:00`),
      daytime: part(day, `${date}T06:00:00+09:00`, `${date}T16:00:00+09:00`),
    })),
  }) as unknown as ResortSkiDays;
const now = new Date("2026-12-29T15:59:00+09:00");

describe("the snow of a coming ski day (SPEC-hakuba-table T12)", () => {
  it("adds night and day of one forecast, then takes the lowest and highest", () => {
    const [day] = snowAhead(
      [resort("a", ["2026-12-30", { w: 40, o: 10 }, { w: 2, o: 5 }])],
      now,
    );
    // not 12, the lowest night with the lowest day: no forecast says that
    expect(day.byResort.get("a")).toEqual({ low: 15, high: 42 });
    expect(day.from.map((f) => f.source)).toEqual(["w", "o"]);
  });

  it("compares the resorts by the forecasts that cover them all", () => {
    const [day] = snowAhead(
      [
        resort("a", ["2026-12-30", { w: 40, o: 10 }, { w: 2, o: 5 }]),
        resort("b", ["2026-12-30", { o: 20 }, { o: 5 }]),
      ],
      now,
    );
    expect(day.byResort.get("a")).toEqual({ low: 15, high: 15 });
    expect(day.byResort.get("b")).toEqual({ low: 25, high: 25 });
    expect(day.from.map((f) => f.source)).toEqual(["o"]);
  });

  it("without one that covers them all, takes the one that covers most", () => {
    const [day] = snowAhead(
      [
        resort("a", ["2026-12-30", { w: 4 }, { w: 1 }]),
        resort("b", ["2026-12-30", { w: 6 }, { w: 1 }]),
        resort("c", ["2026-12-30", { o: 90 }, { o: 1 }]),
      ],
      now,
    );
    expect([...day.byResort.keys()]).toEqual(["a", "b"]);
  });

  it("never passes half a day for a whole one, and leaves out a day that is over", () => {
    expect(
      snowAhead(
        [
          resort(
            "a",
            ["2026-12-28", { o: 9 }, { o: 9 }],
            ["2026-12-30", { w: 40 }, { o: 1 }],
            ["2026-12-31", { o: 0 }, { o: 3 }],
          ),
        ],
        now,
      ).map((d) => d.date),
    ).toEqual(["2026-12-31"]);
  });
});

describe("today, in Hakuba", () => {
  // one of the two forecasts keeps no hours that are over
  const today = [
    resort("a", ["2026-12-29", { o: 1 }, { w: 21, o: 5 }]),
    resort("b", ["2026-12-29", { o: 3 }, { w: 24, o: 6 }]),
  ];
  const dawn = new Date("2026-12-29T05:00:00+09:00");

  it("is its daytime alone when more forecasts have that, rather than drop the higher one", () => {
    const [day] = snowAhead(today, dawn);
    expect(day.part).toBe("daytime");
    expect(day.byResort.get("a")).toEqual({ low: 5, high: 21 });
    expect(day.from.map((f) => f.source)).toEqual(["w", "o"]);
  });

  it("is whole when the night adds to every forecast", () => {
    const [day] = snowAhead(
      [resort("a", ["2026-12-29", { w: 2, o: 1 }, { w: 21, o: 5 }])],
      dawn,
    );
    expect(day.part).toBe("whole");
    expect(day.byResort.get("a")).toEqual({ low: 6, high: 23 });
  });

  it("stays whole the evening before: tonight's snow must not go unsaid", () => {
    const [day] = snowAhead(today, new Date("2026-12-28T17:00:00+09:00"));
    expect(day.part).toBe("whole");
    expect(day.from.map((f) => f.source)).toEqual(["o"]);
  });

  it("counts what is under way as the card does: the hours still to come", () => {
    const [r] = [resort("a", ["2026-12-29", { o: 21 }, { w: 3, o: 5 }])];
    r.days[0].overnight.ahead = part(
      { w: 42, o: 12 },
      "2026-12-28T20:00:00+09:00",
      "",
    );
    const [day] = snowAhead([r], new Date("2026-12-28T20:10:00+09:00"));
    expect(day.byResort.get("a")).toEqual({ low: 17, high: 45 });
    expect(day.since).toBe("2026-12-28T20:00:00+09:00");
    expect(snowAhead(today, dawn)[0].since).toBeNull();
  });

  it("leaves out a night that is over: its snow has fallen", () => {
    const [r] = [resort("a", ["2026-12-29", { o: 21 }, { o: 15 }])];
    const at = (t: string) =>
      snowAhead([r], new Date(`2026-12-29T${t}:00+09:00`));
    expect(at("05:59")[0].byResort.get("a")).toEqual({ low: 36, high: 36 });
    expect(at("06:00")[0].byResort.get("a")).toEqual({ low: 15, high: 15 });
    r.days[0].daytime.ahead = part({ o: 9 }, "2026-12-29T10:00:00+09:00", "");
    const [day] = at("10:10");
    expect(day.byResort.get("a")).toEqual({ low: 9, high: 9 });
    expect(day.part).toBe("daytime");
  });

  it("changes only when a night or day begins or ends, not each minute", () => {
    expect(lastTurn(today, dawn)).toBe(Date.parse("2026-12-29T00:00:00+09:00"));
    expect(lastTurn(today, new Date("2026-12-29T06:30:00+09:00"))).toBe(
      Date.parse("2026-12-29T06:00:00+09:00"),
    );
    expect(lastTurn(today, new Date("2026-12-29T16:00:00+09:00"))).toBe(
      Date.parse("2026-12-29T16:00:00+09:00"),
    );
    expect(lastTurn(today, new Date("2026-12-27T00:00:00+09:00"))).toBe(0);
  });
});

describe("where the most snow is", () => {
  const snow = (resortId: string, newSnowCm: number | null, model = false) =>
    ({
      resortId,
      newSnowCm,
      newSnowSource: model
        ? "Open-Meteo model estimate"
        : "Reported by the resort (hakubavalley.com)",
    }) as unknown as ResortSnow;

  it("ranks reports only, as soon as there is one", () => {
    expect(
      mostSnow([snow("a", 90, true), snow("b", 5), snow("c", 12)], null),
    ).toEqual(["c", "b"]);
  });

  it("ranks the model when nobody reports, and names three at most", () => {
    const all = ["a", "b", "c", "d"].map((id, i) => snow(id, 5 + i, true));
    expect(mostSnow(all, null)).toEqual(["d", "c", "b"]);
  });

  it("names nobody for less than a centimetre", () => {
    expect(mostSnow([snow("a", 0), snow("b", 0.4)], null)).toEqual([]);
  });

  it("ranks a coming day by the middle of its range", () => {
    const [day] = snowAhead(
      [
        resort("a", ["2026-12-30", { w: 40, o: 10 }, { w: 0, o: 0 }]),
        resort("b", ["2026-12-30", { w: 30, o: 24 }, { w: 0, o: 0 }]),
      ],
      now,
    );
    expect(mostSnow([], day)).toEqual(["b", "a"]);
  });
});
