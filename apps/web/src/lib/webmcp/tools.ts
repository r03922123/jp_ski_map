/**
 * Hakuba Ski Map WebMCP toolset (8 browser-native tools).
 *
 * Bridges user-owned browser agents (Gemini in Chrome, ChatGPT Chrome extension,
 * and future WebMCP-capable agents) with:
 *   1. Local browser state (`My hotel`, saved places, active map/trip state)
 *   2. Same-origin Hakuba Ski Map HTTP APIs with strict snow/bus provenance
 *   3. Reversible live map actuation (`control_map`, `reset_map_view`) with Undo
 *
 * See `docs/specs/SPEC-webmcp.md` and `docs/specs/SPEC-agent-tools.md`.
 */

import type { PanelMode } from "@/components/ModePanel";
import type {
  BusResult,
  Coord,
  JapanForecast,
  JourneyResult,
  PlaceBusResult,
  RankedResort,
  Resort,
  ResortSnow,
  Route,
  SearchCategory,
  SortKey,
  StopLines,
  Suggestion,
  WeatherSnapshot,
} from "@/lib/api";
import type { Projection } from "@/lib/projection";
import { hotelOf, type SavedPlace, savedStore } from "@/lib/saved-places";
import { isStale, readSource } from "@/lib/snow-source";
import {
  DEFAULT_RANK,
  type MapMode,
  type RankOptions,
  SORT_KEYS,
  serializeViewState,
} from "@/lib/url-state";
import {
  type WebMcpErrorCode,
  type WebMcpErrorResult,
  type WebMcpExecuteContext,
  type WebMcpToolDefinition,
  webMcpError,
} from "@/lib/webmcp/protocol";
import {
  formatCoordString,
  HAKUBA_RESORT_IDS,
  isInsideHakubaScope,
  normalizeHakubaTime,
  normalizeQuery,
  nowInHakubaWallClock,
  outsidePlaceName,
  parseCoordInput,
} from "@/lib/webmcp/scope";
import {
  agentTraceStore,
  type MapStateDiff,
  type ProvenanceBadge,
} from "@/lib/webmcp/trace";

/** Live map context snapshot exposed to `get_map_context` and used for diffs/fallbacks. */
export type LiveMapContextSnapshot = {
  origin: {
    coord: Coord;
    name: string | null;
    id: string | null;
  } | null;
  mode: PanelMode;
  resortId: string | null;
  japanResortId: string | null;
  destinationPoint: {
    coord: Coord;
    name: string | null;
    id: string | null;
  } | null;
  rank: RankOptions;
  view: MapMode;
  area: string | null;
  projection: Projection | null;
  layers: {
    bus: boolean;
    lifts: boolean;
    cams: boolean;
  };
  departAt: string;
  freeOnly: boolean;
  resorts: readonly Resort[];
};

export type ControlMapPatch = {
  useMyHotel?: boolean;
  origin?: { lat: number; lng: number; name?: string; id?: string } | null;
  mode?: PanelMode;
  resortId?: string | null;
  japanResortId?: string | null;
  pin?: { lat: number; lng: number; name?: string; id?: string } | null;
  destination?: { lat: number; lng: number; name?: string; id?: string } | null;
  sort?: (typeof SORT_KEYS)[number];
  nightSkiing?: boolean;
  hakubaValleyPass?: boolean;
  maxWalkMin?: number | null;
  view?: MapMode;
  area?: string | null;
  projection?: Projection | null;
  busLines?: boolean;
  cams?: boolean;
  departAt?: string;
  freeOnly?: boolean;
  reason?: string;
};

export type LiveMapController = {
  getContext: () => LiveMapContextSnapshot;
  applyControl: (patch: ControlMapPatch) => {
    diff: MapStateDiff[];
    undo: () => void;
    shareUrl: string;
    current: LiveMapContextSnapshot;
  };
  resetView: (keepOrigin: boolean) => {
    diff: MapStateDiff[];
    undo: () => void;
    shareUrl: string;
    current: LiveMapContextSnapshot;
  };
};

type FetchLike = typeof fetch;

const VALID_SORTS = new Set<string>([
  "walk_time",
  "new_snow",
  "snow_depth",
  "lifts_open",
  "runs",
  "area",
  "run_length",
  "vertical",
]);

const VALID_PROJECTIONS = new Set<string>([
  "air",
  "snow",
  "lifts",
  "buses",
  "sun",
]);

const VALID_CATEGORIES = new Set<string>([
  "resorts",
  "stops",
  "food",
  "stays",
  "onsen",
]);

const REPORTER_LABELS: Record<string, string> = {
  hakubavalley: "Reported by the resort (hakubavalley.com)",
  weathernews: "Reported depth (Weathernews)",
  surfsnow: "Reported (SURF&SNOW)",
};

const API_ERROR_CODES = new Set<WebMcpErrorCode>([
  "UPSTREAM_TIMEOUT",
  "UPSTREAM_UNAVAILABLE",
  "NOT_FOUND",
  "NO_DATA",
  "SERVICE_ENDED",
  "OUT_OF_SCOPE",
]);

const FETCH_TIMEOUT_MS = 18_000;

