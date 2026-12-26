import { describe, expect, it } from "vitest";
import type { Resort, ResortSnow } from "@/lib/api";
import { cardFacts, VALLEY } from "@/lib/share/facts";
import { FORMATS, type Format, shareCard } from "@/lib/share/layout";
import { readText, withText, wordsOf } from "@/lib/share/png-text";

const PAGE = "Reported by the resort (hakubavalley.com)";
const MODEL = "Open-Meteo model estimate";
const NOW = new Date("2026-12-27T08:30:00+09:00");

const resort = (id: string, en: string) =>
  ({ id, name: { en, ja: en } }) as Resort;
const RESORTS = [
  resort("happo-one", "Hakuba Happo-One Snow Resort"),
  resort("goryu", "ABLE Hakuba GORYU"),
  resort("cortina", "Hakuba Cortina Snow Resort"),
];
const report = (resortId: string, over: Partial<ResortSnow> = {}) =>
  ({
    resortId,
    newSnowCm: 10,
    newSnowSource: PAGE,
    newSnowAsOf: "2026-12-27T07:30:00+09:00",
    reportedDepthCm: 110,
    summitDepthCm: null,
    source: PAGE,
    asOf: "2026-12-27T07:30:00+09:00",
    lifts: {
      open: 9,
      total: 19,
      source: PAGE,
      asOf: "2026-12-27T07:30:00+09:00",
    },
    ...over,
  }) as ResortSnow;
const facts = (area: string, snow: ResortSnow[]) => {
  const f = cardFacts(area, RESORTS, snow, NOW);
  if (!f) throw new Error("no such card");
  return f;
};

describe("a resort's card", () => {
  it("says the reported numbers with their source and time", () => {
    const f = facts("happo-one", [
      report("goryu", { newSnowCm: 99 }),
      report("happo-one"),
    ]);
    expect(f.title).toBe("Happo-One");
    expect(f.date).toBe("Sun 27 Dec 2026");
    expect(f.newSnow).toMatchObject({
      value: "10",
      unit: "cm",
      where: null,
      source: "hakubavalley.com · 27 Dec 07:30 JST",
    });
    expect(f.depth.value).toBe("110");
    expect(f.lifts.value).toBe("9/19");
  });

  it("shows — for a model's new snow and depth, never the estimate", () => {
    const f = facts("happo-one", [
      report("happo-one", {
        newSnowCm: 7.4,
        newSnowSource: MODEL,
        reportedDepthCm: null,
        summitDepthCm: 88,
        source: MODEL,
        lifts: null,
      }),
    ]);
    for (const fact of [f.newSnow, f.depth, f.lifts])
      expect(fact).toMatchObject({
        value: "—",
        unit: "",
        source: "Not reported",
      });
  });

  it("shows — for a source it doesn't know, and a reported 0 as 0", () => {
    const unknown = report("goryu", { newSnowSource: "Somebody" });
    expect(facts("goryu", [unknown]).newSnow.value).toBe("—");
    expect(
      facts("goryu", [report("goryu", { newSnowCm: 0 })]).newSnow.value,
    ).toBe("0");
  });

  it("is all — for a resort without a record, and none for an unknown one", () => {
    expect(facts("goryu", []).depth.value).toBe("—");
    expect(cardFacts("niseko", RESORTS, [], NOW)).toBeNull();
  });
});

describe("the valley's card", () => {
  it("names the resort with the most reported snow and leaves the model's out", () => {
    const f = facts(VALLEY, [
      report("happo-one", { newSnowCm: 40, newSnowSource: MODEL }),
      report("goryu", { newSnowCm: 15, reportedDepthCm: 80 }),
      report("cortina", {
        newSnowCm: 15,
        reportedDepthCm: 30,
        newSnowAsOf: "2026-12-26T21:08:00+09:00",
        lifts: null,
      }),
    ]);
    expect(f.newSnow).toMatchObject({
      value: "15",
      where: "GORYU & Cortina",
      source: "hakubavalley.com · 26 Dec 21:08–27 Dec 07:30 JST",
    });
    expect(f.depth).toMatchObject({ value: "110", where: "Happo-One" });
    expect(f.lifts).toMatchObject({ value: "18/38", where: "2 of 3 resorts" });
  });
});

describe("the text in the file", () => {
  // the smallest PNG: signature, IHDR, IDAT, IEND
  const PNG = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    ),
    (c) => c.charCodeAt(0),
  );

  it("is read back as written, — and · included", () => {
    expect(readText(PNG)).toBeNull();
    expect(readText(withText(PNG, "New snow today\n— · 雪"))).toBe(
      "New snow today\n— · 雪",
    );
  });

  it("has every number, source and time of the drawing, and the app's address", () => {
    const f = facts("happo-one", [report("happo-one")]);
    for (const format of Object.keys(FORMATS) as Format[]) {
      const words = wordsOf(shareCard(f, format, "data:,"));
      expect(words).toEqual(
        expect.arrayContaining([
          f.title,
          f.date,
          f.newSnow.value,
          f.depth.value,
          f.lifts.value,
          f.newSnow.source,
          "jp-ski-map.vercel.app",
        ]),
      );
    }
  });
});
