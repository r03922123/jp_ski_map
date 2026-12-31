/**
 * Characterization tests for MapShell's state transitions: they pin
 * today's behaviour so W2/W3 can split the component without changing it. Only the
 * edges are faked: the map (WebGL), the network (lib/api fetchers) and the pointer
 * media query; everything between them is the real MapShell.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapShell } from "@/components/MapShell";
import type MapView from "@/components/MapView";
import type { SkiLine, SkiLineFeature } from "@/components/map/SkiLinesLayer";
import type { Resort, Route } from "@/lib/api";
import * as api from "@/lib/api";
import { blockOf } from "@/lib/block";
import {
  emptyState,
  savedStore,
  setHotel,
  toggleInList,
} from "@/lib/saved-places";
import { resetTableLookForTests, setTableLook } from "@/lib/table";
import busFixture from "../e2e/fixtures/bus-options-2026-03-20.json";
import walkFixture from "./fixtures/route-walk.json";
import { indoor, japanSnow, niseko } from "./japan-fixture";

const ground = vi.hoisted(() => vi.fn());
vi.mock("@/lib/block", async (original) => ({
  ...(await original<typeof import("@/lib/block")>()),
  groundQuery: (id: string) => ({
    queryKey: ["ground", id],
    queryFn: () => ground(id),
    retry: false,
  }),
}));

type MapProps = ComponentProps<typeof MapView>;
// the props MapShell last gave the map: the test reads them and calls its callbacks
let mapProps: MapProps | null = null;
/** `table` of every render, so a mode shown for a moment is caught too */
let seenTable: (boolean | undefined)[] = [];
const map = () => {
  if (!mapProps) throw new Error("MapView not rendered");
  return mapProps;
};
// what the open card puts on the map, and its frame and profile ring
const onMap = () => map().card ?? null;
const frame = () => {
  const card = onMap();
  return card && card.kind !== "pin" ? card.frame : null;
};
const ring = () => {
  const card = onMap();
  return card?.kind === "line" ? card.ring : null;
};

// MapShell loads MapView through next/dynamic (WebGL); a stub records its props instead
vi.mock("next/dynamic", () => ({
  default: () => (props: MapProps) => {
    mapProps = props;
    seenTable.push(props.table);
    return null;
  },
}));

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
// a Happo-One run as /api/ski-lines serves it: 3 heights 50 m apart, due north (v1.4)
const skyline: SkiLine = {
  id: "r1",
  kind: "run",
  name: "Skyline",
  difficulty: "easy",
  liftType: null,
  resortId: "happo-one",
  distanceM: 100,
  minElevationM: 1645,
  maxElevationM: 1672,
  slopePct: 27,
  durationS: null,
};
const skylineRun: SkiLineFeature = {
  type: "Feature",
  properties: {
    ...skyline,
    profile: { heightsM: [1672, 1660, 1645], resolutionM: 50 },
  },
  geometry: {
    type: "LineString",
    coordinates: [
      [137.8, 36.7],
      [137.8, 36.7009],
    ],
  },
};
// a Happo-One lift south-west of it, and another resort's run, for the resort's frame (v1.5)
const happoLift: SkiLineFeature = {
  type: "Feature",
  properties: {
    ...skyline,
    id: "l1",
    kind: "lift",
    name: "Alpen",
    difficulty: null,
    liftType: "chair_lift",
    profile: null,
  },
  geometry: {
    type: "LineString",
    coordinates: [
      [137.79, 36.69],
      [137.8, 36.7],
    ],
  },
};
const goryuRun: SkiLineFeature = {
  ...skylineRun,
  properties: { ...skylineRun.properties, id: "g1", resortId: "goryu" },
  geometry: {
    type: "LineString",
    coordinates: [
      [137.85, 36.66],
      [137.86, 36.67],
    ],
  },
};
// Happo-One's area run (a Polygon, as one run in the snapshot is), east of the others (v1.5)
const happoArea: SkiLineFeature = {
  type: "Feature",
  properties: {
    ...skyline,
    id: "a1",
    name: "Area",
    distanceM: null,
    minElevationM: null,
    maxElevationM: null,
    slopePct: null,
    profile: null,
  },
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [137.805, 36.7],
        [137.81, 36.7],
        [137.81, 36.705],
        [137.805, 36.7],
      ],
    ],
  },
};
const walk = walkFixture as unknown as Route;
const hotel = { lat: 36.697364, lng: 137.853928 };

// the whole lines (v1.4): the ski card tests count its calls and fail one
const fetchSkiLines = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof api>();
  return {
    ...actual,
    resortsQuery: {
      queryKey: ["resorts"],
      queryFn: async () => [happo],
      staleTime: Number.POSITIVE_INFINITY,
    },
    fetchRank: vi.fn(async () => []),
    fetchRoutes: vi.fn(),
    fetchPath: vi.fn(),
    fetchSuggestions: vi.fn(async () => []),
    // typed, so a fake that drifts from the API shape fails typecheck, not BusPanel
    fetchBusOptions: vi.fn(
      async (): Promise<api.BusResult> => ({
        status: "ok",
        nextServiceDate: null,
        resorts: [],
        basis: "published",
        newerSourcePending: false,
      }),
    ),
    // the way back to a place (SPEC-web-app v1.11): the tests read only what it was asked
    fetchBusToPlace: vi.fn(() => new Promise(() => {})),
    fetchEntranceWalks: vi.fn(async () => []),
    fetchJourneys: vi.fn(
      async (): Promise<api.JourneyResult> => ({
        status: "ok",
        code: "SERVICE_ENDED",
        nextServiceDate: null,
        walk: null,
        journeys: [],
      }),
    ),
    fetchLodging: vi.fn(async () => []),
    japanResortsQuery: {
      queryKey: ["japan-resorts"],
      queryFn: async () => [niseko, indoor],
      staleTime: Number.POSITIVE_INFINITY,
    },
    japanSnowQuery: {
      queryKey: ["japan-snow"],
      queryFn: async () => japanSnow,
    },
    japanLinesQuery: (code: string) => ({
      queryKey: ["japan-lines", code],
      queryFn: async () => ({
        features: [
          {
            ...skylineRun,
            properties: {
              ...skylineRun.properties,
              resortId: niseko.id,
              difficulty: "easy",
            },
          },
        ],
      }),
    }),
    japanForecastQuery: (id: string) => ({
      queryKey: ["japan-forecast", id],
      queryFn: () => new Promise(() => {}),
    }),
    skiLinesQuery: {
      queryKey: ["ski-lines"],
      queryFn: async () => fetchSkiLines(),
      staleTime: Number.POSITIVE_INFINITY,
    },
  };
});

/** The page's query string, as the URL mirror wrote it. */
const query = () => new URLSearchParams(window.location.search);

