import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { LanguageToggle } from "@/components/LanguageToggle";
import { PlaceCard } from "@/components/PlaceCard";
import { ResortCard } from "@/components/ResortCard";
import { SnowSummaryBlock } from "@/components/SnowSummaryBlock";
import type { Resort } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { modelSnow, reportedSnow } from "./fixtures/snow";

const SAMPLE_RESORT = {
  id: "happo-one",
  name: { en: "Hakuba Happo-One Snow Resort", ja: "白馬八方尾根スキー場" },
  region: "hakuba-valley",
  website: "https://www.happo-one.jp/",
  accessPoints: [
    {
      id: "adam-gondola",
      name: { en: "Adam Gondola", ja: "アダムゴンドラ" },
      coord: { lat: 36.701, lng: 137.837 },
    },
  ],
  stats: {
    baseElevationM: 760,
    topElevationM: 1831,
    verticalM: 1071,
    gondolas: 1,
    chairLifts: 21,
    runs: 16,
    longestRunM: 8000,
    totalRunsM: 23000,
    areaHa: 220,
    terrainPct: { beginner: 30, intermediate: 50, advanced: 20 },
    nightSkiing: true,
    dayTicketJpy: 8000,
  },
  hakubaValleyPass: true,
  statsSource: "https://www.happo-one.jp/",
  liveCameras: [],
} as unknown as Resort;

const SAMPLE_SNOW = modelSnow({
  baseDepthCm: 115,
  summitDepthCm: 235,
  newSnowCm: null,
  elevationM: 1840,
});

describe("In-destination UI surfaces (T1–T2)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("renders frozen ResortSnow with labels, source, as-of, and null as —", () => {
    render(
      <I18nProvider>
        <SnowSummaryBlock snow={SAMPLE_SNOW} isOpen={true} />
      </I18nProvider>,
    );
    expect(screen.getByText("235 cm")).toBeInTheDocument();
    expect(screen.getByText("115 cm")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("-7°C")).toBeInTheDocument();
    expect(screen.getByText(/1840 m/)).toBeInTheDocument();
    expect(
      screen.getByText(/^Depth: Open-Meteo model estimate/),
    ).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
  });

  // Sanosaka and Cortina, 2026-12-22: "0 cm" on its own reads as a snowless open resort
  it("says Closed right beside the depth, and leaves the number alone", () => {
    const { container } = render(
      <I18nProvider>
        <SnowSummaryBlock
          snow={reportedSnow({ reportedDepthCm: 0, reportedDepthAt: null })}
          isOpen={false}
        />
      </I18nProvider>,
    );
    const depth = container.querySelector("[data-snow-depth]");
    expect(depth?.textContent).toBe("Reported depth: 0 cmClosed");
  });

  it("says every model number is an estimate and the temperature a forecast", () => {
    const { container } = render(
      <I18nProvider>
        <SnowSummaryBlock snow={modelSnow()} />
      </I18nProvider>,
    );
    const text = container.textContent;
    expect(text).toContain("Summit depth (model est.): 299 cm");
    expect(text).toContain("Base depth (model est.): 41 cm");
    expect(text).toContain("New snow 24 h (model est.): 46 cm");
    expect(text).toContain("Forecast temp (1837 m): -7°C");
    expect(text).toContain("Temp: Weathernews forecast");
  });

  it("shows a reported depth with its place and time, never as base or summit", () => {
    const { container } = render(
      <I18nProvider>
        <SnowSummaryBlock snow={reportedSnow()} />
      </I18nProvider>,
    );
    const text = container.textContent;
    expect(text).toContain("Reported depth (Kurobishi): 70 cm");
    expect(text).toContain("Reported by the resort (hakubavalley.com)");
    expect(text).toContain("06:05");
    expect(text).not.toMatch(/Summit depth|Base depth/);
  });

  it("shows — and no source time when no depth is known", () => {
    const { container } = render(
      <I18nProvider>
        <SnowSummaryBlock
          snow={modelSnow({
            baseDepthCm: null,
            summitDepthCm: null,
            newSnowCm: null,
            temperatureC: null,
            depthSource: null,
            source: "No depth data",
          })}
        />
      </I18nProvider>,
    );
    expect(screen.getAllByText("—")).toHaveLength(4);
    expect(container.textContent).not.toMatch(/\b0 cm|\b0°C/);
    expect(container.querySelector("[data-snow-as-of]")).toBeNull();
  });

  it("renders ResortCard with lift count, base/summit elevation, vertical drop from catalog stats", () => {
    render(
      <I18nProvider>
        <ResortCard
          name={SAMPLE_RESORT.name}
          website={SAMPLE_RESORT.website}
          stats={SAMPLE_RESORT.stats}
          summary={
            {
              totalRunKm: 0,
              runKmByColour: [],
              // OpenSkiMap counts one chair lift fewer than the catalogue
              liftsByType: [
                { liftType: "gondola", count: 1 },
                { liftType: "chair_lift", count: 20 },
              ],
            } as unknown as ComponentProps<typeof ResortCard>["summary"]
          }
          failed={false}
          snow={SAMPLE_SNOW}
          full
          onClose={() => {}}
        />
      </I18nProvider>,
    );
    expect(
      screen.getByText("22 (1 Gondola, 21 Chair lifts)"),
    ).toBeInTheDocument();
    expect(screen.getByText("760 m")).toBeInTheDocument();
    expect(screen.getByText("1831 m")).toBeInTheDocument();
    expect(screen.getByText(/1071 m/)).toBeInTheDocument();
  });

  it("enriches PlaceCard with lifts, elevation, vertical, and snow when place is a resort", () => {
    render(
      <I18nProvider>
        <PlaceCard
          place={{
            id: "happo-one",
            name: SAMPLE_RESORT.name.en,
            kind: "resort",
            coord: { lat: 36.701, lng: 137.837 },
          }}
          resort={SAMPLE_RESORT}
          snow={SAMPLE_SNOW}
          isOpen={true}
          onDirections={() => {}}
          onStart={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("22")).toBeInTheDocument();
    expect(screen.getByText("760 m")).toBeInTheDocument();
    expect(screen.getByText("1831 m")).toBeInTheDocument();
    expect(screen.getByText(/1071 m/)).toBeInTheDocument();
    expect(screen.getByText("235 cm")).toBeInTheDocument();
  });

  it("toggles EN ⇄ 日本語 and persists choice to localStorage", () => {
    render(
      <I18nProvider>
        <LanguageToggle />
        <SnowSummaryBlock snow={SAMPLE_SNOW} isOpen={true} />
      </I18nProvider>,
    );
    expect(screen.getByText("Open")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "日本語" }));
    expect(screen.getByText("営業中")).toBeInTheDocument();
    expect(window.localStorage.getItem("hakuba:locale")).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
  });
});
