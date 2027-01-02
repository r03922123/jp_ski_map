import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runColor } from "@/components/map/SkiLinesLayer";
import { ResortCard } from "@/components/ResortCard";
import type {
  ElevationProfile,
  Resort,
  ResortSkiDays,
  ResortWeather,
} from "@/lib/api";
import type { ResortSummary } from "@/lib/ski-stats";
import { modelSnow, reportedSnow } from "./fixtures/snow";

// SPEC-ski-runs v1.4: OpenSkiMap's ski-area panel, from the resort's own lines
const summary: ResortSummary = {
  verticalM: 1080,
  lowM: 749,
  highM: 1829,
  runKmByColour: [
    { label: "Easy", colour: runColor("easy"), km: 12.34 },
    { label: "Intermediate", colour: runColor("intermediate"), km: 14 },
    { label: "Advanced", colour: runColor("advanced"), km: 5.06 },
  ],
  totalRunKm: 31.4,
  liftsByType: [
    { liftType: "gondola", count: 1 },
    { liftType: "chair_lift", count: 21 },
  ],
};
const props = {
  name: { en: "Hakuba Happo-One Snow Resort", ja: "白馬八方尾根スキー場" },
  website: "https://www.happo-one.jp/en/",
  onClose: () => {},
};
const value = (label: string) =>
  screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