function renderShell(search = "") {
  window.history.replaceState(null, "", `/${search}`);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MapShell />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mapProps = null;
  seenTable = [];
  localStorage.clear();
  savedStore.update(() => emptyState()); // the store keeps its state in memory
  // a phone: Start is offered on touch-first devices only (SPEC-pilot "Devices")
  vi.stubGlobal(
    "matchMedia",
    (q: string) =>
      ({
        matches: q === "(pointer: coarse)",
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  // set per test; reset here so one test's answer never leaks into the next
  vi.mocked(api.fetchPath).mockReset();
  vi.mocked(api.fetchSuggestions).mockResolvedValue([]);
  vi.mocked(api.fetchRank).mockResolvedValue([]);
  vi.mocked(api.fetchRoutes).mockResolvedValue({
    primary: walk,
    alternates: [],
  });
  fetchSkiLines.mockResolvedValue({
    features: [skylineRun, happoLift, goryuRun, happoArea],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("MapShell origin", () => {
  it("a dropped pin's Start here sets the origin, the link and the From box", async () => {
    renderShell();
    expect(map().origin).toBeNull();
    act(() => map().onDropPin?.(hotel, null));
    fireEvent.click(screen.getByRole("button", { name: "Start here" }));
    expect(map().origin).toEqual(hotel);
    await waitFor(() => expect(query().get("from")).toBe("36.69736,137.85393"));
    expect(screen.getByDisplayValue("Dropped pin")).toBeInTheDocument();
  });

  it("a shared link restores the origin", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    await waitFor(() => expect(map().destination).not.toBeNull());
    expect(map().origin).toEqual({ lat: 36.69736, lng: 137.85393 });
  });

  it("clearing the start empties the origin and drops it from the link", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk");
    await waitFor(() => expect(map().origin).not.toBeNull());
    fireEvent.click(
      screen.getByRole("button", { name: "Clear starting point" }),
    );
    expect(map().origin).toBeNull();
    await waitFor(() => expect(query().get("from")).toBeNull());
  });
});

describe("MapShell destination", () => {
  it("choosing a resort targets its access point and asks for the route", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectResort("happo-one"));
    const card = screen.getByRole("group", {
      name: "Hakuba Happo-One Snow Resort",
    });
    fireEvent.click(within(card).getByRole("button", { name: "Go here" }));
    expect(map().destination).toEqual(happo.accessPoints[0].coord);
    await waitFor(() => expect(query().get("resort")).toBe("happo-one"));
    await waitFor(() => expect(map().routes).toEqual([walk]));
    expect(api.fetchRoutes).toHaveBeenCalledWith(
      "walk",
      { lat: 36.69736, lng: 137.85393 },
      happo.accessPoints[0].coord,
      "en",
    );
  });

  // review of #115: a pin on a saved place (a lodging pin of My hotel) is that place
  it("a pin dropped on a saved place shows it as saved", async () => {
    const hotelPlace = {
      id: "osm-node-1",
      name: "Hotel Hakuba",
      coord: { lat: 36.68, lng: 137.86 },
      kind: "lodging" as const,
    };
    savedStore.update((s) => toggleInList(s, hotelPlace, "starred"));
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    await waitFor(() => expect(map().destination).not.toBeNull());
    act(() => map().onDropPin?.(hotelPlace.coord, "Hotel Hakuba"));
    const card = screen
      .getAllByRole("group", { name: "Hotel Hakuba" })
      .find((g) => g.tagName === "FIELDSET");
    if (!card) throw new Error("no pin card");
    expect(
      within(card).getByRole("button", { name: "Saved: Hotel Hakuba" }),
    ).toBeInTheDocument();
  });

  // SPEC-ski-runs v1.1: one card at a time; a tap elsewhere closes a run's card
  it("a run's card replaces the pin card, and a tap elsewhere on the map closes it", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(mapProps).not.toBeNull());
    act(() => map().onDropPin?.({ lat: 36.7, lng: 137.85 }, null));
    expect(screen.getByRole("group", { name: "Dropped pin" })).toBeTruthy();
    act(() =>
      map().onSelectSkiLine?.({
        id: "r1",
        kind: "run",
        name: "Skyline",
        difficulty: "easy",
        liftType: null,
        resortId: "happo-one",
        distanceM: null,
        minElevationM: null,
        maxElevationM: null,
        slopePct: null,
        durationS: null,
      }),
    );
    expect(screen.queryByRole("group", { name: "Dropped pin" })).toBeNull();
    expect(screen.getByRole("group", { name: "Skyline" })).toBeTruthy();
    expect(onMap()).toMatchObject({ kind: "line", id: "r1" });
    act(() => map().onMapTap?.());
    expect(screen.queryByRole("group", { name: "Skyline" })).toBeNull();
    expect(onMap()).toBeNull();
  });

  // T2: a dropped pin can be saved from its card, like any place
  it("a dropped pin's card offers Save, which opens the list picker", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    await waitFor(() => expect(map().destination).not.toBeNull());
    act(() => map().onDropPin?.({ lat: 36.68, lng: 137.86 }, null));
    // the start (from a link's coordinates) is a "Dropped pin" too: look inside the card
    const card = screen
      .getAllByRole("group", { name: "Dropped pin" })
      .find((g) => g.tagName === "FIELDSET");
    if (!card) throw new Error("no pin card");
    fireEvent.click(
      within(card).getByRole("button", { name: "Save Dropped pin" }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("a pin's Go here makes the pin the destination instead of the resort", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    await waitFor(() => expect(map().destination).not.toBeNull());
    const pin = { lat: 36.68, lng: 137.86 };
    act(() => map().onDropPin?.(pin, null));
    fireEvent.click(screen.getByRole("button", { name: /go here/i }));
    expect(map().destination).toEqual(pin);
    await waitFor(() =>
      expect(query().get("dest")).toBe("pt:36.68000,137.86000"),
    );
  });
});

describe("MapShell mode", () => {
  it("switching from Bus to Walk shows the route on foot and writes the mode to the link", async () => {
    renderShell("?from=36.69736,137.85393&mode=bus&resort=happo-one");
    await waitFor(() => expect(api.fetchBusOptions).toHaveBeenCalled());
    expect(map().routes).toEqual([]);
    fireEvent.mouseDown(screen.getByRole("tab", { name: /walk/i }));
    fireEvent.click(screen.getByRole("tab", { name: /walk/i }));
    await waitFor(() => expect(query().get("mode")).toBe("walk"));
    await waitFor(() => expect(map().routes).toEqual([walk]));
    expect(api.fetchRoutes).toHaveBeenLastCalledWith(
      "walk",
      expect.anything(),
      expect.anything(),
      "en",
    );
  });

  // v1.24 (BC-L1, BC-L2): like Google's mode row, each tab shows its own time
  it("only the Walk tab shows a time to the resort", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    // walk 686 s in the fixture
    await waitFor(() => expect(map().routes).toEqual([walk]));
    expect(
      await screen.findByRole("tab", { name: /Walk 11 min/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bus" })).toBeInTheDocument();
    // the Walk tab's time and the panel's route are one request
    expect(api.fetchRoutes).toHaveBeenCalledTimes(1);
  });

  describe("a resort with two entrances", () => {
    const [first] = happo.accessPoints;
    const second = {
      ...first,
      id: "happo-one-second",
      coord: { lat: 36.69, lng: 137.84 },
    };
    const walks = (toFirst: number, toSecond: number) => [
      { id: first.id, durationS: toFirst, distanceM: toFirst },
      { id: second.id, durationS: toSecond, distanceM: toSecond },
    ];
    const ends = () => vi.mocked(api.fetchRoutes).mock.calls.map((c) => c[2]);
    beforeEach(() => {
      happo.accessPoints.push(second);
      vi.mocked(api.fetchEntranceWalks).mockResolvedValue(walks(900, 600));
    });
    afterEach(() => {
      happo.accessPoints.pop();
    });

    // 2026-12-28: Goryu read "1 h 5 min · 5.5 km", then "58 min · 4.9 km" for the same walk
    it("is never routed to the farther one: no figure until the nearest is known", async () => {
      let answer: (w: ReturnType<typeof walks>) => void = () => {};
      vi.mocked(api.fetchEntranceWalks).mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
      await waitFor(() => expect(api.fetchEntranceWalks).toHaveBeenCalled());
      expect(await screen.findByText("Finding route…")).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Walk" })).toBeInTheDocument();
      expect(ends()).toEqual([]);

      await act(async () => answer(walks(900, 600)));
      await waitFor(() => expect(map().destination).toEqual(second.coord));
      expect(
        await screen.findByRole("tab", { name: /Walk 11 min/ }),
      ).toBeInTheDocument();
      expect(ends()).toEqual([second.coord]);
    });

    it("keeps its nearest entrance when the ranking's filters leave it out", async () => {
      vi.mocked(api.fetchRank).mockResolvedValue([]);
      renderShell(
        "?from=36.69736,137.85393&mode=walk&resort=happo-one&maxWalk=5",
      );
      await waitFor(() => expect(map().routes).toEqual([walk]));
      expect(ends()).toEqual([second.coord]);
    });

    it("asks again from a new start, and shows no time meanwhile", async () => {
      renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
      await screen.findByRole("tab", { name: /Walk 11 min/ });
      vi.mocked(api.fetchEntranceWalks).mockReturnValue(new Promise(() => {}));
      fireEvent.click(
        screen.getByRole("button", { name: "Clear starting point" }),
      );
      act(() => map().onDropPin?.({ lat: 36.69, lng: 137.86 }, null));
      fireEvent.click(screen.getByRole("button", { name: "Start here" }));
      await waitFor(() =>
        expect(map().origin).toEqual({ lat: 36.69, lng: 137.86 }),
      );
      await waitFor(() =>
        expect(screen.getByRole("tab", { name: "Walk" })).toBeInTheDocument(),
      );
      expect(ends()).toEqual([second.coord]);
    });

    it("keeps the flag at the nearest one when the start is cleared", async () => {
      renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
      await waitFor(() => expect(map().destination).toEqual(second.coord));
      fireEvent.click(
        screen.getByRole("button", { name: "Clear starting point" }),
      );
      await waitFor(() => expect(map().origin).toBeNull());
      expect(map().destination).toEqual(second.coord);
    });

    it("goes to the first one when the question fails", async () => {
      vi.mocked(api.fetchEntranceWalks).mockRejectedValue(new Error("down"));
      renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
      await waitFor(() => expect(map().routes).toEqual([walk]));
      expect(ends()).toEqual([first.coord]);
    });
  });

  it("switching to Bus drops the walk route target: the map gets no destination", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    await waitFor(() => expect(map().destination).not.toBeNull());
    fireEvent.mouseDown(screen.getByRole("tab", { name: /bus/i }));
    fireEvent.click(screen.getByRole("tab", { name: /bus/i }));
    await waitFor(() => expect(query().get("mode")).toBe("bus"));
    expect(map().destination).toBeNull();
    expect(api.fetchBusOptions).toHaveBeenCalled();
    // the bus panel shows the (empty) answer
    expect(
      await screen.findByText("No more departures after this time today."),
    ).toBeInTheDocument();
  });

  it("asks for trips with a change once Bus mode has a destination", async () => {
    vi.mocked(api.fetchJourneys).mockClear();
    renderShell("?from=36.69736,137.85393&mode=bus");
    await waitFor(() => expect(api.fetchBusOptions).toHaveBeenCalled());
    expect(api.fetchJourneys).not.toHaveBeenCalled();
    cleanup();

    renderShell("?from=36.69736,137.85393&mode=bus&resort=happo-one");
    await waitFor(() =>
      expect(api.fetchJourneys).toHaveBeenLastCalledWith(
        { lat: 36.69736, lng: 137.85393 },
        happo.accessPoints[0].coord,
        expect.any(String),
        null,
        null,
        false,
      ),
    );
  });

  it("Free shuttles only asks the server again with freeOnly", async () => {
    renderShell("?from=36.69736,137.85393&mode=bus");
    await waitFor(() => expect(api.fetchBusOptions).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText("Free shuttles only"));

    await waitFor(() =>
      expect(api.fetchBusOptions).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(String),
        null,
        true,
      ),
    );
    expect(
      await screen.findByText("No free shuttles after this time today."),
    ).toBeInTheDocument();
  });

  // UX panel 2026-11-23: a bus tapped with no destination set named Happo-One in the To
  // box, but the link had no resort and Walk had no destination
  it("a tapped bus's resort stays the destination in the link and on Walk", async () => {
    vi.mocked(api.fetchBusOptions).mockResolvedValue({
      ...(busFixture as api.BusResult),
      resorts: (busFixture as api.BusResult).resorts.filter(
        (r) => r.resortId === happo.id,
      ),
    });
    renderShell("?from=36.69736,137.85393&mode=bus");
    const [option] = await screen.findAllByRole("button", { name: /Board/ });
    fireEvent.click(option);
    expect(await screen.findByRole("combobox", { name: "To" })).toHaveValue(
      happo.name.en,
    );

    await waitFor(() => expect(query().get("resort")).toBe(happo.id));
    fireEvent.mouseDown(screen.getByRole("tab", { name: /walk/i }));
    fireEvent.click(screen.getByRole("tab", { name: /walk/i }));
    await waitFor(() => expect(query().get("mode")).toBe("walk"));
    await waitFor(() =>
      expect(map().destination).toEqual(happo.accessPoints[0].coord),
    );
    expect(
      await screen.findByRole("tab", { name: /Walk 11 min/ }),
    ).toBeInTheDocument();

    // a new start keeps the destination listed (SPEC-web-app "the stops and the destination stay")
    fireEvent.click(
      screen.getByRole("button", { name: "Clear starting point" }),
    );
    await waitFor(() => expect(query().get("from")).toBeNull());
    expect(query().get("resort")).toBe(happo.id);
  });

  // review of feat/panel-tidy: the box cleared the bus, and the resort the bus had set with it
  it("Free shuttles only clears a tapped Line V bus but keeps its resort", async () => {
    vi.mocked(api.fetchBusOptions).mockResolvedValue({
      ...(busFixture as api.BusResult),
      resorts: (busFixture as api.BusResult).resorts.filter(
        (r) => r.resortId === happo.id,
      ),
    });
    renderShell("?from=36.69736,137.85393&mode=bus");
    // Happo-One's third option in the fixture is Line V
    const paid = (await screen.findAllByRole("button", { name: /Board/ }))[2];
    fireEvent.click(paid);
    await waitFor(() => expect(query().get("resort")).toBe(happo.id));

    fireEvent.click(screen.getByLabelText("Free shuttles only"));

    await waitFor(() =>
      expect(
        screen
          .getAllByRole("button", { name: /Board/ })
          .some((b) => b.getAttribute("aria-pressed") === "true"),
      ).toBe(false),
    );
    expect(screen.getByRole("combobox", { name: "To" })).toHaveValue(
      happo.name.en,
    );
    expect(query().get("resort")).toBe(happo.id);
  });

  it("Free shuttles only keeps a tapped free bus", async () => {
    vi.mocked(api.fetchBusOptions).mockResolvedValue({
      ...(busFixture as api.BusResult),
      resorts: (busFixture as api.BusResult).resorts.filter(
        (r) => r.resortId === happo.id,
      ),
    });
    renderShell("?from=36.69736,137.85393&mode=bus");
    // Happo-One's first option in the fixture is Line H, a free one
    const free = (await screen.findAllByRole("button", { name: /Board/ }))[0];
    fireEvent.click(free);
    await waitFor(() => expect(free).toHaveAttribute("aria-pressed", "true"));

    fireEvent.click(screen.getByLabelText("Free shuttles only"));

    await waitFor(() =>
      expect(api.fetchBusOptions).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(String),
        null,
        true,
      ),
    );
    expect(
      (await screen.findAllByRole("button", { name: /Board/ }))[0],
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("a tapped bus doesn't narrow the Bus list to its resort (v1.13 rule 6)", async () => {
    vi.mocked(api.fetchBusOptions).mockResolvedValue(
      busFixture as api.BusResult,
    );
    renderShell("?from=36.69736,137.85393&mode=bus");
    const boards = () => screen.getAllByRole("button", { name: /Board/ });
    await waitFor(() => expect(boards().length).toBeGreaterThan(3));
    const listed = boards().length;
    const [happoBus] = within(
      screen.getByRole("region", { name: happo.name.en }),
    ).getAllByRole("button", { name: /Board/ });
    fireEvent.click(happoBus);
    expect(await screen.findByRole("combobox", { name: "To" })).toHaveValue(
      happo.name.en,
    );
    // one resort has 3 options in the fixture: narrowed, the other resorts' buses would go
    expect(boards().length).toBeGreaterThanOrEqual(listed - 1);
  });
});

describe("MapShell pilot", () => {
  it("navigating is on the field map, even from a table picked by hand", async () => {
    renderShell(
      "?from=36.69736,137.85393&mode=walk&resort=happo-one&view=table",
    );
    await waitFor(() => expect(mapProps?.table).toBe(true));
    fireEvent.click(
      await screen.findByRole("button", { name: /start navigation/i }),
    );
    expect(map().table).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(map().table).toBe(true);
  });

  it("Start hands the route to the pilot; Exit returns to the planner", async () => {
    const { container } = renderShell(
      "?from=36.69736,137.85393&mode=walk&resort=happo-one",
    );
    const main = () => container.querySelector("main") as HTMLElement;
    fireEvent.click(
      await screen.findByRole("button", { name: /start navigation/i }),
    );
    expect(main().dataset.piloting).toBe("true");
    expect(map().routes).toEqual([walk]);
    expect(map().pilot).not.toBeNull();
    expect(
      screen.queryByRole("button", { name: /start navigation/i }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(main().dataset.piloting).toBe("false");
    expect(map().pilot).toBeNull();
    expect(
      screen.getByRole("button", { name: /start navigation/i }),
    ).toBeInTheDocument();
  });
});

// W2 adds these before moving the code they cover (W1's PR listed them as not covered)
const from = "36.69736,137.85393";
const fromCoord = { lat: 36.69736, lng: 137.85393 };
const gondola = happo.accessPoints[0].coord;

describe("MapShell search box", () => {
  it("previewing a search result flies there and only Use as start writes the origin", async () => {
    const station: api.Suggestion = {
      id: "jr-hakuba",
      kind: "place",
      name: "JR Hakuba Station",
      nameJa: null,
      coord: { lat: 36.69877, lng: 137.86197 },
      detail: null,
      match: null,
      source: "test",
    };
    vi.mocked(api.fetchSuggestions).mockResolvedValue([station]);
    renderShell();
    fireEvent.change(
      screen.getByRole("combobox", { name: /Search hotel or place/ }),
      { target: { value: "hakuba st" } },
    );
    fireEvent.click(
      await screen.findByRole("option", { name: /JR Hakuba Station/ }),
    );
    expect(map().origin).toBeNull();
    expect(query().get("from")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use as start" }));
    expect(map().origin).toEqual(station.coord);
    expect(map().flyTo).toEqual(station.coord);
    await waitFor(() => expect(query().get("from")).toBe("36.69877,137.86197"));
  });
});

describe("MapShell swap", () => {
  it("swap makes the resort the start and the start a point; a second swap restores the resort", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().destination).not.toBeNull());
    const swap = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Swap start and destination" }),
      );
    swap();
    expect(map().origin).toEqual(gondola);
    expect(map().destination).toEqual(fromCoord);
    await waitFor(() => expect(query().get("dest")).toBe(`pt:${from}`));
    expect(query().get("resort")).toBeNull();
    swap();
    expect(map().origin).toEqual(fromCoord);
    await waitFor(() => expect(query().get("resort")).toBe("happo-one"));
    expect(map().destination).toEqual(gondola);
  });
});

describe("MapShell stops", () => {
  // T4: reordering stops changes the route's order and the shared link
  it("Move down swaps two stops in the route and the link", async () => {
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    const a = { lat: 36.69, lng: 137.84 };
    const b = { lat: 36.695, lng: 137.845 };
    renderShell(
      `?from=${from}&mode=walk&resort=happo-one&stops=36.69000,137.84000;36.69500,137.84500`,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Move stop 1 down" }),
    );
    await waitFor(() =>
      expect(query().get("stops")).toBe(
        "36.69500,137.84500;36.69000,137.84000",
      ),
    );
    await waitFor(() =>
      expect(api.fetchPath).toHaveBeenCalledWith(
        "walk",
        [fromCoord, b, a, gondola],
        {
          stopAtPoints: true,
          lang: "en",
        },
      ),
    );
  });

  it("Add destination opens a stop box that takes the next map tap; the route goes through it", async () => {
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    expect(map().placingStop).toBe(true);
    const stop = { lat: 36.69, lng: 137.84 };
    act(() => map().onPickOrigin(stop));
    expect(map().origin).toEqual(fromCoord); // the tap filled the stop, not the start
    expect(map().placingStop).toBe(false);
    expect(map().stops).toEqual([{ coord: stop, name: "Dropped pin" }]);
    await waitFor(() =>
      expect(query().get("stops")).toBe("36.69000,137.84000"),
    );
    await waitFor(() =>
      expect(api.fetchPath).toHaveBeenCalledWith(
        "walk",
        [fromCoord, stop, gondola],
        { stopAtPoints: true, lang: "en" },
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove stop 1" }));
    expect(map().stops).toEqual([]);
    await waitFor(() => expect(query().get("stops")).toBeNull());
  });

  // SPEC-web-app v1.4: only while the box is on screen
  it("an open stop box takes no map taps while navigating or while Saved replaces it", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    expect(map().placingStop).toBe(true);
    fireEvent.click(
      await screen.findByRole("button", { name: /start navigation/i }),
    );
    expect(map().placingStop).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(map().placingStop).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Saved places" }));
    expect(map().placingStop).toBe(false);
  });
});

describe("MapShell saved panel", () => {
  const onsen = {
    id: "onsen",
    name: "Onsen",
    coord: { lat: 36.7, lng: 137.85 },
    kind: "pin" as const,
  };
  const savedButton = () =>
    screen.getByRole("button", { name: "Saved places" });
  const onsenCard = () => screen.getByRole("listitem", { name: "Onsen" });

  // review of #118: the import notice goes once Saved closes, by any route
  it("the import notice is gone after Saved closes through its toggle", async () => {
    const code = btoa(
      JSON.stringify({
        v: 1,
        n: "Onsen trip",
        i: "bookmark",
        p: [["osm-node-7", "Mimizuku no Yu", 36.69735, 137.84402, "pin"]],
      }),
    )
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    renderShell(`#import=${code}`);
    fireEvent.click(
      await screen.findByRole("button", { name: "Add to Saved" }),
    );
    const panel = await screen.findByRole("region", { name: "Saved" });
    expect(within(panel).getByRole("status")).toHaveTextContent(
      "Added 1 place to “Onsen trip”",
    );
    fireEvent.click(savedButton());
    fireEvent.click(savedButton());
    const again = await screen.findByRole("region", { name: "Saved" });
    expect(within(again).queryByRole("status")).toBeNull();
  });

  it("Go here makes a saved place the destination and closes the panel", async () => {
    savedStore.update((s) => toggleInList(s, onsen, "starred"));
    renderShell(`?from=${from}&mode=walk`);
    act(() => map().onSelectSaved?.("onsen")); // a tapped saved marker opens on it
    expect(savedButton()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(
      within(onsenCard()).getByRole("button", { name: "Go here" }),
    );
    expect(map().destination).toEqual(onsen.coord);
    expect(savedButton()).toHaveAttribute("aria-pressed", "false");
    await waitFor(() =>
      expect(query().get("dest")).toBe("pt:36.70000,137.85000"),
    );
  });

  it("Start from here makes a saved place the start and flies there", async () => {
    savedStore.update((s) => toggleInList(s, onsen, "starred"));
    renderShell();
    act(() => map().onSelectSaved?.("onsen"));
    fireEvent.click(
      within(onsenCard()).getByRole("button", { name: "Start from here" }),
    );
    expect(map().origin).toEqual(onsen.coord);
    expect(map().flyTo).toEqual(onsen.coord);
    expect(savedButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("the Saved button toggles the panel in place of the trip lists", async () => {
    renderShell(`?from=${from}&mode=walk`);
    expect(screen.queryByRole("region", { name: "Saved" })).toBeNull();
    fireEvent.click(savedButton());
    expect(screen.getByRole("region", { name: "Saved" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /walk/i })).toBeNull();
    fireEvent.click(savedButton());
    expect(screen.queryByRole("region", { name: "Saved" })).toBeNull();
  });
});

// the ranking's row for Happo-One, from the start in `from`
const ranked: api.RankedResort = {
  resortId: "happo-one",
  name: "Hakuba Happo-One Snow Resort",
  rank: 1,
  sortValue: 463,
  walkS: 463,
  walkDistanceM: 2500,
  accessPointId: "happo-one-adam-gondola",
  factors: {
    walkTime: 463,
    newSnow: null,
    liftsOpen: null,
    snowDepth: null,
    runs: null,
    area: null,
    runLength: null,
    vertical: null,
    price: null,
  },
  snow: null,
  statsSource: "test",
  website: "https://www.happo-one.jp/",
};

// a11y review (keyboard and screen reader): a pick must leave focus where the answer is
describe("MapShell keyboard focus", () => {
  const eta = () => screen.findByText(/^ETA ~/);

  it("a resort picked from the ranked list hands focus to its ETA, which is announced", async () => {
    vi.mocked(api.fetchRank).mockResolvedValue([ranked]);
    renderShell(`?from=${from}&mode=walk`);
    const card = within(
      await screen.findByRole("list", { name: "Ranked resorts" }),
    ).getByRole("button", { name: /Happo-One/ });
    card.focus();
    fireEvent.click(card); // Enter on a focused button
    await waitFor(async () => expect(await eta()).toHaveFocus());
    expect(await eta()).toHaveAttribute("aria-live", "polite");
  });

  it("Walk still offers the resort picker when the ranking fails", async () => {
    vi.mocked(api.fetchRank).mockRejectedValue(new Error("routing busy"));
    renderShell(`?from=${from}&mode=walk`);
    const picker = await screen.findByRole("combobox", { name: "Resort" });
    fireEvent.change(picker, { target: { value: "happo-one" } });
    await waitFor(() => expect(query().get("resort")).toBe("happo-one"));
  });

  it("a resort tapped on the map leaves focus where it was", async () => {
    renderShell(`?from=${from}&mode=walk`);
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectResort("happo-one"));
    await screen.findByRole("group", { name: "Hakuba Happo-One Snow Resort" });
    expect(document.body).toHaveFocus();
  });

  it("a mode tab keeps focus when its route appears below it", async () => {
    renderShell(`?from=${from}&mode=bus&resort=happo-one`);
    const walkTab = await screen.findByRole("tab", { name: /Walk 11 min/ });
    walkTab.focus();
    fireEvent.mouseDown(walkTab);
    fireEvent.click(walkTab);
    await eta();
    expect(walkTab).toHaveFocus();
  });

  it("Directions makes the start the destination and puts focus in the empty start box", async () => {
    renderShell(`?from=${from}&mode=walk`);
    const directions = await screen.findByRole("button", {
      name: "Directions",
    });
    directions.focus();
    fireEvent.click(directions);
    const start = screen.getByRole("combobox", {
      name: /Search hotel or place/,
    });
    expect(start).toHaveValue("");
    expect(start).toHaveFocus();
  });

  it("the start box takes focus once: it stays unfocused when it returns after navigation", async () => {
    renderShell(`?from=${from}&mode=walk`);
    fireEvent.click(await screen.findByRole("button", { name: "Directions" }));
    (document.activeElement as HTMLElement).blur();
    act(() => map().onDropPin?.({ lat: 36.69, lng: 137.86 }, null));
    fireEvent.click(screen.getByRole("button", { name: "Start here" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /start navigation/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(
      await screen.findByRole("combobox", { name: /Search hotel or place/ }),
    ).not.toHaveFocus();
  });
});

// SPEC-ski-runs v1.4: the resort card, and the run card's height profile on the map
describe("MapShell ski cards", () => {
  const resortCard = () =>
    screen.queryByRole("group", { name: "Hakuba Happo-One Snow Resort" });

  it("a tapped resort chip opens the resort card without setting the destination", async () => {
    renderShell(`?from=${from}&mode=walk`);
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectResort("happo-one"));
    expect(map().destination).toBeNull();
    expect(resortCard()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Full report" }));
    // the numbers come from the resort's own lines, once they load
    expect(await screen.findByText("Downhill runs")).toBeInTheDocument();
    expect(onMap()).toMatchObject({ kind: "resort", id: "happo-one" });
    fireEvent.click(
      within(resortCard() as HTMLElement).getByRole("button", {
        name: "Close",
      }),
    );
    expect(resortCard()).toBeNull();
    expect(onMap()).toBeNull();
  });

  it("with a stop box open, a resort chip fills the stop and opens no card", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    act(() => map().onSelectResort("happo-one"));
    expect(map().stops).toEqual([
      { coord: gondola, name: "Hakuba Happo-One Snow Resort" },
    ]);
    expect(resortCard()).toBeNull();
  });

  it("the run card's resort name opens the resort card", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectSkiLine?.(skyline));
    fireEvent.click(
      screen.getByRole("button", { name: "Hakuba Happo-One Snow Resort" }),
    );
    expect(screen.queryByRole("group", { name: "Skyline" })).toBeNull();
    expect(resortCard()).not.toBeNull();
    // the button that had focus is gone: focus moves into the card that replaced it
    expect(
      within(resortCard() as HTMLElement).getByRole("button", {
        name: "Close",
      }),
    ).toHaveFocus();
  });

  it("a resort chip tap leaves focus where it was", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectResort("happo-one"));
    expect(resortCard()).not.toBeNull();
    expect(
      within(resortCard() as HTMLElement).getByRole("button", {
        name: "Close",
      }),
    ).not.toHaveFocus();
  });

  // v1.5: the map frames what the card is about, once its whole lines have loaded (a tap's
  // own geometry is tile-clipped)
  it("a tapped run frames its whole line, a resort card all the resort's lines", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectSkiLine?.(skyline));
    await waitFor(() =>
      expect(frame()).toEqual({
        key: "r1",
        bounds: [
          [137.8, 36.7],
          [137.8, 36.7009],
        ],
        spots: [
          [137.8, 36.7, expect.any(Number)],
          [137.8, 36.7009, expect.any(Number)],
        ],
      }),
    );
    act(() => map().onSelectResort("happo-one"));
    // the run, the lift and the area's outline, not Goryu's run
    expect(frame()).toEqual({
      key: "resort:happo-one",
      bounds: [
        [137.79, 36.69],
        [137.81, 36.705],
      ],
    });
    fireEvent.click(
      within(resortCard() as HTMLElement).getByRole("button", {
        name: "Close",
      }),
    );
    expect(frame()).toBeNull();
    // a dropped pin's card frames nothing (the map eases to the pin instead)
    act(() => map().onDropPin?.({ lat: 36.7, lng: 137.85 }, null));
    expect(frame()).toBeNull();
  });

  it("while navigating, the map frames no ski card; on exit it frames it again", async () => {
    renderShell("?from=36.69736,137.85393&mode=walk&resort=happo-one");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectSkiLine?.(skyline));
    await waitFor(() => expect(frame()?.key).toBe("r1"));
    fireEvent.click(
      await screen.findByRole("button", { name: /start navigation/i }),
    );
    expect(frame()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(frame()?.key).toBe("r1");
  });

  it("moving over the run's profile puts the ring on the map; closing the card clears it", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(mapProps).not.toBeNull());
    act(() => map().onSelectSkiLine?.(skyline));
    const chart = await screen.findByRole("slider", {
      name: "Height profile",
    });
    chart.getBoundingClientRect = () =>
      ({ left: 0, width: 200, top: 0, height: 80 }) as DOMRect;
    fireEvent.pointerMove(chart, { clientX: 200, clientY: 10 });
    expect(ring()?.lat).toBeCloseTo(36.7009, 6);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(ring()).toBeNull();
  });

  // the card rules nothing pinned, before the card moves into its own module
  const openCards = () =>
    Array.from(
      document.querySelectorAll("[data-map-card] h2"),
      (h) => h.textContent,
    );
  // a point on the run's height profile, `x` of 200 px along the chart
  const pointAt = async (x: number) => {
    const chart = await screen.findByRole("slider", { name: "Height profile" });
    chart.getBoundingClientRect = () =>
      ({ left: 0, width: 200, top: 0, height: 80 }) as DOMRect;
    fireEvent.pointerMove(chart, { clientX: x, clientY: 10 });
  };

  it("one card at a time: a pin, a resort chip, a run and a pin again each replace it", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    const pin = { lat: 36.7, lng: 137.85 };
    act(() => map().onDropPin?.(pin, null));
    expect(openCards()).toEqual(["Dropped pin"]);
    expect(onMap()).toEqual({ kind: "pin", at: pin });
    act(() => map().onSelectResort("happo-one"));
    expect(openCards()).toEqual(["Hakuba Happo-One Snow Resort"]);
    expect(onMap()).toMatchObject({ kind: "resort", id: "happo-one" });
    act(() => map().onSelectSkiLine?.(skyline));
    expect(openCards()).toEqual(["Skyline"]);
    expect(onMap()).toMatchObject({ kind: "line", id: "r1" });
    act(() => map().onDropPin?.(pin, null));
    expect(openCards()).toEqual(["Dropped pin"]);
    expect(onMap()).toEqual({ kind: "pin", at: pin });
  });

  it("the ring belongs to its card: the same run tapped again or its resort's card drops it", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectSkiLine?.(skyline));
    await pointAt(200);
    expect(ring()?.lat).toBeCloseTo(36.7009, 6);
    act(() => map().onSelectSkiLine?.(skyline));
    expect(openCards()).toEqual(["Skyline"]);
    expect(ring()).toBeNull();
    await pointAt(0);
    expect(ring()?.lat).toBeCloseTo(36.7, 6);
    fireEvent.click(
      screen.getByRole("button", { name: "Hakuba Happo-One Snow Resort" }),
    );
    expect(ring()).toBeNull();
  });

  it("while navigating no card shows and the map marks none; leaving brings the card back", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectSkiLine?.(skyline));
    await pointAt(200);
    fireEvent.click(
      await screen.findByRole("button", { name: /start navigation/i }),
    );
    expect(openCards()).toEqual([]);
    expect(onMap()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(openCards()).toEqual(["Skyline"]);
    expect(onMap()).toMatchObject({ kind: "line", id: "r1" });
    // a pin's card too
    const pin = { lat: 36.69, lng: 137.84 };
    act(() => map().onDropPin?.(pin, null));
    fireEvent.click(screen.getByRole("button", { name: /start navigation/i }));
    expect(openCards()).toEqual([]);
    expect(onMap()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Exit navigation" }));
    expect(openCards()).toEqual(["Dropped pin"]);
    expect(onMap()).toEqual({ kind: "pin", at: pin });
  });

  // v1.4: the lines are asked for when the first ski card opens, then kept
  it("a pin's card asks for no lines; the first run card does, once", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onDropPin?.({ lat: 36.7, lng: 137.85 }, null));
    expect(fetchSkiLines).not.toHaveBeenCalled();
    act(() => map().onSelectSkiLine?.(skyline));
    await waitFor(() => expect(frame()?.key).toBe("r1"));
    act(() => map().onSelectResort("happo-one"));
    expect(frame()?.key).toBe("resort:happo-one");
    expect(fetchSkiLines).toHaveBeenCalledTimes(1);
  });

  it("the resort card says so when the lines fail to load", async () => {
    fetchSkiLines.mockRejectedValueOnce(new Error("down"));
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectResort("happo-one"));
    fireEvent.click(screen.getByRole("button", { name: "Full report" }));
    expect(
      await screen.findByText("Couldn't load the runs and lifts."),
    ).toBeInTheDocument();
    expect(frame()).toBeNull();
  });

  it("a run of a resort the list doesn't know names that resort by its id", async () => {
    renderShell("?mode=walk");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onSelectSkiLine?.({ ...skyline, resortId: "goryu" }));
    expect(screen.getByRole("button", { name: "goryu" })).toBeInTheDocument();
  });
});

