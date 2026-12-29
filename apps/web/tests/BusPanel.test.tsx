import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  BusPanel,
  type BusPanelProps,
  rideStopRows,
} from "@/components/BusPanel";
import type { BusOption, BusResult, PlaceBusResult, Resort } from "@/lib/api";
import fixture from "../e2e/fixtures/bus-options-2026-03-20.json";
import placeFixture from "../e2e/fixtures/bus-to-place-2026-03-20.json";

const resorts = [
  { id: "hakuba47", name: { en: "Hakuba47 Mountain Resort", ja: "" } },
  { id: "iwatake", name: { en: "Hakuba Iwatake Mountain Resort", ja: "" } },
  {
    id: "kashimayari",
    name: { en: "Kashimayari Ski Resort Family Park", ja: "" },
  },
] as unknown as Resort[];

function renderPanel(overrides: Partial<BusPanelProps> = {}) {
  const props: BusPanelProps = {
    resorts,
    result: { status: "success", data: fixture as BusResult },
    night: { status: "idle" },
    showNight: false,
    onShowNightChange: vi.fn(),
    freeOnly: false,
    onFreeOnlyChange: vi.fn(),
    departAt: "2026-03-20T08:00",
    onDepartAtChange: vi.fn(),
    selected: null,
    onSelect: vi.fn(),
    ...overrides,
  };
  render(<BusPanel {...props} />);
  return props;
}