describe("ResortCard", () => {
  // the numbers in the fixtures are from 12 January 2026, 07:00
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-12T07:30:00+09:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the resort's vertical, runs and lifts, and its website", () => {
    render(<ResortCard {...props} full summary={summary} failed={false} />);
    expect(
      screen.getByRole("group", { name: "Hakuba Happo-One Snow Resort" }),
    ).toBeInTheDocument();
    expect(screen.getByText("白馬八方尾根スキー場")).toBeInTheDocument();
    expect(value("Vertical")).toBe("1080 m (749–1829 m)");
    expect(value("Downhill runs")).toContain("31.4 km");
    expect(value("Total lifts on the mountain")).toBe(
      "1 Gondola, 21 Chair lifts",
    );
    expect(screen.getByRole("link", { name: /happo-one\.jp/ })).toHaveAttribute(
      "href",
      "https://www.happo-one.jp/en/",
    );
    expect(
      screen.getByText("Measured from OpenSkiMap's runs and lifts"),
    ).toBeInTheDocument();
  });

  it("gives screen readers the split by difficulty the bar shows", () => {
    render(<ResortCard {...props} full summary={summary} failed={false} />);
    expect(
      screen.getByText("Easy 12.3 km, Intermediate 14.0 km, Advanced 5.1 km"),
    ).toHaveClass("sr-only");
  });

  it("says so while the lines load, and when they could not", () => {
    const { rerender } = render(
      <ResortCard {...props} full summary={null} failed={false} />,
    );
    expect(screen.getByText("Loading runs and lifts…")).toBeInTheDocument();
    rerender(<ResortCard {...props} full summary={null} failed />);
    expect(
      screen.getByText("Couldn't load the runs and lifts."),
    ).toBeInTheDocument();
  });

  it("closes with ✕", () => {
    const onClose = vi.fn();
    render(
      <ResortCard {...props} onClose={onClose} summary={null} failed={false} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  const at = "2026-01-12T07:00:00+09:00";
  const profile: ElevationProfile = {
    resortId: "happo-one",
    shape: "terrain",
    source: "Terrain Tiles (SRTM)",
    points: [
      { distanceM: 0, elevationM: 780 },
      { distanceM: 1700, elevationM: 1200 },
      { distanceM: 3400, elevationM: 1830 },
    ],
    ridges: [[700, 900, 1500]],
    lifts: [
      {
        id: "adam",
        name: "八方ゴンドラリフト「アダム」, Gondola Adam",
        liftType: "gondola",
        baseElevationM: 770,
        topElevationM: 1391,
      },
    ],
  };
  const weather = {
    resortId: "happo-one",
    asOf: at,
    isOpen: true,
    baseTempC: -2.4,
    surface: "powder",
    surfaceSource: "Reported (SURF&SNOW)",
    surfaceReport: {
      text: "乾雪",
      source: "Reported (SURF&SNOW)",
      asOf: null,
      fetchedAt: at,
    },
  } as ResortWeather;
  const segment = (snowCm: number | null, source: string | null) => ({
    start: "2026-01-11T16:00:00+09:00",
    end: "2026-01-12T06:00:00+09:00",
    snowCm,
    summitMinC: -9,
    summitMaxC: -4,
    source,
    asOf: source && at,
    estimates: source && snowCm !== null ? [{ source, snowCm, asOf: at }] : [],
  });
  const skiDays: ResortSkiDays = {
    resortId: "happo-one",
    hoursSource: "Weathernews forecast",
    hoursAsOf: at,
    hours: [
      {
        at,
        tempC: -0.2,
        snowCm: null,
        windMs: 16.4,
        weatherCode: 400,
        sun: { azimuthDeg: 180, altitudeDeg: 30 },
      },
    ],
    days: [
      {
        date: "2026-01-12",
        overnight: segment(14, "Open-Meteo model estimate"),
        daytime: segment(null, null),
        windMaxMs: 16.4,
        flags: ["strong_wind"],
      },
    ],
  };
  const page = (over: Partial<Parameters<typeof ResortCard>[0]> = {}) =>
    render(
      <ResortCard
        {...props}
        summary={summary}
        failed={false}
        snow={reportedSnow({
          lifts: {
            open: 3,
            total: 19,
            asOf: at,
            source: "Reported by the resort (hakubavalley.com)",
          },
        })}
        weather={weather}
        profile={profile}
        skiDays={skiDays}
        full
        {...over}
      />,
    ).container;
  const text = (root: ParentNode, selector: string) =>
    root.querySelector(selector)?.textContent;

  it("moves the forecast independently of the reported pins and labels off-scale or missing levels", () => {
    const root = page({
      skiDays: {
        ...skiDays,
        profileForecast: {
          source: "Open-Meteo model estimate",
          asOf: at,
          hours: [900, 1500, 2100, null, 0].map((freezingM, i) => ({
            at: new Date(Date.parse(at) + i * 3600000).toISOString(),
            freezingM,
            rainLikely: i === 1,
          })),
        },
      },
    });
    const slider = screen.getByRole("slider", { name: /level forecast/ });
    const pick = (value: number) =>
      fireEvent.change(slider, { target: { value } });
    const y = () =>
      root.querySelector("[data-freezing-line]")?.getAttribute("y1");
    const first = y();
    expect(first).toBeDefined();
    expect(text(root, "[data-freezing-profile]")).toContain(
      "Open-Meteo · 07:00",
    );
    expect(text(root, "[data-rain-likely]")).toContain("Rain likely");
    pick(1);
    expect(Number(y())).toBeLessThan(Number(first));
    pick(2);
    expect(y()).toBeUndefined();
    expect(text(root, "[data-freezing-profile]")).toContain(
      "Above the profile",
    );
    pick(3);
    expect(text(root, "[data-freezing-profile]")).toContain("—");
    pick(4);
    expect(text(root, "[data-freezing-profile]")).toContain("0 m");
    expect(text(root, "[data-freezing-profile]")).toContain(
      "Below the profile",
    );
  });

  it("links to the resort’s own trail guide", () => {
    const root = page({ resortId: "happo-one" });
    expect(root.querySelector("[data-trail-map]")).toHaveAttribute(
      "href",
      "https://www.happo-one.jp/en/gelande/",
    );
  });

  it("leads with the depth its map label shows and the summit's temperature, each over its own source", () => {
    const root = page({ full: false, onDirections: () => {} });
    expect(text(root, "[data-snow-depth]")).toBe(
      "Snow depth · Kurobishi70cmUpdated · hakubavalley.com · 06:05",
    );
    // nobody reported today: the model's figure, marked where it stands
    expect(text(root, "[data-snow-new=model]")).toBe(
      "New snow, 24 h46 cmest.Model estimate · Open-Meteo · 07:00",
    );
    expect(text(root, "[data-snow-temp]")).toBe(
      "Summit−7°Forecast · Weathernews · 07:00",
    );
    expect(text(root, "[data-resort-status]")).toBe("Partly open");
    expect(root.querySelector("[data-elevation-profile]")).not.toBeNull();
    // the half sheet stops at the slope
    expect(root.querySelector("[data-lift-status]")).toBeNull();
  });

  it("shows today's reported new snow with the depth's own source and time, and forecasts apart from it", () => {
    const report = "Reported by the resort (hakubavalley.com)";
    const root = page({
      snow: reportedSnow({
        newSnowCm: 10,
        newSnowSource: report,
        newSnowAsOf: "2026-01-12T06:05:00+09:00",
      }),
    });
    expect(text(root, "[data-snow-new=reported]")).toBe(
      "New snow today10 cmUpdated · hakubavalley.com · 06:05",
    );
    expect(text(root, "[data-ski-day] h3")).toMatch(/^Snowfall forecast, /);
    const zero = page({
      snow: reportedSnow({ newSnowCm: 0, newSnowSource: report }),
    });
    expect(text(zero, "[data-snow-new=reported]")).toContain("0 cm");
    const none = page({ snow: reportedSnow({ newSnowCm: null }) });
    expect(text(none, "[data-snow-new=none]")).toBe("New snow—");
  });

  it("names a model's depth as the summit's, and shows — with no depth at all", () => {
    const model = page({ full: false, snow: modelSnow() });
    expect(text(model, "[data-snow-depth]")).toBe(
      "Summit depth299cmModel estimate · Open-Meteo · 07:00",
    );
    const none = page({
      full: false,
      snow: modelSnow({
        summitDepthCm: null,
        depthSource: null,
        source: "No depth data",
      }),
    });
    expect(text(none, "[data-snow-depth]")).toBe("Snow depth—");
  });

  it("pins each number to its height, the reported one by its place's name", () => {
    const root = page();
    expect(text(root, "[data-slope-pin=depth]")).toBe(
      "70 cmKurobishi · Reported",
    );
    expect(text(root, "[data-slope-pin=summit]")).toBe("−7°Summit 1829 m");
    expect(text(root, "[data-slope-pin=lift]")).toBe("1391 mGondola Adam");
    expect(text(root, "[data-slope-pin=base]")).toBe("−2°Base 749 m");
    // nobody publishes Kurobishi's height: dashed, and said in words
    expect(
      root
        .querySelector("[data-slope-pin=depth] line")
        ?.getAttribute("stroke-dasharray"),
    ).toBe("3 3");
    expect(root.textContent).toContain(
      "The height of Kurobishi isn't published",
    );
  });

  it.each([
    { resort: "Iwatake", open: 3, total: 10, gondolas: 1, chairLifts: 8 },
    { resort: "Jigatake", open: 4, total: 6, gondolas: 0, chairLifts: 4 },
  ])("uses the daily lift total throughout the $resort card", ({
    resort,
    open,
    total,
    gondolas,
    chairLifts,
  }) => {
    const root = page({
      name: { en: resort, ja: resort },
      stats: { gondolas, chairLifts } as Resort["stats"],
      snow: reportedSnow({
        lifts: {
          open,
          total,
          asOf: at,
          source: "Reported by the resort (hakubavalley.com)",
        },
      }),
    });
    expect(text(root, "[data-lift-status] h3")).toBe(
      `Lifts running${open} / ${total}`,
    );
    expect(text(root, "[data-resort-lifts]")).toBe(String(total));
    const source = root.querySelector(
      "[data-lift-status] [data-source-kind=reported]",
    );
    expect(source).toHaveTextContent("hakubavalley.com");
    expect(source?.querySelector("time")).toHaveAttribute("datetime", at);
  });

  it("counts lifts, with yellow for some, and says when there is no report", () => {
    const some = page();
    expect(text(some, "[data-lift-status=some] h3")).toBe(
      "Lifts running3 / 19",
    );
    expect(text(some, "[data-lift-status]")).toContain(
      "Of the 19 lifts in the resort's daily status.",
    );
    expect(some.querySelectorAll("[data-lift-status] .bg-partly")).toHaveLength(
      3,
    );
    // the mountain's total is another number: never the denominator of what runs
    const stats = { gondolas: 1, chairLifts: 22 } as Resort["stats"];
    const none = page({ snow: modelSnow(), stats });
    expect(text(none, "[data-lift-status=unknown] h3")).toBe("Lifts running—");
    expect(text(none, "[data-lift-status]")).not.toContain("23");
    expect(text(none, "[data-resort-lifts]")).toContain("23 (1 Gondola");
    expect(text(none, "[data-lift-status=unknown]")).toContain("—");
    expect(text(none, "[data-lift-status=unknown]")).toContain(
      "No report today",
    );
  });

  it("shows the ski day's two parts, — for the unknown one, its flags and the surface", () => {
    const root = page();
    expect(text(root, "[data-ski-day-segment=overnight]")).toBe(
      "Overnight14 cm16:00–06:00",
    );
    expect(text(root, "[data-ski-day-segment=daytime]")).toContain("—");
    expect(text(root, "[data-ski-day-flag=strong_wind]")).toBe("Strong wind");
    expect(text(root, "[data-condition-chip]")).toBe("Powder");
    expect(text(root, "[data-surface-report]")).toContain("乾雪");
    expect(text(root, "[data-surface-report] [data-source-kind]")).toBe(
      "Checked · SURF&SNOW · 07:00",
    );
    expect(text(root, "[data-hour-strip] li")).toBe("07:000°—16 m/s");
  });

  it("once the night is under way gives the hours still to come, and all of it apart", () => {
    const overnight = {
      ...segment(21.1, "Open-Meteo model estimate"),
      ahead: {
        start: "2026-01-11T20:00:00+09:00",
        estimates: [
          { source: "Weathernews forecast", snowCm: 41.9, asOf: at },
          { source: "Open-Meteo model estimate", snowCm: 15, asOf: at },
        ],
      },
    };
    const root = page({
      skiDays: { ...skiDays, days: [{ ...skiDays.days[0], overnight }] },
    });
    expect(text(root, "[data-ski-day-segment=overnight]")).toBe(
      "Overnight15–42 cm20:00–06:00",
    );
    const lines = (kind: string) =>
      [...root.querySelectorAll(`[data-ski-day-${kind}=overnight]`)].map(
        (e) => e.textContent,
      );
    expect(lines("estimate")).toEqual([
      expect.stringMatching(/^Overnight 42 cm:Forecast · Weathernews/),
      expect.stringMatching(/^Overnight 15 cm:Model estimate · Open-Meteo/),
    ]);
    expect(lines("all")).toEqual([
      expect.stringMatching(
        /^Overnight, all of 16:00–06:00 21 cm:Model estimate · Open-Meteo/,
      ),
    ]);
  });

  it("gives a part from the lowest forecast to the highest, and says which says what", () => {
    const daytime = {
      ...segment(30, "Weathernews forecast"),
      estimates: [
        { source: "Weathernews forecast", snowCm: 30, asOf: at },
        { source: "Open-Meteo model estimate", snowCm: 13, asOf: at },
      ],
    };
    const root = page({
      skiDays: { ...skiDays, days: [{ ...skiDays.days[0], daytime }] },
    });
    expect(text(root, "[data-ski-day-segment=daytime]")).toContain("13–30 cm");
    const said = [
      ...root.querySelectorAll("[data-ski-day-estimate=daytime]"),
    ].map((e) => e.textContent);
    expect(said).toEqual([
      expect.stringMatching(/^Daytime 30 cm:Forecast · Weathernews/),
      expect.stringMatching(/^Daytime 13 cm:Model estimate · Open-Meteo/),
    ]);
  });

  it("makes no chip without a report, and draws two points without terrain", () => {
    const root = page({
      weather: { ...weather, surface: null, surfaceReport: null },
      profile: null,
      snow: null,
    });
    expect(root.querySelector("[data-surface-report]")).toBeNull();
    expect(root.querySelector("[data-condition-chip]")).toBeNull();
    expect(
      root.querySelector("[data-elevation-profile=straight]"),
    ).not.toBeNull();
    expect(root.textContent).not.toMatch(/\b0 ?cm/);
  });

  it("calls a base temperature a model's when Open-Meteo gave it", () => {
    const root = page({
      snow: reportedSnow({ temperatureSource: "Open-Meteo forecast" }),
    });
    const base = [...root.querySelectorAll("[data-source-kind]")].find((e) =>
      e.parentElement?.textContent?.startsWith("Base:"),
    );
    expect(base).toHaveTextContent("Model estimate · Open-Meteo");
    expect(base).not.toHaveTextContent("Weathernews");
  });

  it("isn't open in green while the resort counts no lift running", () => {
    const lifts = (open: number) =>
      reportedSnow({
        lifts: {
          open,
          total: 19,
          asOf: at,
          source: "Reported by the resort (hakubavalley.com)",
        },
      });
    const status = (open: number) =>
      text(page({ snow: lifts(open) }), "[data-resort-status]");
    expect([status(0), status(3), status(19)]).toEqual([
      "No lifts running",
      "Partly open",
      "Open",
    ]);
  });

  it("isn't open in green after the lifts' day", () => {
    const statusAt = (time: string) => {
      vi.setSystemTime(new Date(`2026-01-12T${time}:00+09:00`));
      return text(page({ snow: modelSnow() }), "[data-resort-status]");
    };
    expect(["05:59", "06:00", "16:59", "17:00"].map(statusAt)).toEqual([
      "In season",
      "Open",
      "Open",
      "In season",
    ]);
  });

  it("shows the original words and check time even without a forecast", () => {
    const root = page({
      skiDays: null,
      weather: {
        ...weather,
        surfaceSource: "Reported (Japan Ski Guide)",
        surfaceReport: {
          text: "Dry Snow",
          source: "Reported (Japan Ski Guide)",
          asOf: null,
          fetchedAt: at,
        },
      },
    });
    expect(text(root, "[data-condition-chip]")).toBe("Powder");
    expect(text(root, "[data-surface-report]")).toContain("Dry Snow");
    expect(text(root, "[data-surface-report] [data-source-kind]")).toBe(
      "Checked · Japan Ski Guide · 07:00",
    );
  });

  it("shows unmapped original words with the report's own time and no chip", () => {
    const root = page({
      weather: {
        ...weather,
        surface: null,
        surfaceReport: {
          text: "硬め",
          source: "Reported (SURF&SNOW)",
          asOf: "2026-01-12T06:42:00+09:00",
          fetchedAt: at,
        },
      },
    });
    expect(root.querySelector("[data-condition-chip]")).toBeNull();
    expect(text(root, "[data-surface-report]")).toContain("硬め");
    expect(text(root, "[data-surface-report] [data-source-kind]")).toBe(
      "Updated · SURF&SNOW · 06:42",
    );
  });

  it("opens to the full page and back", () => {
    const onFullChange = vi.fn();
    page({ full: false, onFullChange });
    fireEvent.click(screen.getByRole("button", { name: "Full report" }));
    expect(onFullChange).toHaveBeenCalledWith(true);
  });
});

it("shows current adult tickets with evidence and a separate purchase destination", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-31T08:00:00+09:00"));
    render(
      <ResortCard
        {...props}
        resortId="happo-one"
        summary={summary}
        failed={false}
      />,
    );
    expect(screen.getByText(/Adult day.*9,800/)).toBeInTheDocument();
    expect(screen.getByText(/Official rates/).closest("a")).toHaveAttribute(
      "href",
      "https://www.happo-one.jp/ticket/",
    );
    expect(screen.getByText(/Buy tickets/).closest("a")).toHaveAttribute(
      "href",
      "https://www.happo-one.jp/ticket/onlineticket",
    );
  } finally {
    vi.useRealTimers();
  }
});