// The trip's edit rules that had no test here, pinned before they moved behind one module
describe("MapShell trip rules", () => {
  const station: api.Suggestion = {
    id: "jr-hakuba",
    kind: "place",
    name: "JR Hakuba Station",
    nameJa: null,
    coord: { lat: 36.69877, lng: 137.86197 },
    detail: null,
    match: null,
    source: "test",
  };
  const onsen = {
    id: "onsen",
    name: "Onsen",
    coord: { lat: 36.7, lng: 137.85 },
    kind: "pin" as const,
  };
  const inn = {
    id: "osm-node-2",
    name: "Hotel Hakuba",
    coord: { lat: 36.68, lng: 137.86 },
    kind: "lodging" as const,
  };
  const fromBox = () =>
    screen.getByRole("combobox", { name: /Search hotel or place/ });
  const pick = async (box: string, option: RegExp) => {
    fireEvent.change(screen.getByRole("combobox", { name: box }), {
      target: { value: "hakuba" },
    });
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };
  const toTab = (name: RegExp) => {
    fireEvent.mouseDown(screen.getByRole("tab", { name }));
    fireEvent.click(screen.getByRole("tab", { name }));
  };
  const happoBuses = () =>
    vi.mocked(api.fetchBusOptions).mockResolvedValue({
      ...(busFixture as api.BusResult),
      resorts: (busFixture as api.BusResult).resorts.filter(
        (r) => r.resortId === happo.id,
      ),
    });
  const boards = () => screen.getAllByRole("button", { name: /Board/ });
  const anyBusPressed = () =>
    boards().some((b) => b.getAttribute("aria-pressed") === "true");

  it("opens on the table alone, at the bare address, also with My hotel saved", async () => {
    savedStore.update((s) => setHotel(s, inn));
    renderShell("?mode=walk");
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(map().origin).toBeNull();
    expect(map().table).toBe(true);
    expect(screen.getByRole("main")).toHaveAttribute("data-immersed");
    // and it is the start of the first trip
    act(() => map().onSelectResort("happo-one"));
    fireEvent.click(await screen.findByRole("button", { name: /Go here/ }));
    await waitFor(() => expect(map().origin).toEqual(inn.coord));
    expect(fromBox()).toHaveValue("My hotel · Hotel Hakuba");
    expect(screen.getByRole("main")).not.toHaveAttribute("data-immersed");
    // which goes with it: out of the trip is the table again, at its bare address
    fireEvent.click(screen.getByRole("button", { name: "Close directions" }));
    await waitFor(() => expect(map().selectedResortId).toBeNull());
    await waitFor(() => expect(map().origin).toBeNull());
    expect(map().table).toBe(true);
    expect(screen.getByRole("main")).toHaveAttribute("data-immersed");
    await waitFor(() => expect(query().get("from")).toBeNull());
  });

  it("Table goes from a route to the whole valley, and so does removing the destination", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().destination).toEqual(gondola));
    expect(map().table).toBe(false);
    const asked = map().valleyAsked ?? 0;
    fireEvent.click(document.querySelector("[data-view-switch]") as Element);
    expect(map().table).toBe(true);
    expect(map().valleyAsked).toBe(asked + 1);
    // the start stays, the field does not
    fireEvent.click(document.querySelector("[data-view-switch]") as Element);
    expect(map().table).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove destination" }));
    expect(map().origin).not.toBeNull();
    expect(map().table).toBe(true);
    expect(map().valleyAsked).toBe(asked + 2);
    // and a new destination is for the field again
    act(() => map().onSelectResort("happo-one"));
    fireEvent.click(await screen.findByRole("button", { name: /Go here/ }));
    await waitFor(() => expect(map().table).toBe(false));
  });

  it("My hotel is set on a resort's card and starts the next trip from there", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    act(() => map().onDropPin?.(inn.coord, inn.name));
    fireEvent.click(screen.getByRole("button", { name: "Set as My hotel" }));
    act(() => map().onSelectResort("happo-one"));
    // a resort can be one as well
    expect(
      await screen.findByRole("button", { name: "Set as My hotel" }),
    ).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: /Go here/ }));
    await waitFor(() => expect(map().origin).toEqual(inn.coord));
    expect(fromBox()).toHaveValue(`My hotel · ${inn.name}`);
  });

  it("with no My hotel, Go here leaves From empty and offers where the user is", async () => {
    const at = { latitude: 36.7, longitude: 137.86 };
    const ask = vi.fn();
    vi.stubGlobal("navigator", {
      ...navigator,
      geolocation: { getCurrentPosition: ask },
    });
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    expect(ask).not.toHaveBeenCalled();
    act(() => map().onSelectResort("happo-one"));
    fireEvent.click(await screen.findByRole("button", { name: /Go here/ }));
    await waitFor(() => expect(map().destination).toEqual(gondola));
    expect(map().origin).toBeNull();
    const offers = document.querySelector("[data-start-offers]") as HTMLElement;
    expect(within(offers).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(
      within(offers).getByRole("button", { name: "Use my location" }),
    );
    expect(ask).toHaveBeenCalledTimes(1);
    act(() => ask.mock.lastCall?.[0]({ coords: at }));
    expect(map().origin).toEqual({ lat: 36.7, lng: 137.86 });
    expect(document.querySelector("[data-start-offers]")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("Plan route starts from My hotel, and once cleared offers it", async () => {
    savedStore.update((s) => setHotel(s, inn));
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: /Plan route/ }));
    expect(map().origin).toEqual(inn.coord);
    fireEvent.click(screen.getByRole("button", { name: /Clear start/ }));
    expect(map().origin).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: `My hotel · ${inn.name}` }),
    );
    expect(map().origin).toEqual(inn.coord);
  });

  it("draws no panel before the link is read", () => {
    const html = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <MapShell />
      </QueryClientProvider>,
    );
    expect(html).toMatch(/<main[^>]*data-immersed="true"/);
  });

  it("with no start in the link, the trip starts from My hotel", async () => {
    savedStore.update((s) => setHotel(s, inn));
    renderShell("?mode=walk&resort=happo-one");
    await waitFor(() => expect(map().origin).toEqual(inn.coord));
    expect(fromBox()).toHaveValue("My hotel · Hotel Hakuba");
    await waitFor(() => expect(query().get("from")).toBe("36.68000,137.86000"));
  });

  const search = async (option: RegExp) => {
    fireEvent.change(fromBox(), { target: { value: "hakuba" } });
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("the search's ✕ gives the start its name back, and the focus a place", async () => {
    // the searched place has the start's own name: the box's text has to come back all the same
    vi.mocked(api.fetchSuggestions).mockResolvedValue([
      { ...station, name: "My hotel · Hotel Hakuba" },
    ]);
    savedStore.update((s) => setHotel(s, inn));
    renderShell("?mode=bus");
    await waitFor(() => expect(map().origin).toEqual(inn.coord));
    await search(/My hotel/);
    fireEvent.click(
      screen.getByRole("button", { name: /Close selected place/ }),
    );
    expect(fromBox()).toHaveValue("My hotel · Hotel Hakuba");
    // not on the button that has just gone
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it("on the flat map, a searched resort's page takes the focus, and hands it back to the line it opened from", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([
      { ...station, id: happo.id, kind: "resort", name: happo.name.en },
    ]);
    renderShell("?view=field");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    await search(/Happo-One/);
    const line = () => document.querySelector("[data-place-card-resort]");
    fireEvent.click(line() as Element);
    const close = document.activeElement as HTMLElement;
    expect(close).toHaveAccessibleName(/Close/);
    fireEvent.click(close);
    expect(line()).not.toBeNull();
    expect(document.activeElement).toBe(line());
  });

  it("on the table, a searched resort opens at once, like one of the list", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([
      { ...station, id: happo.id, kind: "resort", name: happo.name.en },
    ]);
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    await search(/Happo-One/);
    expect(document.querySelector("[data-place-card-resort]")).toBeNull();
    const close = document.activeElement as HTMLElement;
    expect(close).toHaveAccessibleName(/Close/);
    fireEvent.click(close);
    expect(screen.getByRole("button", { name: "Whole valley" })).toHaveFocus();
    // the pick is done with: its name is no draft left in the box
    fireEvent.click(screen.getByRole("button", { name: "Whole valley" }));
    fireEvent.click(screen.getByRole("button", { name: "Search · Today" }));
    expect(fromBox()).toHaveValue("");
  });

  it("on the table, one base of a resort is a place, not the resort's page", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([
      {
        ...station,
        id: `${happo.id}:nakiyama`,
        kind: "resort",
        name: "Happo-One · Nakiyama",
      },
    ]);
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    await search(/Nakiyama/);
    expect(
      screen.getByRole("button", { name: /Close selected place/ }),
    ).toBeInTheDocument();
  });

  it("a start in the link wins over My hotel", async () => {
    savedStore.update((s) => setHotel(s, inn));
    renderShell(`?from=${from}&mode=walk`);
    await waitFor(() => expect(map().origin).toEqual(fromCoord));
    expect(fromBox()).toHaveValue("Dropped pin");
  });

  it("a named pin's Start here puts its name in the From box", async () => {
    renderShell();
    act(() => map().onDropPin?.(inn.coord, "Hotel Hakuba"));
    fireEvent.click(screen.getByRole("button", { name: "Start here" }));
    expect(map().origin).toEqual(inn.coord);
    expect(fromBox()).toHaveValue("Hotel Hakuba");
  });

  it("Start from here puts the saved place's name in the From box", async () => {
    savedStore.update((s) => toggleInList(s, onsen, "starred"));
    renderShell();
    act(() => map().onSelectSaved?.("onsen"));
    fireEvent.click(
      within(screen.getByRole("listitem", { name: "Onsen" })).getByRole(
        "button",
        { name: "Start from here" },
      ),
    );
    expect(fromBox()).toHaveValue("Onsen");
  });

  it("a place picked in the To box becomes the destination in place of the resort", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([station]);
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().destination).toEqual(gondola));
    await pick("To", /JR Hakuba Station/);
    expect(map().destination).toEqual(station.coord);
    await waitFor(() =>
      expect(query().get("dest")).toBe("pt:36.69877,137.86197"),
    );
    expect(query().get("resort")).toBeNull();
  });

  it("a resort picked in the To box replaces a point destination", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([
      { ...station, id: happo.id, kind: "resort", name: happo.name.en },
    ]);
    renderShell(`?from=${from}&mode=walk&dest=pt:36.68000,137.86000`);
    await waitFor(() =>
      expect(map().destination).toEqual({ lat: 36.68, lng: 137.86 }),
    );
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    await pick("To", /Happo-One/);
    expect(map().destination).toEqual(gondola);
    await waitFor(() => expect(query().get("resort")).toBe(happo.id));
    expect(query().get("dest")).toBeNull();
  });

  it("the To box's ✕ empties the destination", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().destination).toEqual(gondola));
    fireEvent.click(screen.getByRole("button", { name: "Remove destination" }));
    expect(map().destination).toBeNull();
    await waitFor(() => expect(query().get("resort")).toBeNull());
  });

  it("Directions makes a dropped-pin start the destination and empties the start", async () => {
    renderShell(`?from=${from}&mode=walk`);
    fireEvent.click(await screen.findByRole("button", { name: "Directions" }));
    expect(map().origin).toBeNull();
    expect(map().destination).toEqual(fromCoord);
    await waitFor(() => expect(query().get("dest")).toBe(`pt:${from}`));
    expect(query().get("from")).toBeNull();
  });

  it("swap reverses the stops and puts the old destination's name in the From box", async () => {
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    renderShell(
      `?from=${from}&mode=walk&resort=happo-one&stops=36.69000,137.84000;36.69500,137.84500`,
    );
    await waitFor(() => expect(map().destination).toEqual(gondola));
    fireEvent.click(
      screen.getByRole("button", { name: "Swap start and destination" }),
    );
    await waitFor(() =>
      expect(query().get("stops")).toBe(
        "36.69500,137.84500;36.69000,137.84000",
      ),
    );
    expect(fromBox()).toHaveValue(happo.name.en);
  });

  it("clearing the start drops an open stop box and keeps the filled stops", async () => {
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    renderShell(
      `?from=${from}&mode=walk&resort=happo-one&stops=36.69000,137.84000`,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    expect(
      screen.getByRole("combobox", { name: "Stop 2" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear starting point" }),
    );
    expect(screen.queryByRole("combobox", { name: "Stop 2" })).toBeNull();
    await waitFor(() => expect(query().get("from")).toBeNull());
    expect(query().get("stops")).toBe("36.69000,137.84000");
  });

  it("a typed stop fills the open stop box", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([station]);
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    await pick("Stop 1", /JR Hakuba Station/);
    expect(map().stops).toEqual([{ coord: station.coord, name: station.name }]);
    await waitFor(() =>
      expect(query().get("stops")).toBe("36.69877,137.86197"),
    );
  });

  it("a pin's Add stop puts the pin in the trip and closes its card", async () => {
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().destination).toEqual(gondola));
    const pin = { lat: 36.69, lng: 137.84 };
    act(() => map().onDropPin?.(pin, null));
    fireEvent.click(screen.getByRole("button", { name: "Add stop" }));
    expect(map().stops).toEqual([{ coord: pin, name: "Dropped pin" }]);
    expect(onMap()).toBeNull();
    await waitFor(() =>
      expect(query().get("stops")).toBe("36.69000,137.84000"),
    );
  });

  it("with a stop box open, a saved marker fills the stop and Saved stays closed", async () => {
    savedStore.update((s) => toggleInList(s, onsen, "starred"));
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    act(() => map().onSelectSaved?.("onsen"));
    expect(map().stops).toEqual([{ coord: onsen.coord, name: "Onsen" }]);
    expect(screen.queryByRole("region", { name: "Saved" })).toBeNull();
  });

  it("a resort tapped on the map keeps a bus tapped to it and drops a bus when a new destination is chosen", async () => {
    happoBuses();
    renderShell(`?from=${from}&mode=bus`);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /Board/ }))[0],
    );
    await waitFor(() => expect(anyBusPressed()).toBe(true));
    act(() => map().onSelectResort(happo.id));
    expect(boards()[0]).toHaveAttribute("aria-pressed", "true");
    toTab(/walk/i);
    act(() => map().onDropPin?.({ lat: 36.68, lng: 137.86 }, null));
    fireEvent.click(screen.getByRole("button", { name: /go here/i }));
    await waitFor(() =>
      expect(query().get("dest")).toBe("pt:36.68000,137.86000"),
    );
    toTab(/bus/i);
    await waitFor(() => expect(query().get("mode")).toBe("bus"));
    expect(screen.queryAllByRole("button", { name: /Board/ })).toHaveLength(0);
  });

  it("switching to Bus with a point destination drops the tapped bus", async () => {
    happoBuses();
    renderShell(`?from=${from}&mode=bus`);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /Board/ }))[0],
    );
    await waitFor(() => expect(anyBusPressed()).toBe(true));
    toTab(/walk/i);
    act(() => map().onDropPin?.({ lat: 36.68, lng: 137.86 }, null));
    fireEvent.click(screen.getByRole("button", { name: /go here/i }));
    await waitFor(() =>
      expect(query().get("dest")).toBe("pt:36.68000,137.86000"),
    );
    toTab(/bus/i);
    await waitFor(() => expect(query().get("mode")).toBe("bus"));
    toTab(/walk/i);
    // choosing a resort via Directions drops the point destination
    act(() => map().onSelectResort(happo.id));
    const happoCard = screen.getByRole("group", { name: happo.name.en });
    fireEvent.click(within(happoCard).getByRole("button", { name: "Go here" }));
    await waitFor(() => expect(query().get("dest")).toBeNull());
    toTab(/bus/i);
    await waitFor(() => expect(boards().length).toBeGreaterThan(0));
    expect(anyBusPressed()).toBe(false);
  });
});

