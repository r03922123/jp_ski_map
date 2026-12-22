import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { LanguageToggle } from "@/components/LanguageToggle";
import { PlaceCard } from "@/components/PlaceCard";
import { ResortCard } from "@/components/ResortCard";
import { SnowSummaryBlock } from "@/components/SnowSummaryBlock";
import type { Resort } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import type { ResortSnow } from "@/lib/snow-contract";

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

const SAMPLE_SNOW: ResortSnow = {
  resortId: "happo-one",
  baseDepthCm: 115,
  summitDepthCm: 235,
  newSnowCm: null,
  temperatureC: -7,
  elevationM: 1831,
  source: "Open-Meteo model",
  asOf: "2026-12-22T06:00:00+09:00",
};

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
    expect(screen.getByText(/1831 m/)).toBeInTheDocument();
    expect(screen.getByText(/Open-Meteo model/)).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
  });

  it("renders ResortCard with lift count, base/summit elevation, vertical drop from catalog stats", () => {
    render(
      <I18nProvider>
        <ResortCard
          name={SAMPLE_RESORT.name}
          website={SAMPLE_RESORT.website}
          stats={SAMPLE_RESORT.stats}
          summary={null}
          failed={false}
          snow={SAMPLE_SNOW}
          onClose={() => {}}
        />
      </I18nProvider>,
    );
    expect(screen.getByText(/22 \(/)).toBeInTheDocument();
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
