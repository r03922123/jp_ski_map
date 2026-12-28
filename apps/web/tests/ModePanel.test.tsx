import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ModePanel, type ModePanelProps } from "@/components/ModePanel";
import type { Resort, Route } from "@/lib/api";

const happo: Resort = {
  id: "happo-one",
  name: { en: "Hakuba Happo-One Snow Resort", ja: "白馬八方尾根スキー場" },
  region: "hakuba-valley",
  website: "https://www.happo-one.jp/en/",
  accessPoints: [
    {
      id: "happo-one-adam-gondola",
      name: { en: "Adam Gondola", ja: "八方ゴンドラ「アダム」" },
      coord: { lat: 36.70179, lng: 137.83683 },
      coordSource: "osm",
    },
  ],
  stats: {
    baseElevationM: 760,
    topElevationM: 1831,
    verticalM: 1071,
    gondolas: 1,
    chairLifts: 22,
    runs: 16,
    longestRunM: 8000,
    totalRunsM: 23300,
    areaHa: 220,
    terrainPct: { beginner: 30, intermediate: 50, advanced: 20 },
    nightSkiing: null,
    dayTicketJpy: null,
  },
  hakubaValleyPass: true,
  statsSource: "test",
  liveCameras: [],
};

function route(overrides: Partial<Route> = {}): Route {
  return {
    mode: "walk",
    durationS: 172,
    distanceM: 837,
    geometry: { type: "LineString", coordinates: [] },
    steps: [
      {
        instruction: "Walk south.",
        distanceM: 20,
        durationS: 9,
        maneuver: "depart",
        streetNames: [],
        shapeRange: [0, 0],
      },
    ],
    isEstimate: true,
    ...overrides,
  };
}

function renderPanel(overrides: Partial<ModePanelProps> = {}) {
  const props: ModePanelProps = {
    mode: "walk",
    onModeChange: vi.fn(),
    resorts: [happo],
    selectedResortId: "happo-one",
    onSelectResort: vi.fn(),
    hasOrigin: true,
    route: { status: "success", data: route() },
    ...overrides,
  };
  render(<ModePanel {...props} />);
  return props;
}

