import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { WeatherOverlay } from "@/components/map/WeatherOverlay";
import type { Resort, ResortSnow, WeatherSnapshot } from "@/lib/api";
import { snowQualityLabel, weatherKindOf } from "@/lib/weather-ui";
import { modelSnow, reportedSnow } from "./fixtures/snow";

vi.mock("react-map-gl/maplibre", () => ({
  Source: ({
    id,
    data,
    children,
  }: {
    id: string;
    data?: unknown;
    children?: ReactNode;
  }) => (
    <div data-source={id} data-data={JSON.stringify(data)}>
      {children}
    </div>
  ),
  Layer: ({ id, type }: { id: string; type: string }) => (
    <i data-layer={id} data-type={type} />
  ),
}));

const RESORTS = [
  {
    id: "happo-one",
    accessPoints: [{ coord: { lat: 36.7, lng: 137.83 } }],
  },
] as unknown as Resort[];

const WEATHER: WeatherSnapshot = {
  asOf: "2026-12-02T10:00:00+09:00",
  radar: null,
  resorts: [
    {
      resortId: "happo-one",
      asOf: "2026-12-02T10:00:00+09:00",
      isOpen: true,
      statusText: "一部滑走可",
      snowDepthCm: 113,
      snowQuality: "パウダースノー",
      headline: null,
      summitTempC: -4,
      baseTempC: 4,
      windSpeedMs: 2,
      windDirDeg: 270,
      snowfallNext24HCm: 5,
      weatherCode: 100,
    },
  ],
};

describe("WeatherOverlay & weather-ui", () => {
  // all eleven codes of Weathernews' short-range forecast table
  it.each([
    [100, "clear"],
    [200, "cloudy"],
    [300, "rain"],
    [400, "snow"],
    [430, "snow"],
    [500, "clear"],
    [550, "clear"],
    [600, "partly-cloudy"],
    [650, "rain"],
    [850, "rain"],
    [950, "snow"],
  ])("reads Weathernews code %i as %s", (code, kind) => {
    expect(weatherKindOf(code)).toBe(kind);
  });

  it("renders nothing when weather is null", () => {
    const { container } = render(
      <WeatherOverlay resorts={RESORTS} weather={null} />,
    );
    expect(container.querySelector("[data-source]")).toBeNull();
  });

  const drawn = (snow: ResortSnow[]) => {
    const { container } = render(
      <WeatherOverlay
        resorts={RESORTS}
        weather={WEATHER}
        snowByResort={new Map(snow.map((s) => [s.resortId, s]))}
      />,
    );
    const data = container.querySelector("[data-source]");
    return data && JSON.parse(data.getAttribute("data-data") ?? "null");
  };

  it("sizes the glow by the reported depth, a real 0 included", () => {
    expect(drawn([reportedSnow()]).features[0].properties.snowDepthCm).toBe(70);
    expect(
      drawn([reportedSnow({ reportedDepthCm: 0 })]).features[0].properties
        .snowDepthCm,
    ).toBe(0);
  });

  it("draws nothing where no depth is known, instead of 0", () => {
    expect(drawn([modelSnow({ summitDepthCm: null })])).toBeNull();
    expect(drawn([])).toBeNull();
  });

  it("renders 2D snow-depth glow layer with English snow quality flags", () => {
    const { container } = render(
      <WeatherOverlay
        resorts={RESORTS}
        weather={WEATHER}
        snowByResort={new Map([["happo-one", modelSnow()]])}
      />,
    );
    const glow = container.querySelector('[data-layer="snow-depth-glow"]');
    expect(glow?.getAttribute("data-type")).toBe("circle");
  });

  it("maps Japanese snow quality to English", () => {
    expect(snowQualityLabel("パウダースノー")).toBe("Powder");
    expect(snowQualityLabel("新雪")).toBe("Fresh");
    expect(snowQualityLabel("圧雪")).toBe("Groomed");
    expect(snowQualityLabel(null)).toBeNull();
  });
});
