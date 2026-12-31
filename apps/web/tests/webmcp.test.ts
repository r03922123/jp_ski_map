import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BusResult,
  RankedResort,
  ResortSnow,
  Route,
  Suggestion,
} from "@/lib/api";
import { emptyState, savedStore, setHotel } from "@/lib/saved-places";
import { DEFAULT_RANK } from "@/lib/url-state";
import {
  agentTraceStore,
  type BrowserModelContext,
  createWebMcpTools,
  detectWebMcpSupport,
  type LiveMapContextSnapshot,
  type LiveMapController,
  registerWebMcpTools,
} from "@/lib/webmcp";

const HOTEL = {
  id: "osm:hotel-hakuba",
  name: "Hotel Hakuba",
  nameJa: "ホテル白馬",
  coord: { lat: 36.69736, lng: 137.85393 },
  kind: "lodging" as const,
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeController(overrides: Partial<LiveMapContextSnapshot> = {}): {
  controller: LiveMapController;
  undoSpy: ReturnType<typeof vi.fn>;
  applySpy: ReturnType<typeof vi.fn>;
  resetSpy: ReturnType<typeof vi.fn>;
} {
  let snap: LiveMapContextSnapshot = {
    origin: null,
    mode: "walk",
    resortId: null,
    japanResortId: null,
    destinationPoint: null,
    rank: DEFAULT_RANK,
    view: "table",
    area: null,
    projection: null,
    layers: { bus: false, lifts: true, cams: false },
    departAt: "2027-01-20T08:00",
    freeOnly: false,
    resorts: [
      {
        id: "happo-one",
        name: {
          en: "Hakuba Happo-One Snow Resort",
          ja: "白馬八方尾根スキー場",
        },
        region: "hakuba-valley",
        website: "https://www.happo-one.jp/en/",
        accessPoints: [
          {
            id: "happo-one-adam-gondola",
            name: { en: "Adam Gondola", ja: "八方ゴンドラ" },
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
          nightSkiing: false,
          dayTicketJpy: 8000,
        },
        hakubaValleyPass: true,
        statsSource: "test",
        liveCameras: [],
      },
    ],
    ...overrides,
  };

  const undoSpy = vi.fn();
  const applySpy = vi.fn((patch) => {
    const prev = snap;
    snap = {
      ...snap,
      mode: patch.mode ?? snap.mode,
      resortId: patch.resortId !== undefined ? patch.resortId : snap.resortId,
      view: patch.view ?? snap.view,
      projection:
        patch.projection !== undefined ? patch.projection : snap.projection,
    };
    return {
      diff: [
        {
          field: "Resort",
          before: prev.resortId ?? "None",
          after: snap.resortId ?? "None",
        },
      ],
      undo: () => {
        snap = prev;
        undoSpy();
      },
      shareUrl: "http://localhost:3000/?mode=bus&resort=happo-one",
      current: snap,
    };
  });
  const resetSpy = vi.fn(() => ({
    diff: [
      { field: "Focus", before: "happo-one", after: "Whole Hakuba Valley" },
    ],
    undo: () => undoSpy(),
    shareUrl: "http://localhost:3000/",
    current: snap,
  }));

  return {
    controller: {
      getContext: () => snap,
      applyControl: applySpy,
      resetView: resetSpy,
    },
    undoSpy,
    applySpy,
    resetSpy,
  };
}

beforeEach(() => {
  savedStore.update(() => emptyState());
  agentTraceStore.clear();
});

afterEach(() => {
  delete (document as Document & { modelContext?: unknown }).modelContext;
  delete (navigator as Navigator & { modelContext?: unknown }).modelContext;
  vi.restoreAllMocks();
});

describe("WebMCP protocol adapter", () => {
  it("reports unsupported when neither document.modelContext nor navigator.modelContext exists", () => {
    expect(detectWebMcpSupport()).toEqual({
      supported: false,
      api: "none",
      supportsWaitForToolsUntil: false,
    });
  });

  it("registers all 8 tools on document.modelContext with AbortSignal and waitForToolsUntil", () => {
    const registered: { name: string; signal?: AbortSignal }[] = [];
    const unregisterTool = vi.fn();
    const waitForToolsUntil = vi.fn();
    const mockMc: BrowserModelContext = {
      registerTool: vi.fn((tool, opts) => {
        registered.push({ name: tool.name, signal: opts?.signal });
        return Promise.resolve();
      }),
      unregisterTool,
      waitForToolsUntil,
    };
    (
      document as Document & { modelContext?: BrowserModelContext }
    ).modelContext = mockMc;

    expect(detectWebMcpSupport()).toEqual({
      supported: true,
      api: "document.modelContext",
      supportsWaitForToolsUntil: true,
    });

    const tools = createWebMcpTools();
    const dispose = registerWebMcpTools(tools);

    expect(tools).toHaveLength(8);
    expect(registered).toHaveLength(8);
    expect(waitForToolsUntil).toHaveBeenCalledTimes(1);
    expect(registered[0].signal?.aborted).toBe(false);

    dispose();
    expect(registered[0].signal?.aborted).toBe(true);
    expect(unregisterTool).toHaveBeenCalledTimes(8);
  });

  it("falls back to legacy navigator.modelContext when document.modelContext is absent", () => {
    const mockMc: BrowserModelContext = {
      registerTool: vi.fn(),
    };
    (
      navigator as Navigator & { modelContext?: BrowserModelContext }
    ).modelContext = mockMc;

    expect(detectWebMcpSupport()).toEqual({
      supported: true,
      api: "navigator.modelContext",
      supportsWaitForToolsUntil: false,
    });
  });
});

describe("WebMCP tools behavior & provenance", () => {
  it("get_map_context exposes locally saved My hotel without network calls", async () => {
    savedStore.update((s) => setHotel(s, HOTEL));
    const fetchSpy = vi.fn();
    const { controller } = makeController({
      mode: "bus",
      resortId: "happo-one",
    });
    const tools = createWebMcpTools({ controller, fetchImpl: fetchSpy });
    const ctxTool = tools.find((t) => t.name === "get_map_context");
    if (!ctxTool) throw new Error("missing tool");

    const out = (await ctxTool.execute({})) as {
      ok: boolean;
      myHotel: { name: string; coord: string } | null;
      activeView: { mode: string; resortId: string | null } | null;
      hakubaResortIds: string[];
    };

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(out.ok).toBe(true);
    expect(out.myHotel?.name).toBe("Hotel Hakuba");
    expect(out.activeView?.mode).toBe("bus");
    expect(out.activeView?.resortId).toBe("happo-one");
    expect(out.hakubaResortIds).toContain("happo-one");
    expect(agentTraceStore.getSnapshot().entries[0].provenance[0].kind).toBe(
      "local",
    );
  });

  it("search_place enforces Hakuba scope unless includeJapan=true", async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes("japan=true")) {
        const hits: Suggestion[] = [
          {
            id: "jp:niseko",
            kind: "resort",
            name: "Niseko United",
            nameJa: "ニセコユナイテッド",
            coord: { lat: 42.86, lng: 140.7 },
            detail: "Hokkaido",
            match: null,
            source: "japan",
          },
        ];
        return makeJsonResponse(hits);
      }
      return makeJsonResponse([]);
    });

    const tools = createWebMcpTools({ fetchImpl: fetchMock });
    const searchTool = tools.find((t) => t.name === "search_place");
    if (!searchTool) throw new Error("missing tool");

    const outOfScope = (await searchTool.execute({ query: "Niseko" })) as {
      ok: boolean;
      code: string;
    };
    expect(outOfScope.ok).toBe(false);
    expect(outOfScope.code).toBe("OUT_OF_SCOPE");

    const japanHit = (await searchTool.execute({
      query: "Niseko",
      includeJapan: true,
    })) as { ok: boolean; results: { id: string; name: string }[] };
    expect(japanHit.ok).toBe(true);
    expect(japanHit.results[0].name).toBe("Niseko United");
  });

  it("get_snow_conditions strictly separates reported snow from Open-Meteo model estimates", async () => {
    const snowPayload: ResortSnow[] = [
      {
        resortId: "happo-one",
        baseDepthCm: 140,
        summitDepthCm: 280,
        newSnowCm: 25,
        temperatureC: -6,
        elevationM: 1831,
        source: "Reported by the resort (hakubavalley.com)",
        asOf: "2027-01-20T07:30:00+09:00",
        depthSource: "reported",
        reportedDepthCm: 260,
        reportedDepthAt: "Usagidaira",
        newSnowAsOf: "2027-01-20T07:30:00+09:00",
        newSnowSource: "Reported by the resort (hakubavalley.com)",
        temperatureSource: "Open-Meteo",
        temperatureAsOf: "2027-01-20T07:00:00+09:00",
        lifts: null,
      },
      {
        resortId: "cortina",
        baseDepthCm: 180,
        summitDepthCm: 320,
        newSnowCm: 18,
        temperatureC: -7,
        elevationM: 1402,
        source: "Open-Meteo model estimate",
        asOf: "2027-01-20T07:00:00+09:00",
        depthSource: "model",
        reportedDepthCm: null,
        reportedDepthAt: null,
        newSnowAsOf: "2027-01-20T07:00:00+09:00",
        newSnowSource: "Open-Meteo model estimate",
        temperatureSource: "Open-Meteo",
        temperatureAsOf: "2027-01-20T07:00:00+09:00",
        lifts: null,
      },
    ];

    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("/api/snow/resorts")) {
        return makeJsonResponse(snowPayload);
      }
      return makeJsonResponse({
        asOf: "2027-01-20T07:00:00+09:00",
        resorts: [],
      });
    });

    const tools = createWebMcpTools({ fetchImpl: fetchMock });
    const snowTool = tools.find((t) => t.name === "get_snow_conditions");
    if (!snowTool) throw new Error("missing tool");

    const out = (await snowTool.execute({})) as {
      ok: boolean;
      reportedResorts: number;
      resorts: {
        resortId: string;
        depthCm: { value: number | null; provenance: string };
        newSnowCm: { value: number | null; provenance: string };
        modelEstimate?: {
          summitDepthCm?: { value: number };
          newSnowPast24hCm?: { value: number };
        };
      }[];
    };

    expect(out.ok).toBe(true);
    expect(out.reportedResorts).toBe(1);

    const happo = out.resorts.find((r) => r.resortId === "happo-one");
    expect(happo?.depthCm.value).toBe(260);
    expect(happo?.newSnowCm.value).toBe(25);
    expect(happo?.modelEstimate).toBeUndefined();

    // Cortina has only model estimates: reported fields MUST stay null (never filled from model)
    const cortina = out.resorts.find((r) => r.resortId === "cortina");
    expect(cortina?.depthCm.value).toBeNull();
    expect(cortina?.newSnowCm.value).toBeNull();
    expect(cortina?.modelEstimate?.summitDepthCm?.value).toBe(320);
    expect(cortina?.modelEstimate?.newSnowPast24hCm?.value).toBe(18);
  });

  it("rank_resorts falls back to saved My hotel when origin is omitted", async () => {
    savedStore.update((s) => setHotel(s, HOTEL));
    const ranked: RankedResort[] = [
      {
        resortId: "happo-one",
        name: "Hakuba Happo-One Snow Resort",
        rank: 1,
        sortValue: 25,
        walkS: 900,
        walkDistanceM: 1200,
        accessPointId: "happo-one-adam-gondola",
        factors: {
          walkTime: 900,
          newSnow: 25,
          snowDepth: 260,
          runs: 16,
          area: 220,
          runLength: 8000,
          vertical: 1071,
          price: 8000,
          liftsOpen: 14,
        },
        snow: null,
        statsSource: "test",
        website: "https://www.happo-one.jp/en/",
      },
    ];
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) =>
      makeJsonResponse(ranked),
    );
    const tools = createWebMcpTools({ fetchImpl: fetchMock });
    const rankTool = tools.find((t) => t.name === "rank_resorts");
    if (!rankTool) throw new Error("missing tool");

    const out = (await rankTool.execute({ sort: "new_snow" })) as {
      ok: boolean;
      originSource: string;
      resorts: { resortId: string }[];
    };

    expect(out.ok).toBe(true);
    expect(out.originSource).toBe("my_hotel");
    expect(out.resorts[0].resortId).toBe("happo-one");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "from=36.69736%2C137.85393",
    );
  });

  it("get_next_buses returns timetable provenance and handles SERVICE_ENDED cleanly", async () => {
    savedStore.update((s) => setHotel(s, HOTEL));
    const busPayload: BusResult = {
      status: "ok",
      nextServiceDate: null,
      basis: "published",
      newerSourcePending: false,
      resorts: [
        {
          resortId: "happo-one",
          options: [
            {
              resortId: "happo-one",
              lineId: "line-h",
              routeId: "h",
              routeName: "Line H",
              adultJpy: 0,
              freeWithPass: true,
              trip: 1,
              boardStopId: "stop-hotel-hakuba",
              boardStopName: "Hotel Hakuba",
              boardStopCoord: HOTEL.coord,
              alightStopId: "stop-happo",
              walkS: 0,
              departsAt: "2027-01-20T08:14:00+09:00",
              arrivesAt: "2027-01-20T08:19:00+09:00",
              rideS: 300,
              waitS: 840,
              timed: true,
              firstStopName: "Hotel Hakuba",
              sourceFile: "test.json",
              sourceUrl: null,
              rideStops: [],
              departureTimeSource: "published",
              arrivalTimeSource: "published",
            },
          ],
        },
      ],
    };

    const fetchMock = vi.fn(async () => makeJsonResponse(busPayload));
    const tools = createWebMcpTools({ fetchImpl: fetchMock });
    const busTool = tools.find((t) => t.name === "get_next_buses");
    if (!busTool) throw new Error("missing tool");

    const out = (await busTool.execute({
      at: "2027-01-20T08:00",
      resortId: "happo-one",
    })) as {
      ok: boolean;
      basis: string;
      resorts: {
        resortId: string;
        options: { route: string; departs: string }[];
      }[];
    };

    expect(out.ok).toBe(true);
    expect(out.basis).toBe("published");
    expect(out.resorts[0].options[0].route).toBe("Line H");
    expect(out.resorts[0].options[0].departs).toBe("2027-01-20T08:14");
  });

  it("get_walking_route resolves resort IDs and forwards AbortSignal", async () => {
    savedStore.update((s) => setHotel(s, HOTEL));
    const routePayload: Route = {
      mode: "walk",
      durationS: 720,
      distanceM: 1050,
      geometry: {
        type: "LineString",
        coordinates: [
          [137.85, 36.69],
          [137.83, 36.7],
        ],
      },
      steps: [],
      summary: "Via Happo Rd",
      isEstimate: true,
    };
    const fetchMock = vi.fn(async () => makeJsonResponse(routePayload));
    const { controller } = makeController();
    const tools = createWebMcpTools({ controller, fetchImpl: fetchMock });
    const routeTool = tools.find((t) => t.name === "get_walking_route");
    if (!routeTool) throw new Error("missing tool");

    const out = (await routeTool.execute({ destination: "happo-one" })) as {
      ok: boolean;
      durationMin: number;
      distanceKm: number;
      destinationEntrance: string;
    };
    expect(out.ok).toBe(true);
    expect(out.durationMin).toBe(12);
    expect(out.distanceKm).toBe(1.05);
    expect(out.destinationEntrance).toBe("Adam Gondola");

    // Aborted signal returns coded cancellation cleanly
    const ac = new AbortController();
    ac.abort();
    const aborted = (await routeTool.execute(
      { destination: "happo-one" },
      { signal: ac.signal },
    )) as { ok: boolean; code: string };
    expect(aborted.ok).toBe(false);
    expect(aborted.code).toBe("UPSTREAM_TIMEOUT");
  });

  it("control_map and reset_map_view actuate the map and push reversible Undo snapshots", async () => {
    const { controller, undoSpy, applySpy, resetSpy } = makeController();
    const tools = createWebMcpTools({ controller });
    const controlTool = tools.find((t) => t.name === "control_map");
    const resetTool = tools.find((t) => t.name === "reset_map_view");
    if (!controlTool || !resetTool) throw new Error("missing tool");

    const out = (await controlTool.execute({
      mode: "bus",
      resortId: "happo-one",
      reason: "Showing Happo-One shuttle route",
    })) as { ok: boolean; applied: boolean; shareUrl: string };

    expect(out.ok).toBe(true);
    expect(out.applied).toBe(true);
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(agentTraceStore.getSnapshot().undoStack).toHaveLength(1);
    expect(agentTraceStore.getSnapshot().entries[0].summary).toBe(
      "Showing Happo-One shuttle route",
    );

    expect(agentTraceStore.undoLast()).toBe(true);
    expect(undoSpy).toHaveBeenCalledTimes(1);

    const resetOut = (await resetTool.execute({ keepOrigin: false })) as {
      ok: boolean;
      applied: boolean;
    };
    expect(resetOut.ok).toBe(true);
    expect(resetSpy).toHaveBeenCalledWith(false);
  });
});