function stubCoarse(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: matches && query === "(pointer: coarse)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("ModePanel", () => {
  // resilience: a failed /api/rank fell back to the plain picker without a word
  it("says why the plain picker stands in when the ranking failed", () => {
    renderPanel({ rankingFailed: true });
    expect(screen.getByRole("alert").textContent).toMatch(
      /Couldn't rank resorts right now/,
    );
    expect(screen.getByLabelText("Resort")).toBeTruthy();
  });

  // known C2: with no chosen time, the arrival counted from page load and never moved on
  it('moves "Arrive ~" on while the screen stays open', () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      vi.setSystemTime(new Date("2027-01-15T07:50:00+09:00"));
      renderPanel({
        route: {
          status: "success",
          data: route({ mode: "walk", durationS: 10 * 60 }),
        },
      });
      expect(screen.getByText("Arrive ~ 08:00")).toBeTruthy();

      act(() => vi.advanceTimersByTime(5 * 60_000));
      expect(screen.getByText("Arrive ~ 08:05")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // a mouse click drops a pin, whose card has Start here (BC-A1)
  it("asks for a starting point before anything else", () => {
    renderPanel({ hasOrigin: false, route: { status: "idle" } });

    expect(
      screen.getByText(
        /type a place above, or click the map, to set your starting point/i,
      ),
    ).toBeInTheDocument();
  });

  // cluster A / BC-A1: on touch a tap no longer sets the start; a long-press does
  it("on a phone, the hint says long-press the map", () => {
    stubCoarse(true);
    renderPanel({ hasOrigin: false, route: { status: "idle" } });
    expect(
      screen.getByText(/type a place above, or long-press the map/i),
    ).toBeInTheDocument();
    stubCoarse(false);
  });

  it("shows the ETA labelled as an estimate with distance", () => {
    renderPanel();

    expect(document.querySelector("[data-sheet-answer]")).toHaveTextContent(
      "ETA ~ 3 min · 837 m",
    );
  });

  it("lists the turn-by-turn steps once the route option is opened", () => {
    renderPanel();
    expect(screen.queryByText("Walk south.")).toBeNull();

    fireEvent.click(
      within(screen.getByRole("list", { name: "Route options" })).getByRole(
        "button",
      ),
    );
    expect(screen.getByText("Walk south.")).toBeInTheDocument();
  });

  it("switches mode when the Walk tab is chosen", () => {
    const props = renderPanel({
      mode: "bus",
      busPanel: <div>Bus options</div>,
    });

    fireEvent.click(screen.getByRole("tab", { name: /walk/i }));

    expect(props.onModeChange).toHaveBeenCalledWith("walk");
  });

  // a11y review: an unnamed tablist, and each tab read its emoji ("pedestrian Walk")
  it("the mode tabs are a named tablist of Bus and Walk, read as their word and time", () => {
    renderPanel({ durations: { walk: 686 } });
    const tabs = within(screen.getByRole("tablist", { name: "Travel mode" }));
    expect(tabs.getAllByRole("tab")).toHaveLength(2);
    for (const name of ["Bus", "Walk 11 min"])
      expect(tabs.getByRole("tab", { name })).toBeInTheDocument();
  });

  it("keeps the bus tab disabled until bus data exists", () => {
    renderPanel();

    expect(screen.getByRole("tab", { name: /bus/i })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("selects a resort from the picker", () => {
    const props = renderPanel({
      selectedResortId: null,
      route: { status: "idle" },
    });

    fireEvent.change(screen.getByLabelText(/resort/i), {
      target: { value: "happo-one" },
    });

    expect(props.onSelectResort).toHaveBeenCalledWith("happo-one");
  });

  it("explains when no route exists", () => {
    renderPanel({ route: { status: "error", error: "no_route" } });

    expect(screen.getByRole("alert")).toHaveTextContent(/no route found/i);
  });

  it("warns about walks longer than 45 minutes", () => {
    renderPanel({
      mode: "walk",
      route: {
        status: "success",
        data: route({ mode: "walk", durationS: 50 * 60 }),
      },
    });

    expect(screen.getByText(/long walk/i)).toBeInTheDocument();
  });

  it("goes from a long walk to the buses with one tap", () => {
    const onModeChange = vi.fn();
    renderPanel({
      mode: "walk",
      onModeChange,
      busPanel: <div>Bus options</div>,
      route: {
        status: "success",
        data: route({ mode: "walk", durationS: 50 * 60 }),
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "See buses" }));
    expect(onModeChange).toHaveBeenCalledWith("bus");
  });

  // v1.26: the answer first, as in Google's route preview (owner's screenshot)
  const before = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("Walk shows the ETA before the resort picker", () => {
    renderPanel({
      mode: "walk",
      route: { status: "success", data: route({ mode: "walk" }) },
    });
    expect(
      before(screen.getByText(/ETA/), screen.getByLabelText("Resort")),
    ).toBe(true);
  });

  it("Walk shows the ETA before the trip list", () => {
    renderPanel({
      rankingPanel: <div>Ranked resorts</div>,
      placeStrip: <div>Trip list</div>,
    });
    expect(before(screen.getByText(/ETA/), screen.getByText("Trip list"))).toBe(
      true,
    );
  });

  it("Bus shows its options before the trip list", () => {
    renderPanel({
      mode: "bus",
      busPanel: <div>Bus options</div>,
      placeStrip: <div>Trip list</div>,
    });
    expect(
      before(screen.getByText("Bus options"), screen.getByText("Trip list")),
    ).toBe(true);
  });

  // trip-card e2e (v1.18): with stops the list is what the user is editing, so it leads
  it("with stops the trip list stays above the ETA", () => {
    renderPanel({
      rankingPanel: <div>Ranked resorts</div>,
      placeStrip: <div>Trip list</div>,
      tripFirst: true,
    });
    expect(before(screen.getByText("Trip list"), screen.getByText(/ETA/))).toBe(
      true,
    );
  });
});
