import { describe, expect, it } from "vitest";
import type { ResortReport } from "@/lib/api";
import {
  canSki,
  depthText,
  frameOf,
  japanDots,
  japanIdOf,
  prefecturesIn,
  runsOpenOf,
} from "@/lib/japan";
import { japanSnow, niseko, unlisted } from "./japan-fixture";

const report = (
  ...spots: [ResortReport["spots"][number]["status"], number | null][]
): ResortReport => ({
  resortId: "x",
  spots: spots.map(([status, depthCm], i) => ({
    spotId: `${i}`,
    status,
    depthCm,
  })),
});

describe("what a resort reports", () => {
  it("combines multiple areas honestly, and is unknown when none says", () => {
    expect(runsOpenOf(report(["open", 200], ["open", 270]))).toBe("open");
    expect(runsOpenOf(report(["open", 200], ["mostly_open", 180]))).toBe(
      "mostly_open",
    );
    expect(runsOpenOf(report(["partly_open", 150], ["open", 270]))).toBe(
      "partly_open",
    );
    expect(runsOpenOf(report(["closed", 0], ["open", 270]))).toBe(
      "partly_open",
    );
    expect(runsOpenOf(report(["open", 270], [null, null]))).toBe("partly_open");
    expect(runsOpenOf(report(["closed", 0], ["partly_open", 50]))).toBe(
      "partly_open",
    );
    expect(runsOpenOf(report(["closed", 0], [null, null]))).toBeNull();
    expect(runsOpenOf(report(["closed", 0], ["closed", 0]))).toBe("closed");
    expect(runsOpenOf(report(["closed", 0], ["before_opening", null]))).toBe(
      "closed",
    );
    expect(
      runsOpenOf(report(["before_opening", null], ["before_opening", null])),
    ).toBe("before_opening");
    expect(runsOpenOf(report([null, 50]))).toBeNull();
    expect(runsOpenOf(undefined)).toBeNull();
    expect(
      ["mostly_open", "before_opening"].map((s) => canSki(s as never)),
    ).toEqual([true, false]);
    expect(canSki(null)).toBeNull();
  });

  it("gives its depths as a span; no report is never 0", () => {
    expect(depthText(report(["open", 270], ["open", 150]))).toBe("150–270");
    expect(depthText(report(["open", 0], ["open", null]))).toBe("0");
    expect(depthText(report(["open", null]))).toBeNull();
  });
});

describe("the dots", () => {
  it("say open, closed or unknown, with a depth only where one is reported", () => {
    const [a, b] = japanDots([niseko, unlisted], japanSnow, "ja");
    expect(a.properties).toEqual({
      id: "jp:niseko-united",
      name: "ニセコユナイテッド",
      depth: "150–270 cm",
      ski: "yes",
      lifts: 26,
    });
    expect(b.properties).toMatchObject({ depth: "", ski: "unknown", lifts: 0 });
    expect(japanIdOf(a.properties.id)).toBe("niseko-united");
    expect(japanIdOf("happo-one")).toBeNull();
  });
});

describe("the runs and lifts to load", () => {
  const bbox = { south: 42.8, west: 140.6, north: 42.9, east: 140.8 };
  it("are those of the prefectures with a resort in view, once lines are drawn", () => {
    const all = [niseko, unlisted];
    expect(prefecturesIn(all, { bbox, zoom: 11 })).toEqual(["JP-01"]);
    expect(prefecturesIn(all, { bbox, zoom: 9.9 })).toEqual([]);
    expect(prefecturesIn(all, null)).toEqual([]);
    const away = { ...bbox, west: 141, east: 142 };
    expect(prefecturesIn(all, { bbox: away, zoom: 11 })).toEqual([]);
  });

  it("asks nothing for a resort of which nothing is mapped, which still has a frame", () => {
    const at = { south: 35, west: 136, north: 36, east: 137 };
    expect(prefecturesIn([unlisted], { bbox: at, zoom: 12 })).toEqual([]);
    const [[w, s], [e, n]] = frameOf(unlisted);
    expect(w < 136.02 && e > 136.02 && s < 35.48 && n > 35.48).toBe(true);
  });
});