// Where the trip goes, as the map and the boxes show it: rules the tests above leave open
describe("MapShell destination as shown", () => {
  const boards = () => screen.getAllByRole("button", { name: /Board/ });
  const happoBuses = () =>
    vi.mocked(api.fetchBusOptions).mockResolvedValue({
      ...(busFixture as api.BusResult),
      resorts: (busFixture as api.BusResult).resorts.filter(
        (r) => r.resortId === happo.id,
      ),
    });
  const toTab = (name: RegExp) => {
    fireEvent.mouseDown(screen.getByRole("tab", { name }));
    fireEvent.click(screen.getByRole("tab", { name }));
  };

  it("Bus with a place as the destination marks the place and asks the way back to it", async () => {
    const place = { lat: 36.68, lng: 137.86 };
    renderShell(`?from=${from}&mode=bus&dest=pt:36.68000,137.86000`);
    await waitFor(() =>
      expect(api.fetchBusToPlace).toHaveBeenCalledWith(
        fromCoord,
        place,
        expect.any(String),
        null,
        null,
        false,
      ),
    );
    expect(map().destination).toEqual(place);
    expect(screen.getByRole("combobox", { name: "To" })).toHaveValue(
      "Chosen place",
    );
    expect(api.fetchBusOptions).not.toHaveBeenCalled();
  });

  it("a tapped bus's resort is the To place where the bus drops you: swap starts there", async () => {
    happoBuses();
    renderShell(`?from=${from}&mode=bus`);
    // Line H, whose last stop is Happo Nakiyama Slope
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /Board/ }))[0],
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "To" })).toHaveValue(
        happo.name.en,
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Swap start and destination" }),
    );
    expect(map().origin).toEqual({ lat: 36.69824, lng: 137.83881 });
    await waitFor(() => expect(query().get("dest")).toBe(`pt:${from}`));
  });

  it("a resort in the link that the list doesn't know leaves the Bus list whole", async () => {
    vi.mocked(api.fetchBusOptions).mockResolvedValue(
      busFixture as api.BusResult,
    );
    renderShell(`?from=${from}&mode=bus&resort=no-such-resort`);
    await waitFor(() => expect(boards().length).toBeGreaterThan(3));
  });

  // SPEC-web-app v1.12
  it("with both ends set only the trip's resort keeps its label; an open stop box shows them all", async () => {
    renderShell("?mode=walk&resort=happo-one");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    expect(map().shownResortIds).toBeUndefined();
    act(() => map().onDropPin?.(fromCoord, null));
    fireEvent.click(screen.getByRole("button", { name: "Start here" }));
    await waitFor(() => expect(map().shownResortIds).toEqual([happo.id]));
    fireEvent.click(
      await screen.findByRole("button", { name: /add destination/i }),
    );
    expect(map().shownResortIds).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Remove stop 1" }));
    expect(map().shownResortIds).toEqual([happo.id]);
  });

  it("a destination that isn't a resort leaves no label; clearing the start brings them all back", async () => {
    renderShell(`?from=${from}&mode=walk&resort=happo-one`);
    await waitFor(() => expect(map().shownResortIds).toEqual([happo.id]));
    act(() => map().onDropPin?.({ lat: 36.68, lng: 137.86 }, null));
    fireEvent.click(screen.getByRole("button", { name: /go here/i }));
    expect(map().shownResortIds).toEqual([]);
    fireEvent.click(
      screen.getByRole("button", { name: "Clear starting point" }),
    );
    expect(map().shownResortIds).toBeUndefined();
  });

  it("Bus keeps every label until a bus is chosen, then its resort's; Night bus brings them back", async () => {
    happoBuses();
    renderShell(`?from=${from}&mode=bus`);
    const [option] = await screen.findAllByRole("button", { name: /Board/ });
    expect(map().shownResortIds).toBeUndefined();
    fireEvent.click(option);
    await waitFor(() => expect(map().shownResortIds).toEqual([happo.id]));
    fireEvent.click(screen.getByRole("checkbox", { name: "Night bus" }));
    expect(map().shownResortIds).toBeUndefined();
    // the bus's resort is Walk's destination too
    fireEvent.click(screen.getByRole("checkbox", { name: "Night bus" }));
    toTab(/walk/i);
    await waitFor(() =>
      expect(map().destination).toEqual(happo.accessPoints[0].coord),
    );
    expect(map().shownResortIds).toEqual([happo.id]);
  });

  it("hides Go here on a dropped pin when a destination is selected and no start is set", async () => {
    renderShell("?mode=walk&resort=happo-one");
    await waitFor(() => expect(map().destination).toEqual(gondola));
    expect(map().origin).toBeNull();
    act(() => map().onDropPin?.({ lat: 36.68, lng: 137.86 }, null));
    expect(screen.queryByRole("button", { name: /go here/i })).toBeNull();
    const startBtn = screen.getByRole("button", { name: "Start here" });
    expect(startBtn).toHaveAttribute("data-variant", "primary");
  });

  it("Close directions at top right cancels the trip and returns to one bar", async () => {
    vi.mocked(api.fetchPath).mockResolvedValue(walk);
    renderShell(
      `?from=${from}&mode=walk&resort=happo-one&stops=36.69000,137.84000`,
    );
    await waitFor(() => expect(map().destination).toEqual(gondola));
    expect(query().get("stops")).toBe("36.69000,137.84000");
    fireEvent.click(screen.getByRole("button", { name: "Close directions" }));
    expect(map().destination).toBeNull();
    expect(screen.queryByRole("combobox", { name: "To" })).toBeNull();
    expect(query().get("stops")).toBeNull();
    expect(map().origin).toEqual(fromCoord);
    const plan = screen.getByRole("button", { name: "Plan route" });
    await waitFor(() => expect(plan).toHaveFocus());
    await waitFor(() => expect(query().get("resort")).toBeNull());
  });

  it("lift lines start on, and the layers panel turns them off", async () => {
    renderShell();
    await waitFor(() => expect(mapProps).not.toBeNull());
    expect(map().showSkiLines).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Map layers" }));
    fireEvent.click(screen.getByRole("button", { name: /lift lines/i }));
    expect(map().showSkiLines).toBe(false);
  });
});

