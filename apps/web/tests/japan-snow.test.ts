import { describe, expect, it } from "vitest";
import type { JapanForecast } from "@/lib/api";
import {
  openLight,
  pastEstimates,
  snowRecord,
  weatherRecord,
} from "@/lib/japan-snow";
import { japanForecast, japanSnow, niseko, unlisted } from "./japan-fixture";

describe("a resort outside the valley in Hakuba's records (SPEC-japan-resorts)", () => {
  it("has the lowest area's depth as reported, and new snow as an estimate", () => {
    const s = snowRecord(niseko, japanSnow, japanForecast);
    expect(s).toMatchObject({
      resortId: "jp:niseko-united",
      reportedDepthCm: 150,
      depthSource: "reported",
      source: "Reported depth (Weathernews)",
      newSnowCm: 17.3,
      newSnowSource: "Open-Meteo model estimate",
      temperatureC: -13,
      temperatureSource: "Weathernews forecast",
      lifts: null, // nobody counts them
    });
  });

  it("says nothing nobody said", () => {
    expect(snowRecord(unlisted, japanSnow, undefined)).toMatchObject({
      reportedDepthCm: null,
      depthSource: null,
      newSnowCm: null,
      temperatureC: null,
    });
    expect(weatherRecord(unlisted, japanSnow, undefined)).toBeNull();
    expect(openLight(undefined)).toBe("unknown");
    expect(pastEstimates(undefined)).toBeNull();
  });

  it("gives the base's temperature only from the forecast the summit's is from", () => {
    expect(weatherRecord(niseko, japanSnow, japanForecast)).toMatchObject({
      isOpen: true,
      summitTempC: -13,
      baseTempC: -8,
      windSpeedMs: 5,
      windDirDeg: 270,
    });
    const other = {
      ...japanForecast,
      hoursSource: "Open-Meteo model estimate",
    } as JapanForecast;
    expect(weatherRecord(niseko, japanSnow, other)).toMatchObject({
      baseTempC: null,
      windDirDeg: null,
    });
  });

  it("lights a resort's lifts by how much of it is open", () => {
    const light = (status: string) =>
      openLight({
        resortId: "x",
        spots: [{ spotId: "1", status, depthCm: null }],
      } as never);
    expect(
      ["open", "mostly_open", "partly_open", "closed", "before_opening"].map(
        light,
      ),
    ).toEqual(["all", "some", "some", "none", "none"]);
    expect(openLight(japanSnow.resorts[0])).toBe("some");
    expect(
      openLight({
        resortId: "niseko-united",
        spots: [
          { spotId: "31603", status: "open", depthCm: 150 },
          { spotId: "31605", status: "open", depthCm: 270 },
        ],
      }),
    ).toBe("all");
  });
});
