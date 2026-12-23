import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectionLegend } from "@/components/ProjectionLegend";
import type { HourForecast, ResortWeather } from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";

const AT = "2026-12-23T08:00:00+09:00";
const snow = [
  {
    resortId: "happo-one",
    newSnowCm: null,
    newSnowSource: "Open-Meteo model estimate",
    newSnowAsOf: AT,
    lifts: null,
  },
] as unknown as ResortSnow[];
const hour = (at: string, altitudeDeg: number): HourForecast => ({
  at,
  tempC: null,
  snowCm: null,
  windMs: null,
  weatherCode: null,
  sun: { azimuthDeg: 134, altitudeDeg },
});

function legend(shown: "air" | "snow" | "lifts" | "buses" | "sun", at = 0) {
  render(
    <ProjectionLegend
      shown={shown}
      snow={snow}
      weather={[
        { weatherCode: 400, windSpeedMs: 4, windDirDeg: 300 } as ResortWeather,
      ]}
      weatherAt={AT}
      // UTC, as another server might write it: the card shows Hakuba's clock
      hours={[hour("2026-12-22T23:00:00Z", 13.6), hour(AT, -4)]}
      hour={at}
      onHour={vi.fn()}
      hoursSource="Weathernews forecast"
      hoursAsOf={AT}
      onClose={vi.fn()}
    />,
  );
  return screen.getByRole("region");
}

describe("the table's legend (SPEC-hakuba-table T3)", () => {
  it("labels a model's new snow as an estimate, and has a colour for no data", () => {
    const card = legend("snow");
    expect(card).toHaveTextContent("Model estimate");
    expect(card).toHaveTextContent("—");
  });

  it("names no source for lifts nobody reported", () => {
    const card = legend("lifts");
    expect(card).toHaveTextContent("No report");
    expect(card).not.toHaveTextContent("hakubavalley.com");
  });

  it("says that the weather is a forecast, and whose", () => {
    const card = legend("air");
    expect(card).toHaveTextContent("snow · Wind 4 m/s");
    expect(card).toHaveTextContent("forecast for this hour");
    expect(card).toHaveTextContent("Weathernews");
  });

  it("says that the lights are not buses", () => {
    expect(legend("buses")).toHaveTextContent("not where a bus is now");
  });

  it("gives the sun the API sent for the hour, in Hakuba time", () => {
    const card = legend("sun");
    expect(card).toHaveTextContent("08:00");
    expect(card).toHaveTextContent("Sun 14° up in the south-east");
    // no weather code: no weather, and no source for one
    expect(card).not.toHaveTextContent("Weathernews");
  });

  it("says when the sun is down", () => {
    expect(legend("sun", 1)).toHaveTextContent("Sun below the horizon");
  });
});