describe("table and field (SPEC-hakuba-table T4)", () => {
  const toField = () => screen.getByRole("button", { name: "Flat field map" });
  const toTable = () =>
    screen.getByRole("button", { name: "3D table of the valley" });
  const view = () => new URLSearchParams(window.location.search).get("view");
  beforeEach(() => {
    localStorage.clear();
    resetTableLookForTests();
  });

  it("opens on the table, and a pick by hand goes in the link", async () => {
    renderShell();
    await waitFor(() => expect(mapProps?.table).toBe(true));
    expect(map().atHome).toBe(true);
    expect(view()).toBeNull();
    fireEvent.click(toField());
    expect(map().table).toBe(false);
    await waitFor(() => expect(view()).toBe("field"));
    fireEvent.click(toTable());
    expect(map().table).toBe(true);
    await waitFor(() => expect(view()).toBeNull());
  });

  it("choosing a resort opens the field map, which can be switched back", async () => {
    renderShell("?mode=walk&resort=happo-one");
    await waitFor(() => expect(mapProps?.selectedResortId).toBe("happo-one"));
    expect(map().table).toBe(false);
    fireEvent.click(toTable());
    expect(map().table).toBe(true);
    await waitFor(() => expect(view()).toBe("table"));
  });

  it("a link's own mode wins over the trip's", async () => {
    renderShell("?mode=walk&resort=happo-one&view=table");
    await waitFor(() => expect(mapProps?.table).toBe(true));
    // and still does once the resort in the link has loaded
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    await waitFor(() => expect(view()).toBe("table"));
    expect(map().table).toBe(true);
  });

  it("a linked resort never shows the table while the resorts load", async () => {
    renderShell("?mode=walk&resort=happo-one");
    await waitFor(() => expect(mapProps?.selectedResortId).toBe("happo-one"));
    expect(seenTable).not.toContain(true);
  });

  it("a resort's card takes the table to its region; it stays when the card closes", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    act(() => map().onSelectResort("happo-one"));
    await waitFor(() => expect(map().region?.resortId).toBe("happo-one"));
    expect(map().table).toBe(true);
    const area = () => new URLSearchParams(window.location.search).get("area");
    await waitFor(() => expect(area()).toBe("happo-one"));
    act(() => map().onMapTap?.());
    expect(map().card).toBeNull();
    expect(map().region?.resortId).toBe("happo-one");
    expect(map().atHome).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Whole valley" }));
    await waitFor(() => expect(area()).toBeNull());
    expect(map().region).toBeNull();
    expect(map().atHome).toBe(true);
  });

  it("Go here leaves the region for the field map", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    act(() => map().onSelectResort("happo-one"));
    fireEvent.click(await screen.findByRole("button", { name: "Go here" }));
    await waitFor(() => expect(map().table).toBe(false));
    expect(map().region).toBeNull();
    await waitFor(() =>
      expect(window.location.search).toContain("resort=happo-one"),
    );
    expect(window.location.search).not.toContain("area=");
  });

  it("a region's link opens on the region with its card", async () => {
    renderShell("?mode=walk&area=happo-one");
    await waitFor(() => expect(map().region?.resortId).toBe("happo-one"));
    expect(map().card).toMatchObject({ kind: "resort", id: "happo-one" });
    expect(map().table).toBe(true);
  });

  it("someone with My hotel gets regions too, from a link and on the table by hand", async () => {
    savedStore.update((s) =>
      setHotel(s, { id: "h", kind: "lodging", name: "Hotel", coord: hotel }),
    );
    renderShell("?mode=walk&area=happo-one");
    await waitFor(() => expect(map().region?.resortId).toBe("happo-one"));
    expect(map().table).toBe(true);
    await waitFor(() =>
      expect(window.location.search).toContain("area=happo-one"),
    );
    const asked = map().valleyAsked ?? 0;
    fireEvent.click(screen.getByRole("button", { name: "Whole valley" }));
    await waitFor(() => expect(map().region).toBeNull());
    expect(map().valleyAsked).toBe(asked + 1);
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("an unknown region in a link is the whole valley", async () => {
    renderShell("?mode=walk&area=nowhere");
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    await waitFor(() => expect(window.location.search).not.toContain("area="));
    expect(map().atHome).toBe(true);
  });

  it("a card over the legend takes the projected numbers off the labels", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    const layers = screen.getByRole("button", { name: "Map layers" });
    fireEvent.click(layers);
    fireEvent.click(screen.getByRole("button", { name: "New snow" }));
    expect(map().projection).toBe("snow");
    expect(map().projectionNamed).toBe(true);
    expect(layers).toHaveFocus(); // the panel with the pressed button is gone
    act(() => map().onSelectResort("happo-one"));
    await waitFor(() => expect(map().projectionNamed).toBe(false));
  });

  it("the model takes the whole screen when a hand moves it, and gives it back", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    const main = screen.getByRole("main");
    fireEvent.click(screen.getByRole("button", { name: "Search · Today" }));
    expect(main).not.toHaveAttribute("data-immersed");
    const asked = map().valleyAsked ?? 0;
    act(() => map().onGrab?.());
    expect(main).toHaveAttribute("data-immersed");
    const back = screen.getByRole("button", { name: "Search · Today" });
    fireEvent.click(back);
    expect(main).not.toHaveAttribute("data-immersed");
    // the hand's own view stays: the camera was never asked for the valley
    expect(map().valleyAsked).toBe(asked);
    expect(screen.getByRole("button", { name: "Map layers" })).toHaveFocus();
  });

  it("a finger's tap on bare ground folds the panels, but never brings them; Escape does", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    const main = screen.getByRole("main");
    act(() => map().onMapTap?.());
    expect(main).toHaveAttribute("data-immersed");
    fireEvent.click(screen.getByRole("button", { name: "Search · Today" }));
    act(() => map().onMapTap?.());
    expect(main).toHaveAttribute("data-immersed");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(main).not.toHaveAttribute("data-immersed");
  });

  it("the table's button gives the model the whole screen, and the field takes it away", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts.length).toBeGreaterThan(0));
    const main = screen.getByRole("main");
    fireEvent.click(screen.getByRole("button", { name: "Flat field map" }));
    expect(main).not.toHaveAttribute("data-immersed");
    fireEvent.click(
      screen.getByRole("button", { name: "3D table of the valley" }),
    );
    expect(main).toHaveAttribute("data-immersed");
    act(() => map().onSelectResort("happo-one"));
    // a resort keeps the room; the way back to the panels waits behind its own
    expect(main).toHaveAttribute("data-immersed");
  });

  it("a slow device plans on the flat map; its owner can ask for 3D", async () => {
    renderShell();
    await waitFor(() => expect(mapProps?.table).toBe(true));
    act(() => setTableLook("slow"));
    expect(map().table).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Map layers" }));
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(map().table).toBe(true);
    expect(map().tableLook).toBe("full");
  });
});

