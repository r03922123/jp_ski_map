import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageToggle } from "@/components/LanguageToggle";
import { PlaceCard } from "@/components/PlaceCard";
import { ResortCard, ResortStatus } from "@/components/ResortCard";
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
    // "Open" is only said by day
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-12T10:00:00+09:00"));
    window.localStorage.clear();
  });
  afterEach(() => void vi.useRealTimers());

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

  // SPEC-web-app v1.38 rule 7: the searched resort's card is one line; the rest is on its page
  const placeCard = (over: Partial<ComponentProps<typeof PlaceCard>> = {}) => (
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
        {...over}
      />
    </I18nProvider>
  );
  const line = (c: HTMLElement) =>
    c.querySelector("[data-place-card-resort]")?.textContent;

  it("a resort's place card: status, one depth and the summit's temperature, no tables", () => {
    const onDetails = vi.fn();
    const { container } = render(placeCard({ onDetails }));
    // the model's number says so; the resort card shows the same depth
    expect(line(container)).toContain("235 cm Summit depth · est.");
    expect(line(container)).toContain("−7° Summit");
    expect(line(container)).toContain("Open");
    expect(container.textContent).not.toMatch(
      /Lifts|Vertical|elevation|Base depth|New snow|JST/,
    );
    fireEvent.click(screen.getByRole("button", { name: /Full report/ }));
    expect(onDetails).toHaveBeenCalledOnce();
  });

  it("a reported depth is not called an estimate, and 0 cm stands beside Closed", () => {
    const { container } = render(
      placeCard({
        snow: reportedSnow({ reportedDepthCm: 0, reportedDepthAt: null }),
        isOpen: false,
      }),
    );
    expect(line(container)).toContain("0 cm Snow depth");
    expect(line(container)).toContain("Closed");
    expect(line(container)).not.toContain("est.");
  });

  it("an unknown depth and temperature are left out, never 0", () => {
    const { container } = render(
      placeCard({
        snow: modelSnow({
          baseDepthCm: null,
          summitDepthCm: null,
          temperatureC: null,
          depthSource: null,
        }),
      }),
    );
    expect(line(container)).not.toMatch(/cm|°/);
  });

  // SPEC-web-app v1.53
  it("a hotel's place card leads to Google Maps; a resort's or a stop's does not", () => {
    const hotel = {
      id: "osm:node/6312753047",
      name: "Hotel Hakuba",
      kind: "lodging",
      coord: { lat: 36.69711, lng: 137.85393 },
    } as const;
    const { container, rerender } = render(
      placeCard({ place: hotel, resort: null }),
    );
    const row = () => container.querySelector("[data-google-maps]");
    expect(row()?.querySelectorAll("a")).toHaveLength(2);
    expect(row()).not.toHaveClass("max-md:hidden");
    // as the start its card stays on the map: a phone has no third row for it
    rerender(placeCard({ place: hotel, resort: null, onStart: undefined }));
    expect(row()).toHaveClass("max-md:hidden");
    rerender(placeCard({ place: { ...hotel, kind: "stop" }, resort: null }));
    expect(row()).toBeNull();
    rerender(placeCard());
    expect(row()).toBeNull();
  });

  it("toggles EN ⇄ 日本語 and persists choice to localStorage", () => {
    render(
      <I18nProvider>
        <LanguageToggle />
        <ResortStatus isOpen lifts={null} />
      </I18nProvider>,
    );
    expect(screen.getByText("Open")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "日本語" }));
    expect(screen.getByText("営業中")).toBeInTheDocument();
    expect(window.localStorage.getItem("hakuba:locale")).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
  });
});