async function fetchApiJson<T>(
  path: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<{ ok: true; data: T } | WebMcpErrorResult> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort("timeout"),
    FETCH_TIMEOUT_MS,
  );
  const onCallerAbort = () => controller.abort(signal?.reason ?? "aborted");
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeout);
      return webMcpError(
        "UPSTREAM_TIMEOUT",
        "Request was cancelled before starting.",
        "Retry if the user still wants this answer.",
      );
    }
    signal.addEventListener("abort", onCallerAbort, { once: true });
  }
  try {
    const res = await fetchImpl(path, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const rawCode = typeof body.code === "string" ? body.code : "";
      const code: WebMcpErrorCode = API_ERROR_CODES.has(
        rawCode as WebMcpErrorCode,
      )
        ? (rawCode as WebMcpErrorCode)
        : res.status === 504
          ? "UPSTREAM_TIMEOUT"
          : res.status === 429 || res.status >= 500
            ? "UPSTREAM_UNAVAILABLE"
            : res.status === 404
              ? "NOT_FOUND"
              : "INVALID_INPUT";
      const detail = String(
        body.message ?? body.detail ?? body.error ?? `HTTP ${res.status}`,
      ).slice(0, 240);
      const retryRaw =
        body.retryAfterSeconds ?? res.headers.get("Retry-After") ?? undefined;
      const retryAfter =
        retryRaw !== undefined && Number.isFinite(Number(retryRaw))
          ? Math.max(0, Math.round(Number(retryRaw)))
          : undefined;
      const nextStep =
        code === "UPSTREAM_UNAVAILABLE" || code === "UPSTREAM_TIMEOUT"
          ? retryAfter
            ? `Wait ${retryAfter}s and retry, or tell the user this live source is temporarily unavailable.`
            : "Tell the user this live source is temporarily unavailable and avoid guessing figures."
          : code === "NOT_FOUND"
            ? "Verify the place name, resort ID, or stop ID via search_place or get_map_context."
            : "Check the tool arguments and call again.";
      return webMcpError(
        code,
        `Hakuba API ${res.status} on ${path}: ${detail}`,
        nextStep,
        retryAfter,
      );
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch (err) {
    if (signal?.aborted) {
      return webMcpError(
        "UPSTREAM_TIMEOUT",
        "Tool execution was cancelled.",
        "Stop and wait for the user's next instruction.",
      );
    }
    const timedOut =
      controller.signal.aborted && controller.signal.reason === "timeout";
    return webMcpError(
      timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      timedOut
        ? `Hakuba API timed out after ${FETCH_TIMEOUT_MS / 1000}s on ${path}.`
        : `Hakuba API could not be reached on ${path}: ${err instanceof Error ? err.message : "network error"}`,
      "Tell the user the live data could not be reached right now; do not fabricate figures.",
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onCallerAbort);
  }
}

function roundMin(seconds: number | null | undefined): number | null {
  return seconds == null ? null : Math.round((seconds / 60) * 10) / 10;
}

function clipMinute(iso: string | null | undefined): string | null {
  return iso ? iso.slice(0, 16) : null;
}

function summarizeSavedPlace(p: SavedPlace) {
  return {
    id: p.id,
    name: p.name,
    ...(p.nameJa ? { nameJa: p.nameJa } : {}),
    coord: formatCoordString(p.coord),
    kind: p.kind,
    lists: p.lists,
    ...(p.label ? { label: p.label } : {}),
    ...(p.note ? { note: p.note } : {}),
  };
}

/**
 * Formats one Hakuba resort's snow contract preserving strict provenance:
 * reported figures stay strictly separate from Open-Meteo model estimates.
 */
function formatSnowRecord(
  snow: ResortSnow,
  weather: WeatherSnapshot["resorts"][number] | undefined,
  now: Date,
) {
  const reportedDepth = snow.reported?.reportedDepth;
  const reportedNew = snow.reported?.newSnow;

  const depthIsReported =
    reportedDepth?.value != null
      ? true
      : snow.depthSource === "reported" && snow.reportedDepthCm != null;
  const depthValue =
    reportedDepth?.value ?? (depthIsReported ? snow.reportedDepthCm : null);
  const depthSource =
    reportedDepth?.source && REPORTER_LABELS[reportedDepth.source]
      ? REPORTER_LABELS[reportedDepth.source]
      : depthIsReported
        ? snow.source
        : null;
  const depthAsOf = reportedDepth?.asOf ?? (depthIsReported ? snow.asOf : null);
  const depthFetchedAt = reportedDepth?.fetchedAt ?? null;
  const depthMeasuredAt =
    reportedDepth?.measurementLocation ?? snow.reportedDepthAt ?? null;

  const newSourceParsed = readSource(snow.newSnowSource);
  const newIsReported =
    reportedNew?.value != null
      ? true
      : newSourceParsed?.kind === "reported" && snow.newSnowCm != null;
  const newValue =
    reportedNew?.value ?? (newIsReported ? snow.newSnowCm : null);
  const newSource =
    reportedNew?.source && REPORTER_LABELS[reportedNew.source]
      ? REPORTER_LABELS[reportedNew.source]
      : newIsReported
        ? snow.newSnowSource
        : null;
  const newAsOf =
    reportedNew?.asOf ?? (newIsReported ? snow.newSnowAsOf : null);
  const newFetchedAt = reportedNew?.fetchedAt ?? null;

  const modelEstimate: Record<string, unknown> = {};
  if (depthValue == null) {
    const summit = snow.model?.depthAtSummit?.value ?? snow.summitDepthCm;
    const base = snow.model?.depthAtBase?.value ?? snow.baseDepthCm;
    if (summit != null) {
      modelEstimate.summitDepthCm = {
        value: summit,
        source: "Open-Meteo model estimate",
        asOf: clipMinute(snow.asOf),
        provenance: "model",
      };
    }
    if (base != null) {
      modelEstimate.baseDepthCm = {
        value: base,
        source: "Open-Meteo model estimate",
        asOf: clipMinute(snow.asOf),
        provenance: "model",
      };
    }
  }
  if (newValue == null) {
    const modelPast24h =
      snow.model?.newSnowPastDay?.value ??
      (!newIsReported ? snow.newSnowCm : null);
    if (modelPast24h != null) {
      modelEstimate.newSnowPast24hCm = {
        value: modelPast24h,
        source: "Open-Meteo model estimate",
        asOf: clipMinute(snow.newSnowAsOf),
        provenance: "model",
      };
    }
  }

  return {
    resortId: snow.resortId,
    depthCm: {
      value: depthValue,
      source: depthSource,
      asOf: clipMinute(depthAsOf),
      fetchedAt: clipMinute(depthFetchedAt),
      measuredAt: depthMeasuredAt,
      stale: depthAsOf ? isStale(depthAsOf, now) : null,
      provenance: "reported" as const,
    },
    newSnowCm: {
      value: newValue,
      source: newSource,
      asOf: clipMinute(newAsOf),
      fetchedAt: clipMinute(newFetchedAt),
      stale: newAsOf ? isStale(newAsOf, now) : null,
      provenance: "reported" as const,
    },
    ...(Object.keys(modelEstimate).length > 0 ? { modelEstimate } : {}),
    lifts: snow.lifts
      ? {
          open: snow.lifts.open,
          total: snow.lifts.total,
          source: snow.lifts.source,
          asOf: clipMinute(snow.lifts.asOf),
        }
      : null,
    isOpen: weather?.isOpen ?? null,
    surface: weather?.surface ?? null,
    temperatureC: snow.temperatureC,
    elevationM: snow.elevationM,
    temperatureSource: snow.temperatureSource,
    forecastNext24hCm:
      weather?.snowfallNext24HCm != null
        ? {
            value: weather.snowfallNext24HCm,
            source: "Open-Meteo forecast",
            asOf: clipMinute(weather.asOf),
            provenance: "model" as const,
          }
        : null,
  };
}

function buildShareUrlFromPatch(patch: ControlMapPatch): string {
  const saved = savedStore.getSnapshot();
  const hotel = hotelOf(saved);
  const origin = patch.useMyHotel
    ? (hotel?.coord ?? null)
    : patch.origin
      ? { lat: patch.origin.lat, lng: patch.origin.lng }
      : null;
  const search = serializeViewState({
    origin,
    mode: patch.mode ?? "bus",
    resortId: patch.resortId ?? null,
    rank: {
      sort: patch.sort ?? DEFAULT_RANK.sort,
      maxWalkMin: patch.maxWalkMin ?? DEFAULT_RANK.maxWalkMin,
      nightSkiing: patch.nightSkiing ?? DEFAULT_RANK.nightSkiing,
      hvPass: patch.hakubaValleyPass ?? DEFAULT_RANK.hvPass,
    },
    point: patch.destination
      ? { lat: patch.destination.lat, lng: patch.destination.lng }
      : null,
    stops: [],
    originId: patch.useMyHotel
      ? (hotel?.id ?? null)
      : (patch.origin?.id ?? null),
    pointId: patch.destination?.id ?? null,
    view: patch.view ?? null,
    area: patch.area ?? null,
    japan: patch.japanResortId ?? null,
  });
  const base =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://jp-ski-map.vercel.app";
  return `${base}/${search}`;
}

function previewJson(value: unknown): string {
  try {
    const raw = JSON.stringify(value, null, 2);
    return raw.length > 1400 ? `${raw.slice(0, 1400)}\n…` : raw;
  } catch {
    return String(value);
  }
}

export type CreateWebMcpToolsOptions = {
  /** Live map controller when running inside `MapShell`; omit on `/connect` Studio. */
  controller?: LiveMapController;
  /** Injectable fetch for unit tests; defaults to global `fetch`. */
  fetchImpl?: FetchLike;
  /** Whether to record executions into `agentTraceStore` (default true). */
  recordTrace?: boolean;
};

/**
 * Builds the 8 WebMCP tools with strict JSON Schemas, annotations, provenance,
 * and automatic trace recording.
 */
export function createWebMcpTools(
  options: CreateWebMcpToolsOptions = {},
): WebMcpToolDefinition[] {
  const fetchImpl = options.fetchImpl ?? fetch;
  const recordTrace = options.recordTrace ?? true;
  const controller = options.controller;

  /** Resolve origin coordinate: explicit input -> current map origin -> My hotel. */
  function resolveOrigin(rawOrigin?: unknown): {
    coord: Coord;
    name: string | null;
    source: "argument" | "map" | "my_hotel";
  } | null {
    if (rawOrigin !== undefined && rawOrigin !== null && rawOrigin !== "") {
      const parsed = parseCoordInput(rawOrigin);
      if (!parsed) return null;
      return { coord: parsed, name: null, source: "argument" };
    }
    const ctx = controller?.getContext();
    if (ctx?.origin) {
      return {
        coord: ctx.origin.coord,
        name: ctx.origin.name,
        source: "map",
      };
    }
    const hotel = hotelOf(savedStore.getSnapshot());
    if (hotel) {
      return {
        coord: hotel.coord,
        name: hotel.name,
        source: "my_hotel",
      };
    }
    return null;
  }

  /** Wrap tool execution with trace recording and uniform abort/error handling. */
  function wrapTool(
    spec: Omit<WebMcpToolDefinition, "execute">,
    handler: (
      input: Record<string, unknown>,
      context: WebMcpExecuteContext | undefined,
    ) => Promise<{
      result: unknown;
      summary: string;
      provenance: ProvenanceBadge[];
      mapDiff?: MapStateDiff[];
      shareUrl?: string;
      errorCode?: string;
    }>,
  ): WebMcpToolDefinition {
    return {
      ...spec,
      execute: async (input, context) => {
        const traceId = recordTrace
          ? agentTraceStore.beginCall(spec.name, spec.title, input)
          : null;
        try {
          const outcome = await handler(input, context);
          if (traceId) {
            agentTraceStore.finishCall(traceId, {
              status: outcome.errorCode
                ? context?.signal?.aborted
                  ? "cancelled"
                  : "error"
                : "done",
              summary: outcome.summary,
              outputPreview: previewJson(outcome.result),
              provenance: outcome.provenance,
              mapDiff: outcome.mapDiff,
              shareUrl: outcome.shareUrl,
              errorCode: outcome.errorCode,
            });
          }
          return outcome.result;
        } catch (err) {
          const aborted = Boolean(context?.signal?.aborted);
          const fallback = webMcpError(
            aborted ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
            err instanceof Error ? err.message : "Unexpected tool error",
            "Inform the user and retry if appropriate.",
          );
          if (traceId) {
            agentTraceStore.finishCall(traceId, {
              status: aborted ? "cancelled" : "error",
              summary: fallback.message,
              outputPreview: previewJson(fallback),
              errorCode: fallback.code,
            });
          }
          return fallback;
        }
      },
    };
  }

  const getMapContextTool = wrapTool(
    {
      name: "get_map_context",
      title: "Read current map & hotel context",
      description:
        "Read the skier's current browser context on Hakuba Ski Map: their saved 'My hotel' (kept locally in the browser), saved places, active starting point, selected resort, transport mode (bus/walk), filters, 3D table layer, and current Hakuba local time (JST). Call this first when the user says 'my hotel', 'from here', or refers to what is currently on the map.",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          nowJst: { type: "string" },
          myHotel: { type: ["object", "null"] },
          savedPlacesCount: { type: "number" },
          savedPlaces: { type: "array" },
          activeView: { type: ["object", "null"] },
          hakubaResortIds: { type: "array", items: { type: "string" } },
        },
        required: [
          "ok",
          "nowJst",
          "myHotel",
          "savedPlacesCount",
          "hakubaResortIds",
        ],
      },
      annotations: {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: false,
      },
    },
    async () => {
      const saved = savedStore.getSnapshot();
      const hotel = hotelOf(saved);
      const ctx = controller?.getContext() ?? null;
      const nowJst = nowInHakubaWallClock();
      const result = {
        ok: true as const,
        nowJst,
        timezone: "Asia/Tokyo",
        myHotel: hotel ? summarizeSavedPlace(hotel) : null,
        savedPlacesCount: saved.places.length,
        savedPlaces: saved.places.slice(0, 15).map(summarizeSavedPlace),
        activeView: ctx
          ? {
              mode: ctx.mode,
              origin: ctx.origin
                ? {
                    coord: formatCoordString(ctx.origin.coord),
                    name: ctx.origin.name,
                    id: ctx.origin.id,
                  }
                : null,
              resortId: ctx.resortId,
              japanResortId: ctx.japanResortId,
              destinationPoint: ctx.destinationPoint
                ? {
                    coord: formatCoordString(ctx.destinationPoint.coord),
                    name: ctx.destinationPoint.name,
                  }
                : null,
              rank: ctx.rank,
              view: ctx.view,
              area: ctx.area,
              projection: ctx.projection,
              layers: ctx.layers,
              departAt: ctx.departAt,
              freeOnly: ctx.freeOnly,
            }
          : null,
        hakubaResortIds: [...HAKUBA_RESORT_IDS],
      };
      const parts: string[] = [];
      if (hotel) parts.push(`My hotel: ${hotel.name}`);
      if (ctx?.resortId) parts.push(`Resort: ${ctx.resortId}`);
      if (ctx?.mode) parts.push(`Mode: ${ctx.mode}`);
      return {
        result,
        summary:
          parts.length > 0
            ? `Read local map context (${parts.join(" · ")})`
            : `Read local map context (${saved.places.length} saved places)`,
        provenance: [
          {
            kind: "local",
            label: "Browser local only",
            detail: hotel ? `My hotel: ${hotel.name}` : "Never leaves device",
          },
        ],
      };
    },
  );

  const searchPlaceTool = wrapTool(
    {
      name: "search_place",
      title: "Search hotels, stops, and ski resorts",
      description:
        "Search Hakuba Valley hotels, lodgings, shuttle bus stops, resorts, restaurants/onsen, or pasted Google Maps URLs to get coordinates ('lat,lng') and place IDs. Set includeJapan=true to also search every ski resort across Japan (e.g., Niseko, Nozawa Onsen, Furano, Shiga Kogen).",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Place name in English, Japanese, or Chinese, or a pasted Google Maps URL.",
          },
          near: {
            type: "string",
            description:
              "Optional 'lat,lng' coordinate to bias search proximity (defaults to current map origin or Hakuba village).",
          },
          category: {
            type: "string",
            enum: ["resorts", "stops", "food", "stays", "onsen"],
            description: "Optional category filter.",
          },
          includeJapan: {
            type: "boolean",
            description:
              "When true, includes nationwide Japan ski resorts outside Hakuba Valley.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Max results to return (default 5).",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          query: { type: "string" },
          results: { type: "array" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: true,
      },
    },
    async (input, context) => {
      const query = typeof input.query === "string" ? input.query.trim() : "";
      if (!query) {
        const err = webMcpError(
          "INVALID_INPUT",
          "query must be a non-empty string.",
          "Ask the user for a hotel, station, landmark, or resort name.",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }
      const includeJapan = Boolean(input.includeJapan);
      const outside = includeJapan ? null : outsidePlaceName(query);
      const category =
        typeof input.category === "string" &&
        VALID_CATEGORIES.has(input.category)
          ? (input.category as SearchCategory)
          : null;
      const limit = Math.min(
        10,
        Math.max(
          1,
          Number.isFinite(Number(input.limit)) ? Number(input.limit) : 5,
        ),
      );

      let nearCoord: Coord | null = null;
      if (
        input.near !== undefined &&
        input.near !== null &&
        input.near !== ""
      ) {
        nearCoord = parseCoordInput(input.near);
        if (!nearCoord) {
          const err = webMcpError(
            "INVALID_INPUT",
            `Invalid near coordinate: ${String(input.near)}`,
            "Pass near as 'lat,lng', for example '36.69877,137.86197'.",
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
      }

      const params = new URLSearchParams({ q: query });
      if (nearCoord) params.set("near", formatCoordString(nearCoord));
      if (category) params.set("category", category);
      if (includeJapan) params.set("japan", "true");

      const res = await fetchApiJson<Suggestion[]>(
        `/api/places/suggest?${params}`,
        fetchImpl,
        context?.signal,
      );
      if (!res.ok) {
        return {
          result: res,
          summary: res.message,
          provenance: [],
          errorCode: res.code,
        };
      }

      const list = Array.isArray(res.data) ? res.data : [];
      if (
        outside &&
        !list.some(
          (item) =>
            normalizeQuery(item.name).includes(outside) ||
            (item.nameJa && normalizeQuery(item.nameJa).includes(outside)),
        )
      ) {
        const err = webMcpError(
          "OUT_OF_SCOPE",
          `'${query}' appears to be outside Hakuba Valley.`,
          "Retry with includeJapan=true if searching for a Japanese ski resort outside Hakuba Valley, or ask for a Hakuba Valley location.",
        );
        return {
          result: err,
          summary: `Outside Hakuba scope: ${query}`,
          provenance: [],
          errorCode: err.code,
        };
      }

      if (list.length === 0) {
        const err = webMcpError(
          "NOT_FOUND",
          `No places matched '${query}'.`,
          "Try a shorter spelling, Japanese name, pasted Google Maps URL, or set includeJapan=true for ski resorts outside Hakuba.",
        );
        return {
          result: err,
          summary: `No place matches for “${query}”`,
          provenance: [],
          errorCode: err.code,
        };
      }

      const trimmed = list.slice(0, limit).map((item) => ({
        id: item.id,
        name: item.name,
        ...(item.nameJa ? { nameJa: item.nameJa } : {}),
        kind: item.kind,
        coord: formatCoordString(item.coord),
        ...(item.detail ? { detail: item.detail } : {}),
        ...(item.distanceM != null ? { distanceM: item.distanceM } : {}),
        source: item.source,
      }));

      return {
        result: {
          ok: true as const,
          query,
          count: trimmed.length,
          results: trimmed,
        },
        summary: `Found ${trimmed.length} place${trimmed.length === 1 ? "" : "s"} for “${query}” (top: ${trimmed[0].name})`,
        provenance: [
          {
            kind: "catalog",
            label: "Hakuba place index & OSM",
            detail: `${trimmed.length} results`,
          },
        ],
      };
    },
  );

  const getSnowConditionsTool = wrapTool(
    {
      name: "get_snow_conditions",
      title: "Get snow reports & forecasts",
      description:
        "Get current snow depth, reported new snow, lift status, and forecast for Hakuba Valley's 10 resorts, OR for any nationwide Japan ski resort by passing japanResortId. Strictly separates resort-reported snow from Open-Meteo model estimates (value=null means not reported — never treat null as 0 cm or report a model estimate as an official resort report). Always cite source and asOf time.",
      inputSchema: {
        type: "object",
        properties: {
          resortId: {
            type: "string",
            description:
              "Optional Hakuba resort ID to filter to one resort (e.g. 'happo-one', 'tsugaike', 'cortina'). Omit for all 10 Hakuba resorts.",
          },
          japanResortId: {
            type: "string",
            description:
              "Optional nationwide Japan resort ID (from search_place with includeJapan=true) to fetch its snow forecast.",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          region: { type: "string" },
          resorts: { type: "array" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: true,
      },
    },
    async (input, context) => {
      const japanResortId =
        typeof input.japanResortId === "string" && input.japanResortId.trim()
          ? input.japanResortId.trim()
          : null;

      if (japanResortId) {
        const res = await fetchApiJson<JapanForecast>(
          `/api/japan/resorts/${encodeURIComponent(japanResortId)}/forecast`,
          fetchImpl,
          context?.signal,
        );
        if (!res.ok) {
          return {
            result: res,
            summary: res.message,
            provenance: [],
            errorCode: res.code,
          };
        }
        const f = res.data;
        const result = {
          ok: true as const,
          region: "japan",
          resortId: f.resortId,
          waiting: f.waiting,
          hoursSource: f.hoursSource,
          hoursAsOf: clipMinute(f.hoursAsOf),
          days: f.days.slice(0, 5),
          wind: f.wind ?? null,
          baseTemp: f.baseTemp ?? null,
          note: "Forecast figures are model estimates (Open-Meteo); cite hoursSource and hoursAsOf.",
        };
        return {
          result,
          summary: `Loaded Japan resort forecast for ${f.resortId} (${f.days.length} ski days)`,
          provenance: [
            {
              kind: "model",
              label: f.hoursSource ?? "Open-Meteo forecast",
              detail: clipMinute(f.hoursAsOf) ?? undefined,
            },
          ],
        };
      }

      const filterId =
        typeof input.resortId === "string" && input.resortId.trim()
          ? input.resortId.trim().toLowerCase()
          : null;

      if (
        filterId &&
        !(HAKUBA_RESORT_IDS as readonly string[]).includes(filterId)
      ) {
        const err = webMcpError(
          "NOT_FOUND",
          `Unknown Hakuba resortId '${filterId}'.`,
          `Use one of: ${HAKUBA_RESORT_IDS.join(", ")}. For resorts outside Hakuba Valley, pass japanResortId instead.`,
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }

      const [snowRes, weatherRes] = await Promise.all([
        fetchApiJson<ResortSnow[]>(
          "/api/snow/resorts",
          fetchImpl,
          context?.signal,
        ),
        fetchApiJson<WeatherSnapshot>(
          "/api/weather",
          fetchImpl,
          context?.signal,
        ),
      ]);

      if (!snowRes.ok) {
        return {
          result: snowRes,
          summary: snowRes.message,
          provenance: [],
          errorCode: snowRes.code,
        };
      }

      const now = new Date();
      const weatherByResort = new Map(
        (weatherRes.ok ? weatherRes.data.resorts : []).map((w) => [
          w.resortId,
          w,
        ]),
      );
      const records = snowRes.data
        .filter((r) => !filterId || r.resortId === filterId)
        .map((r) => formatSnowRecord(r, weatherByResort.get(r.resortId), now));

      if (records.length === 0) {
        const err = webMcpError(
          "NO_DATA",
          "No snow report records are available right now.",
          "Inform the user that snow reports could not be loaded.",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }

      const reportedCount = records.filter(
        (r) => r.depthCm.value != null || r.newSnowCm.value != null,
      ).length;
      const latestReportedAsOf = records
        .map((r) => r.newSnowCm.asOf ?? r.depthCm.asOf)
        .filter((x): x is string => Boolean(x))
        .sort()
        .at(-1);

      const provenance: ProvenanceBadge[] = [];
      if (reportedCount > 0) {
        provenance.push({
          kind: "reported",
          label: `Resort reports (${reportedCount}/${records.length})`,
          detail: latestReportedAsOf
            ? `asOf ${latestReportedAsOf} JST`
            : undefined,
        });
      }
      if (records.some((r) => "modelEstimate" in r || r.forecastNext24hCm)) {
        provenance.push({
          kind: "model",
          label: "Open-Meteo model / forecast",
        });
      }

      const bestNew = [...records]
        .filter((r) => r.newSnowCm.value != null)
        .sort(
          (a, b) => (b.newSnowCm.value ?? -1) - (a.newSnowCm.value ?? -1),
        )[0];

      return {
        result: {
          ok: true as const,
          region: "hakuba-valley",
          count: records.length,
          reportedResorts: reportedCount,
          guidance:
            "Cite each figure's source and asOf time. Never present modelEstimate as resort-reported snow, and treat null as 'not reported' (never 0 cm).",
          resorts: records,
        },
        summary: filterId
          ? `Checked snow at ${filterId}${records[0].newSnowCm.value != null ? ` (+${records[0].newSnowCm.value} cm new)` : ""}`
          : bestNew
            ? `Checked Hakuba snow (${reportedCount}/${records.length} reported; top new snow: ${bestNew.resortId} +${bestNew.newSnowCm.value} cm)`
            : `Checked Hakuba snow (${reportedCount}/${records.length} resorts reporting)`,
        provenance,
      };
    },
  );

  const rankResortsTool = wrapTool(
    {
      name: "rank_resorts",
      title: "Rank Hakuba ski resorts",
      description:
        "Rank the 10 Hakuba Valley ski resorts from an origin by one criterion (new_snow, snow_depth, walk_time, lifts_open, runs, area, run_length, vertical) with optional filters for night skiing, Hakuba Valley Pass, or max walk time. If origin is omitted, automatically uses the active map origin or the user's saved 'My hotel'.",
      inputSchema: {
        type: "object",
        properties: {
          origin: {
            type: "string",
            description:
              "Optional 'lat,lng' starting coordinate. Omit to automatically use the map's current origin or saved My hotel.",
          },
          sort: {
            type: "string",
            enum: [
              "new_snow",
              "snow_depth",
              "walk_time",
              "lifts_open",
              "runs",
              "area",
              "run_length",
              "vertical",
            ],
            description: "Ranking criterion (default 'new_snow').",
          },
          nightSkiing: {
            type: "boolean",
            description: "Only include resorts with night skiing.",
          },
          hakubaValleyPass: {
            type: "boolean",
            description: "Only include resorts on the Hakuba Valley Pass.",
          },
          maxWalkMin: {
            type: "integer",
            minimum: 1,
            maximum: 240,
            description: "Maximum walking time in minutes.",
          },
          top: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Number of top resorts to return (default 5).",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          sort: { type: "string" },
          originUsed: { type: "string" },
          resorts: { type: "array" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: true,
      },
    },
    async (input, context) => {
      const sortRaw = typeof input.sort === "string" ? input.sort : "new_snow";
      if (!VALID_SORTS.has(sortRaw)) {
        const err = webMcpError(
          "INVALID_INPUT",
          `Unsupported sort '${sortRaw}'.`,
          `Use one of: ${[...VALID_SORTS].join(", ")}.`,
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }
      const sort = sortRaw as SortKey;
      const originResolved = resolveOrigin(input.origin);
      if (!originResolved) {
        const err = webMcpError(
          "INVALID_INPUT",
          "No valid starting origin was provided, and no My hotel or map origin is set.",
          "Call search_place for the user's hotel or station first, then pass its coord as origin.",
        );
        return {
          result: err,
          summary: "Missing starting origin for ranking",
          provenance: [],
          errorCode: err.code,
        };
      }
      if (!isInsideHakubaScope(originResolved.coord)) {
        const err = webMcpError(
          "OUT_OF_SCOPE",
          `Origin ${formatCoordString(originResolved.coord)} is outside Hakuba Valley.`,
          "Use a Hakuba Valley hotel, station, or landmark coordinate.",
        );
        return {
          result: err,
          summary: "Origin outside Hakuba Valley",
          provenance: [],
          errorCode: err.code,
        };
      }

      const params = new URLSearchParams({
        from: formatCoordString(originResolved.coord),
        sort,
      });
      if (input.nightSkiing === true) params.set("nightSkiing", "true");
      if (input.hakubaValleyPass === true)
        params.set("hakubaValleyPass", "true");
      if (
        input.maxWalkMin !== undefined &&
        input.maxWalkMin !== null &&
        Number(input.maxWalkMin) > 0
      ) {
        params.set("maxWalkMin", String(Math.round(Number(input.maxWalkMin))));
      }
      const top = Math.min(
        10,
        Math.max(1, Number.isFinite(Number(input.top)) ? Number(input.top) : 5),
      );

      const res = await fetchApiJson<RankedResort[]>(
        `/api/rank?${params}`,
        fetchImpl,
        context?.signal,
      );
      if (!res.ok) {
        return {
          result: res,
          summary: res.message,
          provenance: [],
          errorCode: res.code,
        };
      }

      if (res.data.length === 0) {
        const err = webMcpError(
          "NOT_FOUND",
          "No Hakuba resorts matched those filters.",
          "Relax maxWalkMin, nightSkiing, or hakubaValleyPass and try again.",
        );
        return {
          result: err,
          summary: "No resorts matched filters",
          provenance: [],
          errorCode: err.code,
        };
      }

      const sliced = res.data.slice(0, top).map((r) => ({
        rank: r.rank,
        resortId: r.resortId,
        name: r.name,
        sortValue: r.sortValue,
        walkMin: roundMin(r.walkS),
        walkKm:
          r.walkDistanceM != null
            ? Math.round((r.walkDistanceM / 1000) * 100) / 100
            : null,
        reportedDepthCm: r.snow?.depthCm?.reported ?? null,
        reportedNewSnowCm: r.snow?.newSnowCm?.reported ?? null,
        snowAsOf: clipMinute(r.snow?.asOf),
        liftsOpen: r.snow?.lifts?.open ?? null,
        liftsTotal: r.snow?.lifts?.total ?? null,
        modelFallback: r.modelFallback ?? null,
      }));

      const provenance: ProvenanceBadge[] = [
        {
          kind:
            sort === "new_snow" ||
            sort === "snow_depth" ||
            sort === "lifts_open"
              ? "reported"
              : "routing",
          label: `Ranked by ${sort}`,
          detail:
            originResolved.source === "my_hotel"
              ? `from My hotel (${originResolved.name ?? "saved"})`
              : originResolved.source === "map"
                ? `from ${originResolved.name ?? "map start"}`
                : formatCoordString(originResolved.coord),
        },
      ];
      if (originResolved.source === "my_hotel") {
        provenance.push({ kind: "local", label: "My hotel (local)" });
      }

      return {
        result: {
          ok: true as const,
          sort,
          originUsed: formatCoordString(originResolved.coord),
          originSource: originResolved.source,
          resorts: sliced,
        },
        summary: `Ranked top ${sliced.length} resorts by ${sort} (#1: ${sliced[0].name})`,
        provenance,
      };
    },
  );

  const getNextBusesTool = wrapTool(
    {
      name: "get_next_buses",
      title: "Check Hakuba shuttle schedules",
      description:
        "Find the next Hakuba Valley shuttle buses from an origin to resorts (or to a specific destination coordinate, or all lines at a named stopId). Defaults to the map's current origin or 'My hotel' and current Hakuba time (JST). Always note whether times are 'published' or 'expected' (last season's timetable), and for untimed stops mention departsFrom.",
      inputSchema: {
        type: "object",
        properties: {
          origin: {
            type: "string",
            description:
              "Optional 'lat,lng' origin. Omit to use current map origin or saved My hotel.",
          },
          originName: {
            type: "string",
            description:
              "Optional hotel/place name so its own pickup stop counts as 0 min walk.",
          },
          at: {
            type: "string",
            description:
              "Optional departure time in Japan time (e.g. '2027-01-20T08:00' or ISO 8601). Defaults to now in JST.",
          },
          resortId: {
            type: "string",
            description: "Optional Hakuba resort ID to filter bus options.",
          },
          destinationCoord: {
            type: "string",
            description:
              "Optional 'lat,lng' destination for bus-to-place & transfer journeys (e.g. back to a station or hotel).",
          },
          stopId: {
            type: "string",
            description:
              "Optional bus stop ID (e.g. 'stop-hotel-hakuba') to list all lines serving that stop.",
          },
          freeOnly: {
            type: "boolean",
            description: "Only return free shuttle lines.",
          },
          perResort: {
            type: "integer",
            minimum: 1,
            maximum: 3,
            description: "Options per resort (default 2, max 3).",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          basis: { type: "string" },
          atJst: { type: "string" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: false,
      },
    },
    async (input, context) => {
      const atWall = normalizeHakubaTime(
        typeof input.at === "string" ? input.at : undefined,
      );
      if (!atWall) {
        const err = webMcpError(
          "INVALID_INPUT",
          `Invalid time format '${String(input.at)}'.`,
          "Pass `at` as 'YYYY-MM-DDTHH:mm' in Japan time (e.g. '2027-01-20T08:00').",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }
      const atIso = `${atWall}:00+09:00`;

      // Mode A: lines serving one specific bus stop
      if (typeof input.stopId === "string" && input.stopId.trim()) {
        const stopId = input.stopId.trim();
        const res = await fetchApiJson<StopLines>(
          `/api/bus/stops/${encodeURIComponent(stopId)}/lines?at=${encodeURIComponent(atIso)}`,
          fetchImpl,
          context?.signal,
        );
        if (!res.ok) {
          return {
            result: res,
            summary: res.message,
            provenance: [],
            errorCode: res.code,
          };
        }
        const stop = res.data;
        const result = {
          ok: true as const,
          mode: "stop_lines" as const,
          atJst: atWall,
          stopId: stop.stopId,
          stopName: stop.name,
          basis: stop.basis,
          lines: stop.lines.map((l) => ({
            routeId: l.routeId,
            routeName: l.name,
            toward: l.toward,
            rule: l.rule,
            nextTimes: l.nextTimes,
            lastTime: l.lastTime,
            freeWithPass: l.freeWithPass,
            adultJpy: l.adultJpy,
          })),
        };
        return {
          result,
          summary: `Checked ${stop.lines.length} shuttle lines at ${stop.name}`,
          provenance: [
            {
              kind: stop.basis === "published" ? "published" : "expected",
              label:
                stop.basis === "published"
                  ? "Published timetable"
                  : "Expected timetable (last season)",
              detail: atWall,
            },
          ],
        };
      }

      const originResolved = resolveOrigin(input.origin);
      if (!originResolved) {
        const err = webMcpError(
          "INVALID_INPUT",
          "No starting origin provided and no My hotel or map origin is set.",
          "Call search_place for the user's hotel or landmark first, then pass its coord as origin.",
        );
        return {
          result: err,
          summary: "Missing origin for shuttle query",
          provenance: [],
          errorCode: err.code,
        };
      }
      if (!isInsideHakubaScope(originResolved.coord)) {
        const err = webMcpError(
          "OUT_OF_SCOPE",
          `Origin ${formatCoordString(originResolved.coord)} is outside Hakuba Valley.`,
          "Hakuba shuttle schedules only cover Hakuba Valley and Omachi.",
        );
        return {
          result: err,
          summary: "Origin outside shuttle area",
          provenance: [],
          errorCode: err.code,
        };
      }

      const originName =
        typeof input.originName === "string" && input.originName.trim()
          ? input.originName.trim()
          : originResolved.name;
      const freeOnly = input.freeOnly === true;

      // Mode B: door-to-door buses to a specific coordinate (direct + transfer journeys)
      if (
        typeof input.destinationCoord === "string" &&
        input.destinationCoord.trim()
      ) {
        const dest = parseCoordInput(input.destinationCoord);
        if (!dest || !isInsideHakubaScope(dest)) {
          const err = webMcpError(
            dest ? "OUT_OF_SCOPE" : "INVALID_INPUT",
            dest
              ? "Destination coordinate is outside Hakuba Valley."
              : `Invalid destinationCoord '${input.destinationCoord}'.`,
            "Pass a Hakuba Valley coordinate as 'lat,lng'.",
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
        const params = new URLSearchParams({
          from: formatCoordString(originResolved.coord),
          to: formatCoordString(dest),
          at: atIso,
        });
        if (originName) params.set("name", originName);
        if (freeOnly) params.set("freeOnly", "true");

        const [directRes, journeyRes] = await Promise.all([
          fetchApiJson<PlaceBusResult>(
            `/api/bus/to-place?${params}`,
            fetchImpl,
            context?.signal,
          ),
          fetchApiJson<JourneyResult>(
            `/api/bus/journeys?${params}`,
            fetchImpl,
            context?.signal,
          ),
        ]);
        if (!directRes.ok) {
          return {
            result: directRes,
            summary: directRes.message,
            provenance: [],
            errorCode: directRes.code,
          };
        }
        const direct = directRes.data;
        const transfers = journeyRes.ok
          ? journeyRes.data.journeys.slice(0, 3)
          : [];
        const result = {
          ok: true as const,
          mode: "to_place" as const,
          atJst: atWall,
          status: direct.status,
          basis: direct.basis,
          directOptions: direct.options.slice(0, 3).map((o) => ({
            route: o.routeName,
            boardStop: o.boardStopName,
            walkMin: roundMin(o.walkS),
            departs: clipMinute(o.departsAt),
            departsFrom: o.firstStopName,
            arrives: clipMinute(o.arrivesAt),
            rideMin: roundMin(o.rideS),
            timed: o.timed,
            freeWithPass: o.freeWithPass,
            adultJpy: o.adultJpy,
          })),
          transferJourneysCount: transfers.length,
        };
        return {
          result,
          summary: `Found ${result.directOptions.length} direct & ${transfers.length} transfer shuttles at ${atWall.slice(11)} JST`,
          provenance: [
            {
              kind: direct.basis === "published" ? "published" : "expected",
              label:
                direct.basis === "published"
                  ? "Published timetable"
                  : "Expected timetable",
              detail: atWall,
            },
          ],
        };
      }

      // Mode C: shuttle options to Hakuba resorts
      const params = new URLSearchParams({
        from: formatCoordString(originResolved.coord),
        at: atIso,
      });
      if (originName) params.set("name", originName);
      if (freeOnly) params.set("freeOnly", "true");

      const res = await fetchApiJson<BusResult>(
        `/api/bus/options?${params}`,
        fetchImpl,
        context?.signal,
      );
      if (!res.ok) {
        return {
          result: res,
          summary: res.message,
          provenance: [],
          errorCode: res.code,
        };
      }

      const bus = res.data;
      const filterResort =
        typeof input.resortId === "string" && input.resortId.trim()
          ? input.resortId.trim().toLowerCase()
          : null;
      const perResort = Math.min(
        3,
        Math.max(
          1,
          Number.isFinite(Number(input.perResort))
            ? Number(input.perResort)
            : 2,
        ),
      );

      const resorts = bus.resorts
        .filter((r) => !filterResort || r.resortId === filterResort)
        .map((r) => ({
          resortId: r.resortId,
          options: r.options.slice(0, perResort).map((o) => ({
            routeId: o.routeId,
            route: o.routeName,
            boardStopId: o.boardStopId,
            boardStop: o.boardStopName,
            walkMin: roundMin(o.walkS),
            departs: clipMinute(o.departsAt),
            departsFrom: o.firstStopName,
            arrives: clipMinute(o.arrivesAt),
            rideMin: roundMin(o.rideS),
            timed: o.timed,
            freeWithPass: o.freeWithPass,
            adultJpy: o.adultJpy,
          })),
        }))
        .filter((r) => r.options.length > 0);

      if (bus.status === "no_service" || resorts.length === 0) {
        const code: WebMcpErrorCode =
          bus.code === "SERVICE_ENDED" ? "SERVICE_ENDED" : "NO_DATA";
        const err = webMcpError(
          code,
          bus.message ??
            (code === "SERVICE_ENDED"
              ? `No more shuttles after ${atWall} JST.`
              : `No shuttle service found for ${atWall} JST.`),
          bus.nextServiceDate
            ? `Next shuttle service date is ${bus.nextServiceDate}. Retry with at='${bus.nextServiceDate}T08:00'.`
            : "Try an earlier morning time (e.g. 08:00 JST) or check walking routes.",
        );
        return {
          result: {
            ...err,
            basis: bus.basis,
            nextServiceDate: bus.nextServiceDate,
          },
          summary: err.message,
          provenance: [
            {
              kind: bus.basis === "published" ? "published" : "expected",
              label:
                bus.basis === "published"
                  ? "Published timetable"
                  : "Expected timetable",
              detail: atWall,
            },
          ],
          errorCode: err.code,
        };
      }

      const firstOpt = resorts[0].options[0];
      const provenance: ProvenanceBadge[] = [
        {
          kind: bus.basis === "published" ? "published" : "expected",
          label:
            bus.basis === "published"
              ? "Published timetable"
              : "Expected timetable (last season)",
          detail: atWall,
        },
      ];
      if (originResolved.source === "my_hotel") {
        provenance.push({ kind: "local", label: "My hotel (local)" });
      }

      return {
        result: {
          ok: true as const,
          mode: "resorts" as const,
          atJst: atWall,
          status: bus.status,
          basis: bus.basis,
          newerSourcePending: bus.newerSourcePending,
          nextServiceDate: bus.nextServiceDate,
          originUsed: formatCoordString(originResolved.coord),
          note: "Bus times are timetable estimates. For untimed stops (timed=false), departs is at departsFrom, not boardStop.",
          resorts,
        },
        summary: filterResort
          ? `Next bus to ${filterResort}: ${firstOpt.route} at ${firstOpt.departs?.slice(11) ?? "?"} from ${firstOpt.boardStop}`
          : `Found shuttles to ${resorts.length} resorts (earliest: ${firstOpt.route} at ${firstOpt.departs?.slice(11) ?? "?"})`,
        provenance,
      };
    },
  );

  const getWalkingRouteTool = wrapTool(
    {
      name: "get_walking_route",
      title: "Calculate walking route & ETA",
      description:
        "Compute the walking route, ETA (minutes), and distance (km) in Hakuba Valley using Valhalla/OSM. Origin defaults to the map's current origin or saved 'My hotel'. Destination can be a Hakuba resort ID (e.g. 'happo-one') or a 'lat,lng' coordinate.",
      inputSchema: {
        type: "object",
        properties: {
          origin: {
            type: "string",
            description:
              "Optional 'lat,lng' starting point. Omit to use current map origin or saved My hotel.",
          },
          destination: {
            type: "string",
            description:
              "Hakuba resort ID (e.g. 'happo-one', 'goryu') OR 'lat,lng' coordinate.",
          },
        },
        required: ["destination"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          durationMin: { type: "number" },
          distanceKm: { type: "number" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: false,
      },
    },
    async (input, context) => {
      const originResolved = resolveOrigin(input.origin);
      if (!originResolved) {
        const err = webMcpError(
          "INVALID_INPUT",
          "No starting origin provided and no My hotel or map origin is set.",
          "Call search_place first or ask the user for their starting hotel/landmark.",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }
      if (!isInsideHakubaScope(originResolved.coord)) {
        const err = webMcpError(
          "OUT_OF_SCOPE",
          "Origin coordinate is outside Hakuba Valley.",
          "Walking routes are available only within Hakuba Valley.",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }

      const rawDest =
        typeof input.destination === "string" ? input.destination.trim() : "";
      if (!rawDest) {
        const err = webMcpError(
          "INVALID_INPUT",
          "destination is required (a resort ID or 'lat,lng').",
          `Pass a resort ID (${HAKUBA_RESORT_IDS.join(", ")}) or a 'lat,lng' coordinate.`,
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }

      let destCoord = parseCoordInput(rawDest);
      let destEntrance: string | null = null;
      let destLabel = rawDest;

      if (!destCoord) {
        const id = rawDest.toLowerCase();
        let resorts = controller?.getContext().resorts ?? [];
        if (resorts.length === 0) {
          const rRes = await fetchApiJson<Resort[]>(
            "/api/resorts",
            fetchImpl,
            context?.signal,
          );
          if (rRes.ok) resorts = rRes.data;
        }
        const matched = resorts.find((r) => r.id === id);
        if (!matched || matched.accessPoints.length === 0) {
          const err = webMcpError(
            "NOT_FOUND",
            `Could not resolve destination '${rawDest}'.`,
            `Use a Hakuba resort ID (${HAKUBA_RESORT_IDS.join(", ")}) or call search_place to get 'lat,lng'.`,
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
        // Pick closest access point by Euclidean distance when multiple exist
        const nearest = [...matched.accessPoints].sort((a, b) => {
          const da = Math.hypot(
            a.coord.lat - originResolved.coord.lat,
            a.coord.lng - originResolved.coord.lng,
          );
          const db = Math.hypot(
            b.coord.lat - originResolved.coord.lat,
            b.coord.lng - originResolved.coord.lng,
          );
          return da - db;
        })[0];
        destCoord = nearest.coord;
        destEntrance = nearest.name.en;
        destLabel = matched.name.en;
      }

      if (!isInsideHakubaScope(destCoord)) {
        const err = webMcpError(
          "OUT_OF_SCOPE",
          "Destination coordinate is outside Hakuba Valley.",
          "Walking routes are available only within Hakuba Valley.",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }

      const routeRes = await fetchApiJson<Route>(
        `/api/route?mode=walk&from=${formatCoordString(originResolved.coord)}&to=${formatCoordString(destCoord)}`,
        fetchImpl,
        context?.signal,
      );
      if (!routeRes.ok) {
        return {
          result: routeRes,
          summary: routeRes.message,
          provenance: [],
          errorCode: routeRes.code,
        };
      }

      const r = routeRes.data;
      const durationMin = roundMin(r.durationS) ?? 0;
      const distanceKm = Math.round((r.distanceM / 1000) * 100) / 100;

      return {
        result: {
          ok: true as const,
          mode: "walk" as const,
          originUsed: formatCoordString(originResolved.coord),
          destination: destLabel,
          ...(destEntrance ? { destinationEntrance: destEntrance } : {}),
          durationMin,
          distanceKm,
          summary: r.summary ?? null,
          isEstimate: r.isEstimate,
        },
        summary: `Walk to ${destLabel}: ~${durationMin} min (${distanceKm} km)`,
        provenance: [
          {
            kind: "routing",
            label: "Valhalla · OpenStreetMap",
            detail: `~${durationMin} min · ${distanceKm} km`,
          },
        ],
      };
    },
  );

  const controlMapTool = wrapTool(
    {
      name: "control_map",
      title: "Show routes, pins, and layers on the live map",
      description:
        "Actuate the live Hakuba Ski Map UI right in front of the user (just like Google Maps Ask). Use this after answering or finding options so the user sees the route, resort card, pinned place, 3D terrain table, or live snow/lift/bus projection on screen. Reversible with one-click Undo. Provide a short plain-language `reason` describing what you are showing.",
      inputSchema: {
        type: "object",
        properties: {
          useMyHotel: {
            type: "boolean",
            description:
              "Set the trip starting point to the user's locally saved 'My hotel'.",
          },
          origin: {
            type: "object",
            description: "Set the trip starting point explicitly.",
            properties: {
              lat: { type: "number" },
              lng: { type: "number" },
              name: { type: "string" },
              id: { type: "string" },
            },
            required: ["lat", "lng"],
          },
          mode: {
            type: "string",
            enum: ["bus", "walk"],
            description: "Switch between Shuttle Bus and Walk mode.",
          },
          resortId: {
            type: "string",
            description:
              "Select or open a Hakuba Valley resort (e.g. 'happo-one', 'tsugaike', 'cortina', 'goryu', 'hakuba47', 'iwatake', 'norikura', 'jigatake', 'kashimayari', 'sanosaka').",
          },
          japanResortId: {
            type: "string",
            description:
              "Open a nationwide Japan ski resort outside Hakuba Valley (ID from search_place with includeJapan=true).",
          },
          pin: {
            type: "object",
            description:
              "Drop an interactive pin card on a specific coordinate/place.",
            properties: {
              lat: { type: "number" },
              lng: { type: "number" },
              name: { type: "string" },
              id: { type: "string" },
            },
            required: ["lat", "lng"],
          },
          destination: {
            type: "object",
            description:
              "Set a custom destination point (e.g., a station, restaurant, or hotel) for routing.",
            properties: {
              lat: { type: "number" },
              lng: { type: "number" },
              name: { type: "string" },
              id: { type: "string" },
            },
            required: ["lat", "lng"],
          },
          sort: {
            type: "string",
            enum: ["new_snow", "snow_depth", "walk_time", "lifts_open"],
            description: "Sort the resort ranking panel.",
          },
          nightSkiing: {
            type: "boolean",
            description: "Filter ranking to resorts with night skiing.",
          },
          hakubaValleyPass: {
            type: "boolean",
            description: "Filter ranking to Hakuba Valley Pass resorts.",
          },
          maxWalkMin: {
            type: ["integer", "null"],
            description: "Max walk filter in minutes, or null to clear.",
          },
          view: {
            type: "string",
            enum: ["table", "field"],
            description:
              "Switch between 'table' (3D terrain model) and 'field' (2D flat navigation map).",
          },
          area: {
            type: ["string", "null"],
            description:
              "Close-up Hakuba resort ID on the 3D table, or null for whole valley.",
          },
          projection: {
            type: ["string", "null"],
            enum: ["air", "snow", "lifts", "buses", "sun", null],
            description:
              "Turn on a live 3D table projection layer ('air', 'snow', 'lifts', 'buses', 'sun'), or null to clear.",
          },
          busLines: {
            type: "boolean",
            description: "Show or hide shuttle bus lines overlay on the map.",
          },
          cams: {
            type: "boolean",
            description: "Show or hide live resort webcam pins on the map.",
          },
          departAt: {
            type: "string",
            description: "Set bus departure time in JST ('YYYY-MM-DDTHH:mm').",
          },
          freeOnly: {
            type: "boolean",
            description: "Filter shuttle panel to free shuttles only.",
          },
          reason: {
            type: "string",
            description:
              "Short human-readable explanation shown in the map's Agent Activity pill (e.g. 'Showing earliest shuttle to Happo-One').",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          applied: { type: "boolean" },
          shareUrl: { type: "string" },
          changes: { type: "array" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: false,
        consequentialHint: false,
        untrustedContentHint: false,
      },
    },
    async (input) => {
      const patch: ControlMapPatch = {};

      if (input.useMyHotel === true) {
        const hotel = hotelOf(savedStore.getSnapshot());
        if (!hotel) {
          const err = webMcpError(
            "NOT_FOUND",
            "No 'My hotel' is saved in this browser yet.",
            "Ask the user which hotel they are staying at, call search_place, and pass its coord as origin.",
          );
          return {
            result: err,
            summary: err.message,
            provenance: [{ kind: "local", label: "Browser local only" }],
            errorCode: err.code,
          };
        }
        patch.useMyHotel = true;
      }

      if (input.origin !== undefined) {
        if (input.origin === null) {
          patch.origin = null;
        } else {
          const coord = parseCoordInput(input.origin);
          if (!coord) {
            const err = webMcpError(
              "INVALID_INPUT",
              "origin must include valid numeric lat and lng.",
              "Pass origin as { lat, lng, name? }.",
            );
            return {
              result: err,
              summary: err.message,
              provenance: [],
              errorCode: err.code,
            };
          }
          const raw = input.origin as Record<string, unknown>;
          patch.origin = {
            ...coord,
            ...(typeof raw.name === "string" ? { name: raw.name } : {}),
            ...(typeof raw.id === "string" ? { id: raw.id } : {}),
          };
        }
      }

      if (input.mode === "bus" || input.mode === "walk") {
        patch.mode = input.mode;
      } else if (input.mode !== undefined) {
        const err = webMcpError(
          "INVALID_INPUT",
          `Invalid mode '${String(input.mode)}'.`,
          "Use 'bus' or 'walk'.",
        );
        return {
          result: err,
          summary: err.message,
          provenance: [],
          errorCode: err.code,
        };
      }

      if (typeof input.resortId === "string" && input.resortId.trim()) {
        const id = input.resortId.trim().toLowerCase();
        if (!(HAKUBA_RESORT_IDS as readonly string[]).includes(id)) {
          const err = webMcpError(
            "NOT_FOUND",
            `Unknown Hakuba resortId '${id}'.`,
            `Use one of: ${HAKUBA_RESORT_IDS.join(", ")}, or use japanResortId for resorts outside Hakuba.`,
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
        patch.resortId = id;
      } else if (input.resortId === null) {
        patch.resortId = null;
      }

      if (
        typeof input.japanResortId === "string" &&
        input.japanResortId.trim()
      ) {
        patch.japanResortId = input.japanResortId.trim();
      } else if (input.japanResortId === null) {
        patch.japanResortId = null;
      }

      if (input.pin !== undefined) {
        if (input.pin === null) {
          patch.pin = null;
        } else {
          const coord = parseCoordInput(input.pin);
          if (!coord) {
            const err = webMcpError(
              "INVALID_INPUT",
              "pin must include valid numeric lat and lng.",
              "Pass pin as { lat, lng, name? }.",
            );
            return {
              result: err,
              summary: err.message,
              provenance: [],
              errorCode: err.code,
            };
          }
          const raw = input.pin as Record<string, unknown>;
          patch.pin = {
            ...coord,
            ...(typeof raw.name === "string" ? { name: raw.name } : {}),
            ...(typeof raw.id === "string" ? { id: raw.id } : {}),
          };
        }
      }

      if (input.destination !== undefined) {
        if (input.destination === null) {
          patch.destination = null;
        } else {
          const coord = parseCoordInput(input.destination);
          if (!coord) {
            const err = webMcpError(
              "INVALID_INPUT",
              "destination must include valid numeric lat and lng.",
              "Pass destination as { lat, lng, name? }.",
            );
            return {
              result: err,
              summary: err.message,
              provenance: [],
              errorCode: err.code,
            };
          }
          const raw = input.destination as Record<string, unknown>;
          patch.destination = {
            ...coord,
            ...(typeof raw.name === "string" ? { name: raw.name } : {}),
            ...(typeof raw.id === "string" ? { id: raw.id } : {}),
          };
        }
      }

      if (typeof input.sort === "string") {
        if ((SORT_KEYS as readonly string[]).includes(input.sort)) {
          patch.sort = input.sort as (typeof SORT_KEYS)[number];
        } else {
          const err = webMcpError(
            "INVALID_INPUT",
            `Unsupported web sort '${input.sort}'.`,
            `Use one of: ${SORT_KEYS.join(", ")}.`,
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
      }

      if (typeof input.nightSkiing === "boolean")
        patch.nightSkiing = input.nightSkiing;
      if (typeof input.hakubaValleyPass === "boolean")
        patch.hakubaValleyPass = input.hakubaValleyPass;
      if (input.maxWalkMin === null) patch.maxWalkMin = null;
      else if (typeof input.maxWalkMin === "number" && input.maxWalkMin > 0)
        patch.maxWalkMin = Math.round(input.maxWalkMin);

      if (input.view === "table" || input.view === "field") {
        patch.view = input.view;
      }
      if (input.area === null) {
        patch.area = null;
      } else if (typeof input.area === "string" && input.area.trim()) {
        const id = input.area.trim().toLowerCase();
        if (!(HAKUBA_RESORT_IDS as readonly string[]).includes(id)) {
          const err = webMcpError(
            "NOT_FOUND",
            `Unknown Hakuba area '${id}'.`,
            `Use one of: ${HAKUBA_RESORT_IDS.join(", ")}.`,
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
        patch.area = id;
      }

      if (input.projection === null) {
        patch.projection = null;
      } else if (typeof input.projection === "string") {
        if (!VALID_PROJECTIONS.has(input.projection)) {
          const err = webMcpError(
            "INVALID_INPUT",
            `Invalid projection '${input.projection}'.`,
            "Use one of: air, snow, lifts, buses, sun, or null.",
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
        patch.projection = input.projection as Projection;
      }

      if (typeof input.busLines === "boolean") patch.busLines = input.busLines;
      if (typeof input.cams === "boolean") patch.cams = input.cams;
      if (typeof input.freeOnly === "boolean") patch.freeOnly = input.freeOnly;
      if (typeof input.departAt === "string") {
        const normalized = normalizeHakubaTime(input.departAt);
        if (!normalized) {
          const err = webMcpError(
            "INVALID_INPUT",
            `Invalid departAt '${input.departAt}'.`,
            "Use 'YYYY-MM-DDTHH:mm' in Japan time.",
          );
          return {
            result: err,
            summary: err.message,
            provenance: [],
            errorCode: err.code,
          };
        }
        patch.departAt = normalized;
      }
      if (typeof input.reason === "string" && input.reason.trim()) {
        patch.reason = input.reason.trim().slice(0, 120);
      }

      if (!controller) {
        const shareUrl = buildShareUrlFromPatch(patch);
        return {
          result: {
            ok: true as const,
            applied: false,
            shareUrl,
            changes: [],
            note: "Not currently on the map page; open shareUrl to apply this view on the live map.",
          },
          summary: patch.reason ?? "Generated shareable map link",
          provenance: [{ kind: "local", label: "Deep-link preview" }],
          shareUrl,
        };
      }

      const applied = controller.applyControl(patch);
      const summary =
        patch.reason ??
        (applied.diff.length > 0
          ? `Updated map (${applied.diff.map((d) => `${d.field}: ${d.after}`).join(" · ")})`
          : "Map view already matched request");

      if (recordTrace && applied.diff.length > 0) {
        agentTraceStore.pushUndo(summary, applied.undo);
      }

      return {
        result: {
          ok: true as const,
          applied: true,
          summary,
          shareUrl: applied.shareUrl,
          changes: applied.diff,
          currentView: {
            mode: applied.current.mode,
            view: applied.current.view,
            resortId: applied.current.resortId,
            japanResortId: applied.current.japanResortId,
            area: applied.current.area,
            projection: applied.current.projection,
          },
        },
        summary,
        provenance: [
          {
            kind: "local",
            label: "Live map updated",
            detail:
              applied.diff.length > 0
                ? `${applied.diff.length} change${applied.diff.length === 1 ? "" : "s"} · Undo available`
                : "No change needed",
          },
        ],
        mapDiff: applied.diff,
        shareUrl: applied.shareUrl,
      };
    },
  );

  const resetMapViewTool = wrapTool(
    {
      name: "reset_map_view",
      title: "Reset map to whole valley",
      description:
        "Clear the active route, pins, close-up, and projection layers to return to the whole Hakuba Valley overview. Reversible with one-click Undo.",
      inputSchema: {
        type: "object",
        properties: {
          keepOrigin: {
            type: "boolean",
            description:
              "When true, keeps the user's current starting point/hotel while clearing the destination and overlays.",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          shareUrl: { type: "string" },
        },
        required: ["ok"],
      },
      annotations: {
        readOnlyHint: false,
        consequentialHint: false,
        untrustedContentHint: false,
      },
    },
    async (input) => {
      const keepOrigin = input.keepOrigin === true;
      if (!controller) {
        const base =
          typeof window !== "undefined"
            ? window.location.origin
            : "https://jp-ski-map.vercel.app";
        return {
          result: { ok: true as const, applied: false, shareUrl: `${base}/` },
          summary: "Generated whole-valley overview link",
          provenance: [{ kind: "local", label: "Deep-link preview" }],
          shareUrl: `${base}/`,
        };
      }
      const res = controller.resetView(keepOrigin);
      const summary = keepOrigin
        ? "Cleared destination & layers (kept start)"
        : "Reset map to whole Hakuba Valley";
      if (recordTrace && res.diff.length > 0) {
        agentTraceStore.pushUndo(summary, res.undo);
      }
      return {
        result: {
          ok: true as const,
          applied: true,
          summary,
          shareUrl: res.shareUrl,
          changes: res.diff,
        },
        summary,
        provenance: [
          {
            kind: "local",
            label: "Live map reset",
            detail: "Undo available",
          },
        ],
        mapDiff: res.diff,
        shareUrl: res.shareUrl,
      };
    },
  );

  return [
    getMapContextTool,
    searchPlaceTool,
    getSnowConditionsTool,
    rankResortsTool,
    getNextBusesTool,
    getWalkingRouteTool,
    controlMapTool,
    resetMapViewTool,
  ];
}