describe("BusPanel", () => {
  describe("the bold time on the left of a row", () => {
    const row = (minutes: number, over: Partial<BusOption> = {}) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      onTestFinished(() => void vi.useRealTimers());
      const data = structuredClone(fixture) as BusResult;
      const option = Object.assign(data.resorts[0].options[0], over);
      data.resorts[0].options = [option];
      vi.setSystemTime(Date.parse(option.departsAt) - minutes * 60_000);
      renderPanel({ result: { status: "success", data } });
      const button = screen
        .getAllByRole("button")
        .find((b) => b.hasAttribute("aria-pressed"));
      return {
        button,
        bold: button?.querySelector(".font-bold")?.textContent,
      };
    };

    it("counts down to a timed bus", () => {
      expect(row(6).bold).toBe("in 6 min");
    });

    it("fades a bus that has left", () => {
      const { button, bold } = row(-3);
      expect(bold).toBe("Left");
      expect(button).toHaveClass("opacity-40");
    });

    it("never counts down to another stop's departure", () => {
      const { button, bold } = row(6, { timed: false });
      expect(bold).toBe("—");
      expect(button).toHaveTextContent(/stop times not published/i);
      expect(button).not.toHaveTextContent("in 6 min");
    });

    it("offline, gives the saved clock time and says it is saved", () => {
      const online = vi
        .spyOn(navigator, "onLine", "get")
        .mockReturnValue(false);
      onTestFinished(() => online.mockRestore());
      expect(row(6).bold).toMatch(/^(≈)?\d\d:\d\dcached$/);
    });
  });

  it("lists each resort with its next departures", () => {
    renderPanel();

    const card = screen.getByRole("region", {
      name: "Hakuba47 Mountain Resort",
    });
    expect(within(card).getByText("08:11 → 08:39")).toBeInTheDocument();
    expect(
      within(card).getAllByText(/Hakuba Happo Bus Terminal/).length,
    ).toBeGreaterThan(0);
  });

  it("shows walk and boarding stop for an option", () => {
    renderPanel();

    const card = screen.getByRole("region", {
      name: "Hakuba47 Mountain Resort",
    });
    expect(
      within(card).getAllByText(/walk <1 min · Board /).length,
    ).toBeGreaterThan(0);
  });

  it("selects an option", () => {
    const props = renderPanel();

    const card = screen.getByRole("region", {
      name: "Hakuba47 Mountain Resort",
    });
    fireEvent.click(within(card).getAllByRole("button")[0]);

    expect(props.onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        resortId: "hakuba47",
        boardStopId: "stop-happo-bus-terminal",
      }),
    );
  });

  it("shows the journey timeline under the selected option", () => {
    const option = (fixture as BusResult).resorts.find(
      (r) => r.resortId === "hakuba47",
    )?.options[0];
    if (!option) throw new Error("fixture has no Hakuba47 option");
    renderPanel({ selected: option });

    const journey = screen.getByRole("list", { name: "Journey" });
    expect(screen.getByText("Leave by").parentElement).toHaveTextContent(
      "08:11",
    );
    expect(journey).toHaveTextContent(/Board 08:11/);
    expect(journey).toHaveTextContent(/Line V2 · 3 stops · 28 min/);
    expect(journey).toHaveTextContent(/Arrive 08:39/);
  });

  // v1.36: the route number (V1, V2…) as the operator prints it, and its source timetable
  it("numbers each option by its route and links its official timetable", () => {
    const option = (fixture as BusResult).resorts.find(
      (r) => r.resortId === "hakuba47",
    )?.options[0];
    if (!option) throw new Error("fixture has no Hakuba47 option");
    renderPanel({ selected: option });

    const card = screen.getByRole("region", {
      name: "Hakuba47 Mountain Resort",
    });
    expect(within(card).getAllByText("V2").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /V2 timetable/ })).toHaveAttribute(
      "href",
      "https://www.hakubavalley.com/cms/wp-content/uploads/2026/03/TimetableV2.jpg",
    );
  });

  it("says when the timetable is a PDF", () => {
    const data = structuredClone(fixture as BusResult);
    const option = data.resorts[0].options[0];
    option.sourceUrl =
      "https://example.test/2025-2026-Shuttle-Bus-Timetable.pdf";
    renderPanel({ result: { status: "success", data }, selected: option });

    expect(
      screen.getByRole("link", { name: "V2 timetable (PDF)" }),
    ).toBeInTheDocument();
  });

  // F/G publish only the first stop's time; road-time estimates fill the rest (v1.4)
  it("marks road-time estimates as estimated, in the row and the journey", () => {
    const data = structuredClone(fixture as BusResult);
    const option = data.resorts.find((r) => r.resortId === "hakuba47")
      ?.options[0];
    if (!option) throw new Error("fixture has no Hakuba47 option");
    option.walkS = 181;
    option.departureTimeSource = "estimated";
    option.arrivalTimeSource = "estimated";
    renderPanel({ result: { status: "success", data }, selected: option });

    const card = screen.getByRole("region", {
      name: "Hakuba47 Mountain Resort",
    });
    expect(within(card).getByText("≈08:07")).toBeVisible();
    expect(within(card).getByText("≈08:11 → ≈08:39")).toBeInTheDocument();
    const journey = screen.getByRole("list", { name: "Journey" });
    expect(journey).toHaveTextContent(/Walk 4 min/);
    expect(journey).toHaveTextContent(/Board ≈08:11/);
    expect(journey).toHaveTextContent(/Arrive ≈08:39/);
    expect(journey).toHaveTextContent(/≈ estimated from road time/);
  });

  it("shows no timetable link when the operator's page no longer has it", () => {
    const data = structuredClone(fixture as BusResult);
    for (const r of data.resorts) for (const o of r.options) o.sourceUrl = null;
    renderPanel({
      result: { status: "success", data },
      selected: data.resorts[0].options[0],
    });

    expect(screen.getByRole("list", { name: "Journey" })).toBeInTheDocument();
    expect(screen.queryByText(/V2 timetable/)).not.toBeInTheDocument();
  });

  // v1.9 (cluster F): a choice shows its answer. The chosen option's journey and Start
  // come into view in the sheet (phones) or panel instead of staying below the fold
  it("brings the chosen option's journey and Start into view", () => {
    const option = (fixture as BusResult).resorts.find(
      (r) => r.resortId === "hakuba47",
    )?.options[0];
    if (!option) throw new Error("fixture has no Hakuba47 option");
    const spy = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = spy;
    try {
      renderPanel({ selected: option, onStart: vi.fn() });
      expect(spy).toHaveBeenCalledWith({ block: "nearest" });
      const [trip, last] = spy.mock.contexts.slice(-2) as HTMLElement[];
      expect(trip).toContainElement(
        screen.getByRole("list", { name: "Journey" }),
      );
      // Start last, so a trip taller than the sheet still ends with Start on screen
      expect(last).toBe(
        screen.getByRole("button", { name: "Start bus journey" }),
      );
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  // traced on a phone: Start appears only once the walk to the stop is known, after the
  // journey has scrolled into view, and landed just below the screen
  it("brings Start into view too when it arrives after the journey", () => {
    const option = (fixture as BusResult).resorts.find(
      (r) => r.resortId === "hakuba47",
    )?.options[0];
    if (!option) throw new Error("fixture has no Hakuba47 option");
    const spy = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = spy;
    try {
      const props: BusPanelProps = {
        resorts,
        result: { status: "success", data: fixture as BusResult },
        night: { status: "idle" },
        showNight: false,
        onShowNightChange: vi.fn(),
        freeOnly: false,
        onFreeOnlyChange: vi.fn(),
        departAt: "2026-03-20T08:00",
        onDepartAtChange: vi.fn(),
        selected: option,
        onSelect: vi.fn(),
      };
      const view = render(<BusPanel {...props} />);
      spy.mockClear();
      view.rerender(<BusPanel {...props} onStart={vi.fn()} />);
      expect(spy).toHaveBeenCalledWith({ block: "nearest" });
      expect(spy.mock.contexts.at(-1)).toContainElement(
        screen.getByRole("button", { name: "Start bus journey" }),
      );
      // the walk route refetching (Start gone, then back) doesn't jump the list again
      spy.mockClear();
      view.rerender(<BusPanel {...props} />);
      view.rerender(<BusPanel {...props} onStart={vi.fn()} />);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("lists every stop of the ride, in order, with its time", () => {
    const option = (fixture as BusResult).resorts.find(
      (r) => r.resortId === "hakuba47",
    )?.options[0];
    if (!option) throw new Error("fixture has no Hakuba47 option");
    renderPanel({ selected: option });

    const stops = within(
      screen.getByRole("list", { name: "Journey" }),
    ).getByRole("list", { name: "Bus stops" });
    const rows = within(stops).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Hakuba Happo Bus Terminal08:11",
      "Happo Nakiyama Slope08:16",
      "Echoland (Spicy)08:24",
      "Hakuba 47 Winter Sports Park08:39",
    ]);
  });

  it("always shows the source and the may-change notice", () => {
    renderPanel();

    expect(
      screen.getByRole("link", { name: /hakuba valley shuttle/i }),
    ).toHaveAttribute(
      "href",
      "https://www.hakubavalley.com/en/access_en/shuttlebus_en/",
    );
    expect(screen.getByText(/may change without notice/i)).toBeInTheDocument();
  });

  it("says when stop times are not published", () => {
    const untimed = structuredClone(fixture) as BusResult;
    const option = untimed.resorts[0].options[0];
    option.timed = false;
    option.arrivesAt = null;
    option.firstStopName = "Hotel Oak Forest";
    renderPanel({ result: { status: "success", data: untimed } });

    expect(
      screen.getAllByText(/stop times not published/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/departs Hotel Oak Forest/i).length,
    ).toBeGreaterThan(0);
  });

  it("explains out-of-season dates", () => {
    renderPanel({
      result: {
        status: "success",
        data: {
          status: "no_service",
          nextServiceDate: null,
          basis: "expected",
          newerSourcePending: false,
          resorts: [],
        },
      },
    });

    expect(
      screen.getByText(/no shuttle service on this date/i),
    ).toBeInTheDocument();
  });

  it("explains timetables that still await review", () => {
    renderPanel({
      result: {
        status: "success",
        data: {
          status: "awaiting_review",
          nextServiceDate: null,
          basis: "published",
          newerSourcePending: false,
          resorts: [],
        },
      },
    });

    expect(screen.getByText(/awaiting review/i)).toBeInTheDocument();
  });

  it("toggles the night bus", () => {
    const props = renderPanel();

    fireEvent.click(screen.getByLabelText(/night bus/i));

    expect(props.onShowNightChange).toHaveBeenCalledWith(true);
  });

  // SPEC-web-app v1.13 rule 5: a resort in the To box narrows the list
  it("lists only the resort in the To box", () => {
    renderPanel({ onlyResortId: "hakuba47" });

    expect(
      screen.getByRole("region", { name: "Hakuba47 Mountain Resort" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", {
        name: "Kashimayari Ski Resort Family Park",
      }),
    ).toBeNull();
  });

  it("says so when the resort in the To box has no bus left", () => {
    onHakubaDay("2026-03-20");
    const props = renderPanel({ onlyResortId: "a-resort-with-no-bus" });

    expect(
      screen.getByText("No more shuttles to this resort after this time."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Check tomorrow 08:00" }),
    );
    expect(props.onDepartAtChange).toHaveBeenCalledWith("2026-03-21T08:00");
  });
});

// Line V (the Hakuba Valley Line) is the paid day line; the API drops it before it caps
// the options, so the panel shows what the server sent
describe("BusPanel free shuttles only", () => {
  const data = fixture as BusResult;
  const tick = () =>
    fireEvent.click(screen.getByLabelText("Free shuttles only"));

  it("asks for free shuttles only", () => {
    const props = renderPanel();
    expect(screen.getByLabelText("Free shuttles only")).not.toBeChecked();

    tick();

    expect(props.onFreeOnlyChange).toHaveBeenCalledWith(true);
  });

  it("lists the server's answer as it came", () => {
    renderPanel({ freeOnly: true });

    expect(screen.getByLabelText("Free shuttles only")).toBeChecked();
    expect(
      screen.getByRole("region", { name: "Hakuba47 Mountain Resort" }),
    ).toBeInTheDocument();
  });

  it("is off while the Night bus list is shown, which it doesn't filter", () => {
    renderPanel({ showNight: true });
    expect(screen.getByLabelText("Free shuttles only")).toBeDisabled();
  });

  it("says so when the server has no free shuttle", () => {
    renderPanel({
      freeOnly: true,
      result: { status: "success", data: { ...data, resorts: [] } },
    });

    expect(
      screen.getByText("No free shuttles after this time today."),
    ).toBeInTheDocument();
  });

  it("says so when the chosen resort has no free shuttle", () => {
    renderPanel({
      freeOnly: true,
      onlyResortId: "hakuba47",
      result: {
        status: "success",
        data: {
          ...data,
          resorts: data.resorts.filter((r) => r.resortId !== "hakuba47"),
        },
      },
    });

    expect(
      screen.getByText("No free shuttles to this resort after this time."),
    ).toBeInTheDocument();
  });

  it("says so when no free shuttle goes to a place", () => {
    renderPanel({
      freeOnly: true,
      place: {
        name: "JR Hakuba Station",
        result: {
          status: "success",
          data: { ...(placeFixture as PlaceBusResult), options: [] },
        },
        onClear: vi.fn(),
      },
    });

    expect(
      screen.getByText("No free shuttle to this place after this time."),
    ).toBeInTheDocument();
  });
});

function onHakubaDay(day: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.setSystemTime(new Date(`${day}T12:00:00+09:00`));
}

describe("BusPanel season copy", () => {
  const base: BusResult = {
    status: "ok",
    nextServiceDate: null,
    basis: "published",
    basedOnSeason: "2025-26",
    newerSourcePending: false,
    resorts: (fixture as BusResult).resorts,
  };

  it("says published times are scheduled, without an Expected badge", () => {
    renderPanel({ result: { status: "success", data: base } });

    expect(screen.getByText(/scheduled times/i)).toBeInTheDocument();
    expect(screen.queryByText("Expected")).not.toBeInTheDocument();
  });

  it("labels projected times as Expected and explains why", () => {
    renderPanel({
      result: { status: "success", data: { ...base, basis: "expected" } },
    });

    expect(screen.getByText("Expected")).toBeInTheDocument();
    expect(
      screen.getByText(/based on last season's timetable/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/check before you go/i)).toBeInTheDocument();
  });

  it("folds a newer published timetable into the Expected notice", () => {
    renderPanel({
      result: {
        status: "success",
        data: { ...base, basis: "expected", newerSourcePending: true },
      },
    });

    expect(screen.getByText("Expected")).toBeInTheDocument();
    expect(screen.getByText(/newer timetable is out/i)).toBeInTheDocument();
    expect(screen.queryByText(/hasn't published/i)).not.toBeInTheDocument();
  });

  it("says when no departures are left today, not that there is no service", () => {
    renderPanel({
      result: {
        status: "success",
        data: { ...base, basis: "expected", resorts: [] },
      },
    });

    expect(
      screen.getByText(/no more departures after this time/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no shuttle service/i)).not.toBeInTheDocument();
    expect(screen.getByText("Expected")).toBeInTheDocument();
  });

  it("labels projected night departures too", () => {
    renderPanel({
      showNight: true,
      night: {
        status: "success",
        data: {
          basis: "expected",
          basedOnSeason: "2025-26",
          newerSourcePending: false,
          departures: [
            {
              routeId: "vn",
              adultJpy: 800,
              freeWithPass: true,
              boardStopId: "stop-happo-bus-terminal",
              boardStopName: "Hakuba Happo Bus Terminal",
              walkS: 120,
              departsAt: "2027-01-20T17:08:00+09:00",
              towards: "JR Hakuba Station",
            },
          ],
        },
      },
    });

    expect(screen.getByText("17:08")).toBeInTheDocument();
    expect(screen.getByText(/Adult ¥800/)).toBeVisible();
    expect(screen.getByText("Expected")).toBeInTheDocument();
  });

  it("names the next service day without a year and offers a one-tap jump", () => {
    onHakubaDay("2026-12-12");
    const onDepartAtChange = vi.fn();
    renderPanel({
      onDepartAtChange,
      result: {
        status: "success",
        data: {
          ...base,
          status: "no_service",
          nextServiceDate: "2026-12-13",
          resorts: [],
        },
      },
    });

    expect(screen.getByText(/next from Dec 13/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "See Dec 13 schedule" }),
    );
    expect(onDepartAtChange).toHaveBeenCalledWith("2026-12-13T08:00");
  });

  it("starts at today and hides tomorrow on the last evening of service", () => {
    onHakubaDay("2027-03-31");
    renderPanel({
      departAt: "2027-03-31T20:00",
      seasonSpan: { start: "2026-12-12", end: "2027-03-31" },
      result: { status: "success", data: { ...base, resorts: [] } },
    });
    expect(screen.getByLabelText("Leave after")).toHaveAttribute(
      "min",
      "2027-03-31T00:00",
    );
    expect(screen.getByText(/No more departures/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check tomorrow 08:00" }),
    ).toBeNull();
  });

  it("offers Check tomorrow 08:00 when no more departures remain today", () => {
    onHakubaDay("2026-12-12");
    const onDepartAtChange = vi.fn();
    renderPanel({
      departAt: "2026-12-12T20:00",
      onDepartAtChange,
      result: {
        status: "success",
        data: {
          ...base,
          resorts: [],
        },
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Check tomorrow 08:00" }),
    );
    expect(onDepartAtChange).toHaveBeenCalledWith("2026-12-13T08:00");
  });

  it.each([
    ["ok", base],
    ["expected", { ...base, basis: "expected" as const }],
    [
      "pending",
      { ...base, basis: "expected" as const, newerSourcePending: true },
    ],
    [
      "no_service",
      {
        ...base,
        status: "no_service" as const,
        nextServiceDate: "2026-12-13",
        resorts: [],
      },
    ],
    [
      "awaiting_review",
      { ...base, status: "awaiting_review" as const, resorts: [] },
    ],
  ])("never shows a four-digit year (%s)", (_name, data) => {
    renderPanel({ result: { status: "success", data } });

    expect(document.body.textContent).not.toMatch(/\b20\d\d\b/);
  });
});

describe("Journey stop list (long rides, loops)", () => {
  function renderOption(resortId: string) {
    const option = (fixture as BusResult).resorts.find(
      (r) => r.resortId === resortId,
    )?.options[0];
    if (!option) throw new Error(`fixture has no ${resortId} option`);
    render(
      <BusPanel
        resorts={[]}
        result={{ status: "success", data: fixture as BusResult }}
        night={{ status: "idle" }}
        showNight={false}
        onShowNightChange={vi.fn()}
        freeOnly={false}
        onFreeOnlyChange={vi.fn()}
        departAt="2026-03-20T08:00"
        onDepartAtChange={vi.fn()}
        selected={option}
        onSelect={vi.fn()}
      />,
    );
    return within(screen.getByRole("list", { name: "Journey" })).getByRole(
      "list",
      { name: "Bus stops" },
    );
  }

  it("lists all 8 stops of a long ride, in order, none marked passed", () => {
    const rows = within(renderOption("cortina")).getAllByRole("listitem");
    expect(rows).toHaveLength(8);
    expect(
      rows.map((r) => r.querySelector("[data-stop-name]")?.textContent),
    ).toEqual([
      "Hakuba Happo Bus Terminal",
      "JR Hakuba Station",
      "Hakuba Iwatake Snow Field",
      "Ochikura Jizo-mae",
      "Tsugaike Mountain Resort (Gondola)",
      "Hakuba Norikura Onsen Snow Resort",
      "Satomi",
      "Hakuba Cortina Snow Resort",
    ]);
    expect(rows[1]).toHaveTextContent("time not published");
    expect(rows.map((r) => r.dataset.state)).toEqual(Array(8).fill("upcoming"));
    expect(rows.some((r) => r.hasAttribute("aria-current"))).toBe(false);
    expect(rows.map((r) => r.dataset.role ?? "")).toEqual([
      "board",
      "",
      "",
      "",
      "",
      "",
      "",
      "alight",
    ]);
  });

  it("keeps every stop of a loop line that ends where it started", () => {
    const iwatake = {
      stopId: "stop-iwatake",
      name: "Iwatake",
      coord: null,
      time: "08:00",
    };
    const option = {
      alightStopId: "stop-iwatake",
      rideStops: [
        iwatake,
        { stopId: "a", name: "A", coord: null, time: "08:05" },
        { stopId: "b", name: "B", coord: null, time: "08:15" },
        { ...iwatake, time: "08:25" },
      ],
    } as unknown as Parameters<typeof rideStopRows>[0];
    expect(rideStopRows(option).map((r) => `${r.name} ${r.time}`)).toEqual([
      "Iwatake 08:00",
      "A 08:05",
      "B 08:15",
      "Iwatake 08:25",
    ]);
  });
});

describe("BusPanel shuttles to a place (v1.11)", () => {
  const placeData = placeFixture as PlaceBusResult;
  const [timedRow, untimedRow] = placeData.options as [BusOption, BusOption];

  function renderPlace(
    data: PlaceBusResult = placeData,
    overrides: Partial<BusPanelProps> = {},
  ) {
    const onClear = vi.fn();
    const props = renderPanel({
      place: {
        name: "JR Hakuba Station",
        result: { status: "success", data },
        onClear,
      },
      ...overrides,
    });
    return { props, onClear };
  }

  it("lists the rows without resort headings", () => {
    renderPlace();

    expect(screen.getByText("14:37 → 15:10")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /resort/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Hakuba47 Mountain Resort" }),
    ).not.toBeInTheDocument();
  });

  it("says where to get off and how far the walk is", () => {
    renderPlace();

    expect(
      screen.getAllByText("Get off Hakuba Happo Bus Terminal · walk 5 min")
        .length,
    ).toBeGreaterThan(0);
  });

  it("shows a first-stop-only row by its departure, with a warning", () => {
    renderPlace();

    expect(
      screen.getAllByText(/Departs ABLE Hakuba GORYU ESCAL PLAZA 15:00/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/stop order may vary/i)).toBeInTheDocument();
  });

  it("ends the chosen trip's timeline with the walk to the place", () => {
    renderPlace(placeData, { selected: timedRow });

    const journey = screen.getByRole("list", { name: "Journey" });
    expect(journey).toHaveTextContent(
      /Get off Hakuba Happo Bus Terminal 15:10/,
    );
    expect(journey).toHaveTextContent(
      /Walk 5 min to JR Hakuba Station · arrive 15:15/,
    );
    expect(journey).not.toHaveTextContent("⛷");
  });

  it("gives no arrival for a trip whose times aren't published", () => {
    renderPlace(placeData, { selected: untimedRow });
    expect(screen.queryByText("Leave by")).toBeNull();

    const journey = screen.getByRole("list", { name: "Journey" });
    expect(journey).toHaveTextContent(/Walk 5 min to JR Hakuba Station/);
    expect(journey).not.toHaveTextContent(/arrive/i);
  });

  it("marks only the chosen row when trip numbers repeat", () => {
    const twin = {
      ...timedRow,
      boardStopId: "stop-other",
      trip: timedRow.trip,
    };
    renderPlace(
      { ...placeData, options: [timedRow, twin] },
      { selected: timedRow },
    );

    const pressed = screen
      .getAllByRole("button", { name: /14:37 → 15:10/ })
      .filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
  });

  it("selects a row", () => {
    const { props } = renderPlace();

    fireEvent.click(screen.getByRole("button", { name: /14:37 → 15:10/ }));

    expect(props.onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ trip: timedRow.trip, resortId: null }),
    );
  });

  it("goes back to the resort list from the link", () => {
    const { onClear } = renderPlace();

    fireEvent.click(
      screen.getByRole("button", { name: "Shuttles to resorts" }),
    );

    expect(onClear).toHaveBeenCalled();
  });

  it("says when no direct shuttle is left", () => {
    onHakubaDay("2026-03-20");
    const { props } = renderPlace({ ...placeData, options: [] });

    expect(
      screen.getByText("No direct shuttle to this place after this time."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Check tomorrow 08:00" }),
    );
    expect(props.onDepartAtChange).toHaveBeenCalledWith("2026-03-21T08:00");
  });

  it("explains out-of-season dates here too, and keeps the link", () => {
    renderPlace({
      ...placeData,
      status: "no_service",
      nextServiceDate: "2026-12-13",
      options: [],
    });

    expect(screen.getByText(/next from Dec 13/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Shuttles to resorts" }),
    ).toBeInTheDocument();
  });

  it("shows the night bus instead while that box is ticked", () => {
    renderPlace(placeData, { showNight: true });

    expect(screen.queryByText("14:37 → 15:10")).not.toBeInTheDocument();
  });
});

describe("BusPanel date box (T78)", () => {
  it("offers today to a year ahead, and pulls a far-off typed date back in", () => {
    const props = renderPanel();
    const box = screen.getByLabelText("Leave after");
    const min = box.getAttribute("min") ?? "";
    const max = box.getAttribute("max") ?? "";
    expect(min).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
    expect(max > min).toBe(true);

    fireEvent.change(box, { target: { value: "9999-12-31T23:59" } });
    expect(props.onDepartAtChange).toHaveBeenLastCalledWith(max);
  });

  it("lets the user step month to January before bumping the year, then clamps on blur", () => {
    onHakubaDay("2026-12-12");
    const props = renderPanel();
    const box = screen.getByLabelText("Leave after") as HTMLInputElement;
    const min = box.getAttribute("min") ?? "";

    fireEvent.change(box, { target: { value: "2026-01-15T08:00" } });
    expect(box.value).toBe("2026-01-15T08:00");
    expect(props.onDepartAtChange).not.toHaveBeenCalled();

    fireEvent.blur(box);
    expect(props.onDepartAtChange).toHaveBeenLastCalledWith(min);
  });

  it("constrains Leave after to the official season span when provided", () => {
    onHakubaDay("2026-12-11");
    const props = renderPanel({
      seasonSpan: { start: "2026-12-12", end: "2027-03-31" },
    });
    const box = screen.getByLabelText("Leave after");
    expect(box.getAttribute("min")).toBe("2026-12-12T00:00");
    expect(box.getAttribute("max")).toBe("2027-03-31T23:59");

    fireEvent.change(box, { target: { value: "2027-05-01T08:00" } });
    expect(props.onDepartAtChange).toHaveBeenLastCalledWith("2027-03-31T23:59");
  });
});

describe("BusPanel sort and total time (v1.35)", () => {
  // the option rows are the buttons that can be chosen (aria-pressed)
  const rowTimes = (region: HTMLElement) =>
    within(region)
      .getAllByRole("button", { pressed: false })
      .map((b) => b.textContent?.match(/\d\d:\d\d/)?.[0]);

  it("counts from leaving for the bus, not from the requested start", () => {
    renderPanel();

    const iwatake = screen.getByRole("region", {
      name: "Hakuba Iwatake Mountain Resort",
    });
    // Hakuba Tokyu Hotel: a 615 s walk, then 08:18 to 08:25
    expect(within(iwatake).getByText("17 min total")).toBeInTheDocument();
  });

  it("tags the earliest and the least walking once each, and nothing else", () => {
    renderPanel();
    const tags = (name: string) =>
      within(screen.getByRole("region", { name }))
        .getAllByRole("button", { pressed: false })
        .map(
          (b) => b.textContent?.match(/Earliest|Least walking|Easiest/)?.[0],
        );
    // three buses from the same stop: the walk tells none of them apart
    expect(tags("Hakuba47 Mountain Resort")).toEqual([
      "Earliest",
      undefined,
      undefined,
    ]);
    expect(tags("Kashimayari Ski Resort Family Park")[0]).toBe("Earliest");
  });

  it("warns of a bus the walk hardly leaves time for, in the tag's place", () => {
    const data = structuredClone(fixture) as BusResult;
    const [first] = data.resorts[0].options;
    Object.assign(first, { walkS: 660, waitS: 60 });
    data.resorts = [{ ...data.resorts[0], options: [first] }];
    renderPanel({ result: { status: "success", data } });
    const row = screen.getByRole("button", { pressed: false });
    expect(row).toHaveTextContent("Tight: 1 min to spare");
    expect(row).not.toHaveTextContent("Earliest");
  });

  it("shows the whole name of the stop to get on at", () => {
    renderPanel();
    const boards = document.querySelectorAll("[data-board]");
    expect(boards.length).toBeGreaterThan(0);
    for (const board of boards) expect(board).not.toHaveClass("truncate");
  });

  it("shows the scheduled adult fare, pass eligibility and zero fares separately", () => {
    const data = structuredClone(fixture as BusResult);
    const [paid, free, other] = data.resorts[0].options;
    Object.assign(paid, { adultJpy: 1000, freeWithPass: true });
    Object.assign(free, { adultJpy: 0, freeWithPass: true });
    Object.assign(other, { adultJpy: 500, freeWithPass: false });
    renderPanel({ result: { status: "success", data } });
    expect(
      screen.getByText("Adult ¥1,000 · free with an eligible pass"),
    ).toBeVisible();
    expect(screen.getByText("Free shuttle")).toBeVisible();
    expect(screen.getByText("Adult ¥500")).toBeVisible();
  });

  it("says how to pay, with the operator's page", () => {
    renderPanel();
    expect(screen.getByText(/No cash on the/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Fares and passes" }),
    ).toHaveAttribute("href", expect.stringContaining("#shuttle_pay"));
  });

  it("adds the walk from the stop to the place", () => {
    renderPanel({
      place: {
        name: "JR Hakuba Station",
        result: { status: "success", data: placeFixture as PlaceBusResult },
        onClear: vi.fn(),
      },
    });

    // a 2 min walk, 14:37 to 15:15 at the door
    expect(screen.getAllByText("40 min total").length).toBeGreaterThan(0);
  });

  it("sorts by earliest arrival, then by shortest walk when asked", () => {
    renderPanel();
    const iwatake = () =>
      screen.getByRole("region", { name: "Hakuba Iwatake Mountain Resort" });

    expect(rowTimes(iwatake())).toEqual(["08:10", "08:18", "08:19"]);

    fireEvent.change(screen.getByLabelText("Sort"), {
      target: { value: "walk" },
    });

    // walks 0, 593 (Happo Nakiyama Slope), 615 (Hakuba Tokyu Hotel)
    expect(rowTimes(iwatake())).toEqual(["08:10", "08:19", "08:18"]);
  });

  const placeWith = (options: BusOption[]): BusPanelProps["place"] => ({
    name: "JR Hakuba Station",
    result: {
      status: "success",
      data: { ...(placeFixture as PlaceBusResult), options },
    },
    onClear: vi.fn(),
  });
  const placeRows = placeFixture.options as BusOption[];

  it("sorts timed trips by arrival, leaving untimed ones where they leave", () => {
    const [early, untimed, , late] = placeRows as [
      BusOption,
      BusOption,
      BusOption,
      BusOption,
    ];
    // the 14:37 trip now reaches the door after the 16:07 one
    const slow = { ...early, doorArrivesAt: "2026-03-20T17:00:00+09:00" };
    renderPanel({ place: placeWith([slow, untimed, late]) });

    expect(rowTimes(document.body)).toEqual(["16:07", "15:00", "14:37"]);
  });

  it("counts the walk to the place in Shortest walk, and is off for the night bus", () => {
    // the 16:07 trip stops at the door: 120 s walk in all, the others 420 s
    const rows = placeRows.map((o) =>
      o.departsAt.includes("16:07") ? { ...o, walkToPlaceS: 0 } : o,
    );
    renderPanel({ place: placeWith(rows) });
    fireEvent.change(screen.getByLabelText("Sort"), {
      target: { value: "walk" },
    });

    expect(rowTimes(document.body)).toEqual([
      "16:07",
      "14:37",
      "15:00",
      "16:00",
      "17:10",
    ]);
  });

  it("has no sort on the night bus list", () => {
    renderPanel({ showNight: true });

    expect(screen.queryByLabelText("Sort")).not.toBeInTheDocument();
  });

  it("pulls an edited date into the season when the season loads after the edit", () => {
    vi.useFakeTimers({ now: new Date("2026-11-03T10:00:00+09:00") });
    onTestFinished(() => void vi.useRealTimers());
    const onDepartAtChange = vi.fn();
    const props: BusPanelProps = {
      resorts,
      result: { status: "loading" },
      night: { status: "idle" },
      showNight: false,
      onShowNightChange: vi.fn(),
      freeOnly: false,
      onFreeOnlyChange: vi.fn(),
      departAt: "2026-11-03T10:00",
      onDepartAtChange,
      selected: null,
      onSelect: vi.fn(),
    };
    const seasonSpan = { start: "2026-12-12", end: "2027-03-31" };

    // not edited: "now" stays, and the panel says when the shuttles start
    const view = render(<BusPanel {...props} />);
    view.rerender(<BusPanel {...props} seasonSpan={seasonSpan} />);
    expect(onDepartAtChange).not.toHaveBeenCalled();

    view.rerender(<BusPanel {...props} />);
    const box = screen.getByLabelText("Leave after");
    fireEvent.change(box, { target: { value: "2020-01-15T08:00" } });
    fireEvent.blur(box);
    expect(onDepartAtChange).toHaveBeenLastCalledWith("2026-11-03T00:00");
    view.rerender(
      <BusPanel
        {...props}
        departAt="2026-11-03T00:00"
        seasonSpan={seasonSpan}
      />,
    );
    expect(onDepartAtChange).toHaveBeenLastCalledWith("2026-12-12T00:00");
  });
});