describe("MapShell, the resorts outside the valley (SPEC-japan-resorts)", () => {
  beforeEach(() => {
    ground.mockResolvedValue({
      block: blockOf("niseko-united", [140.59, 42.948, 0.1668, -238]),
      heights: { width: 2, height: 2, m: new Float32Array(4).fill(500) },
    });
  });
  const card = () => screen.findByRole("group", { name: "Niseko United" });

  it("a link opens one on the flat map, and closing its card clears the link", async () => {
    renderShell("?jp=niseko-united");
    expect(await card()).toHaveTextContent("All runs open");
    expect(map().table).toBe(false);
    expect(query().get("jp")).toBe("niseko-united");
    expect(onMap()).toMatchObject({ kind: "japan", id: "niseko-united" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(query().get("jp")).toBeNull());
    expect(onMap()).toBeNull();
  });

  it("a link to one we don't have opens the map alone", async () => {
    renderShell("?jp=nowhere");
    await waitFor(() => expect(map().japan?.dots).toHaveLength(2));
    expect(onMap()).toBeNull();
    expect(query().get("jp")).toBeNull();
  });

  it("frames a difficulty on loaded nationwide terrain and resets on leaving 3D", async () => {
    renderShell("?view=table&jp=niseko-united");
    await waitFor(() => expect(map().elsewhere?.id).toBe(niseko.id));
    fireEvent.click(await screen.findByRole("button", { name: "Green 1" }));
    expect(onMap()).toMatchObject({
      frame: { key: "japan:niseko-united:green" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Flat map" }));
    expect(
      await screen.findByRole("button", { name: "Green 1" }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("its card puts it on the 3D table, and the way back is the flat map", async () => {
    renderShell("?jp=niseko-united");
    await card();
    fireEvent.click(screen.getByRole("button", { name: "See it in 3D" }));
    expect(map().table).toBe(true);
    await waitFor(() => expect(map().elsewhere?.id).toBe("niseko-united"));
    expect(map().region?.resortId).toBe("niseko-united");
    expect(map().elsewhere?.labels).toEqual([
      expect.objectContaining({ id: "niseko-united", depth: "150–270" }),
    ]);
    expect(query().get("view")).toBe("table");
    expect(query().get("jp")).toBe("niseko-united");
    // nothing of the valley's is on it
    expect(map().atHome).toBe(false);
    expect(map().projection).toBeNull();
    // the block stays when the card goes
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(onMap()).toBeNull());
    expect(map().elsewhere?.id).toBe("niseko-united");
    fireEvent.click(screen.getByRole("button", { name: "Flat map" }));
    expect(map().table).toBe(false);
    expect(map().elsewhere).toBeNull();
    expect(await card()).toBeInTheDocument();
  });

  it("a link opens it on the table, and Hakuba's button brings the valley's", async () => {
    renderShell("?view=table&jp=niseko-united");
    await waitFor(() => expect(map().elsewhere?.id).toBe("niseko-united"));
    fireEvent.click(
      screen.getByRole("button", { name: "Back to Hakuba Valley" }),
    );
    expect(map().elsewhere).toBeNull();
    expect(map().table).toBe(true);
    expect(query().get("jp")).toBeNull();
  });

  it("without its ground the resort is on the flat map", async () => {
    ground.mockRejectedValue(new Error("404"));
    renderShell("?view=table&jp=niseko-united");
    await waitFor(() => expect(map().table).toBe(false));
    expect(await card()).toHaveTextContent("The 3D table didn't open");
    // asked again, and there this time
    ground.mockResolvedValue({
      block: blockOf("niseko-united", [140.59, 42.948, 0.1668, -238]),
      heights: { width: 2, height: 2, m: new Float32Array(4).fill(500) },
    });
    fireEvent.click(screen.getByRole("button", { name: "See it in 3D" }));
    await waitFor(() => expect(map().elsewhere?.id).toBe("niseko-united"));
    expect(await card()).not.toHaveTextContent("didn't open");
  });

  it("drops the reason with the card that gave it", async () => {
    ground.mockRejectedValue(new Error("404"));
    renderShell("?view=table&jp=niseko-united");
    await waitFor(() => expect(map().table).toBe(false));
    expect(await card()).toHaveTextContent("didn't open");
    ground.mockResolvedValue({
      block: blockOf("niseko-united", [140.59, 42.948, 0.1668, -238]),
      heights: { width: 2, height: 2, m: new Float32Array(4).fill(500) },
    });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(onMap()).toBeNull());
    act(() => map().onChooseDot?.("jp:niseko-united"));
    expect(await card()).not.toHaveTextContent("didn't open");
  });

  it("opens the card to give the reason when it was closed", async () => {
    let fail = (_: Error) => {};
    ground.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    renderShell("?view=table&jp=niseko-united");
    await card();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(onMap()).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Saved places" }));
    await act(async () => fail(new Error("404")));
    expect(await card()).toHaveTextContent("didn't open");
    expect(screen.queryByRole("region", { name: "Saved" })).toBeNull();
    expect(map().table).toBe(false);
  });

  it("keeps the reason for the resort's card while another card is open", async () => {
    let fail = (_: Error) => {};
    ground.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    renderShell("?view=table&jp=niseko-united");
    await card();
    act(() => map().onDropPin?.({ lat: 42.9, lng: 140.7 }, null));
    await act(async () => fail(new Error("404")));
    await waitFor(() => expect(map().table).toBe(false));
    expect(onMap()?.kind).toBe("pin");
    const asked = ground.mock.calls.length;
    act(() => map().onChooseDot?.("jp:niseko-united"));
    expect(await card()).toHaveTextContent("didn't open");
    expect(ground.mock.calls.length).toBe(asked);
  });

  it("opens the card to say that the device turned out too slow", async () => {
    renderShell("?view=table&jp=niseko-united");
    await waitFor(() => expect(map().elsewhere?.id).toBe("niseko-united"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(onMap()).toBeNull());
    act(() => setTableLook("slow"));
    expect(await card()).toHaveTextContent("too slowly");
    act(() => resetTableLookForTests());
  });

  it("says that the device is too slow for the table it asked for", async () => {
    act(() => setTableLook("slow"));
    renderShell("?view=table&jp=niseko-united");
    await waitFor(() =>
      expect(document.querySelector("[data-no-table]")).toHaveTextContent(
        "too slowly",
      ),
    );
    expect(map().table).toBe(false);
    act(() => resetTableLookForTests());
  });

  it("an indoor slope stays on the flat map, by a link and by the button", async () => {
    renderShell("?view=table&jp=sayama-ski-area");
    const sayama = () =>
      screen.findByRole("group", { name: "Sayama Ski Area" });
    expect(await sayama()).toBeInTheDocument();
    await waitFor(() => expect(map().table).toBe(false));
    expect(query().get("jp")).toBe("sayama-ski-area");
    expect(map().elsewhere).toBeNull();
    expect(screen.queryByRole("button", { name: "See it in 3D" })).toBeNull();
  });

  it("a dot chosen by the keyboard opens its card, which takes the focus", async () => {
    renderShell("?view=field");
    await waitFor(() => expect(map().japan?.dots).toHaveLength(2));
    act(() => map().onChooseDot?.("jp:niseko-united"));
    const close = within(await card()).getByRole("button", { name: "Close" });
    expect(close).toHaveFocus();
  });

  it("a link to a table we don't have opens the valley's", async () => {
    renderShell("?view=table&jp=nowhere");
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    await waitFor(() => expect(query().get("jp")).toBeNull());
    expect(map().table).toBe(true);
    expect(screen.queryByRole("button", { name: "Flat map" })).toBeNull();
  });

  it("nothing of them is on the valley's table; the button leads to them and back", async () => {
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    expect(map().table).toBe(true);
    expect(map().japan).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "All ski resorts in Japan" }),
    );
    expect(map().table).toBe(false);
    await waitFor(() => expect(map().japanAsked).toBe(1));
    act(() =>
      map().onViewChange?.({
        bbox: { south: 30, west: 128, north: 46, east: 147 },
        zoom: 4.5,
      }),
    );
    const asked = map().valleyAsked ?? 0;
    fireEvent.click(
      screen.getByRole("button", { name: "Back to Hakuba Valley" }),
    );
    expect(map().valleyAsked).toBe(asked + 1);
  });

  it("a searched one opens its card and starts no trip", async () => {
    vi.mocked(api.fetchSuggestions).mockResolvedValue([
      {
        id: "jp:niseko-united",
        kind: "resort",
        name: "Niseko United",
        nameJa: null,
        coord: niseko.coord,
        detail: "Ski resort · Hokkaido",
        match: [0, 6],
        source: "index",
      },
    ]);
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "niseko" },
    });
    fireEvent.click(await screen.findByRole("option"));
    expect(await card()).toBeInTheDocument();
    // asked for on the table, it stands on the table
    expect(map().table).toBe(true);
    await waitFor(() => expect(map().elsewhere?.id).toBe("niseko-united"));
    expect(map().origin).toBeNull();
    expect(map().destination).toBeNull();
  });

  it("a dot opens its resort, and a Hakuba label takes over from it", async () => {
    renderShell("?view=field");
    await waitFor(() => expect(map().japan?.dots).toHaveLength(2));
    act(() => map().onSelectDot?.("jp:niseko-united"));
    expect(await card()).toBeInTheDocument();
    act(() => map().onSelectResort("happo-one"));
    expect(onMap()).toMatchObject({ kind: "resort", id: "happo-one" });
    expect(query().get("jp")).toBeNull();
  });

  it("tells the user instead of closing Saved when a saved resort has left the map", async () => {
    savedStore.update((s) =>
      toggleInList(
        s,
        {
          id: "jp:gokase-highland-ski-area",
          kind: "resort",
          name: "Gokase Highland Ski Area",
          nameJa: "五ヶ瀬ハイランドスキー場",
          coord: { lat: 32.579, lng: 131.117 },
        },
        "favorites",
      ),
    );
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Saved places" }));
    const saved = screen.getByRole("region", { name: "Saved" });
    fireEvent.click(within(saved).getByRole("button", { name: /Favorites/ }));
    fireEvent.click(
      within(saved).getByRole("button", {
        name: "See Gokase Highland Ski Area on the map",
      }),
    );
    expect(
      await within(saved).findByText(
        "Gokase Highland Ski Area is no longer on the map.",
      ),
    ).toBeInTheDocument();
    expect(onMap()).toBeNull();
  });

  it("closes Saved and opens the card when a saved resort is still on the map", async () => {
    savedStore.update((s) =>
      toggleInList(
        s,
        {
          id: "jp:niseko-united",
          kind: "resort",
          name: "Niseko United",
          nameJa: "ニセコユナイテッド",
          coord: niseko.coord,
        },
        "favorites",
      ),
    );
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Saved places" }));
    const saved = screen.getByRole("region", { name: "Saved" });
    fireEvent.click(within(saved).getByRole("button", { name: /Favorites/ }));
    fireEvent.click(
      within(saved).getByRole("button", {
        name: "See Niseko United on the map",
      }),
    );
    expect(await card()).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Saved" })).toBeNull();
  });

  it("ignores a late off-map answer if Saved was closed while it loaded", async () => {
    let resolveResorts!: (v: api.JapanResort[]) => void;
    vi.spyOn(api.japanResortsQuery, "queryFn").mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveResorts = r;
        }),
    );
    savedStore.update((s) =>
      toggleInList(
        s,
        {
          id: "jp:gokase-highland-ski-area",
          kind: "resort",
          name: "Gokase Highland Ski Area",
          nameJa: "五ヶ瀬ハイランドスキー場",
          coord: { lat: 32.579, lng: 131.117 },
        },
        "favorites",
      ),
    );
    renderShell();
    await waitFor(() => expect(map().resorts).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Saved places" }));
    const saved = screen.getByRole("region", { name: "Saved" });
    fireEvent.click(within(saved).getByRole("button", { name: /Favorites/ }));
    fireEvent.click(
      within(saved).getByRole("button", {
        name: "See Gokase Highland Ski Area on the map",
      }),
    );
    fireEvent.click(within(saved).getByRole("button", { name: "Close saved" }));
    await act(async () => {
      resolveResorts([niseko, indoor]);
    });
    fireEvent.click(screen.getByRole("button", { name: "Saved places" }));
    expect(
      screen.queryByText("Gokase Highland Ski Area is no longer on the map."),
    ).toBeNull();
    expect(onMap()).toBeNull();
  });
});
