import type { PanelMode } from "@/components/ModePanel";
import type { Coord, SortKey } from "@/lib/api";

export type RankOptions = {
  sort: SortKey;
  maxWalkMin: number | null;
  nightSkiing: boolean;
  hvPass: boolean;
};

/**
 * The shareable part of the view:
 * `?from=lat,lng&mode=walk&resort=happo-one&sort=…`, or any point
 * (a saved place's "Go here") `?from=…&mode=walk&dest=pt:36.70001,137.85002`.
 * Links from before ADR-0010 may carry `cat=food` or `dest=poi:…`; both are ignored.
 *
 * A searched start or destination also carries its place id (`fromId=goryu`,
 * `destId=osm:node/123`), so a fresh load can ask the API for its real name instead of
 * showing "Dropped pin". The coordinates stay the truth: a link without ids, or with an id
 * the API no longer knows, opens exactly as before.
 */
export type ViewState = {
  origin: Coord | null;
  mode: PanelMode;
  resortId: string | null;
  rank: RankOptions;
  /** A free destination point; when set it wins over the resort. */
  point: Coord | null;
  /** Stops between the start and the destination, in order (walk). */
  stops: Coord[];
  /** The place id of the start, when it was a search result (or a saved place). */
  originId: string | null;
  /** The place id of the free destination `point`. */
  pointId: string | null;
  /** Table or field map (SPEC-hakuba-table T4), only when picked by hand. */
  view: MapMode | null;
  /** The resort the table shows close up (T4), while planning. */
  area: string | null;
  /** The resort outside the valley whose card is open (SPEC-japan-resorts). */
  japan: string | null;
};

/** The 3D table for planning, or the flat map to go by. */
export type MapMode = "table" | "field";

/**
 * The sorts the web offers: walk time and three resort sizes since 2026-11-25; the API still
 * accepts the rest. `price` stays hidden in any case: ADR-0001 decision 2 hides it
 * until every resort has a comparable 2026–27 day-ticket price.
 */
export const SORT_KEYS = [
  "new_snow",
  "snow_depth",
  "walk_time",
  "lifts_open",
] as const satisfies readonly SortKey[];

export const DEFAULT_RANK: RankOptions = {
  sort: "new_snow",
  maxWalkMin: null,
  nightSkiing: false,
  hvPass: false,
};

const MODES: readonly PanelMode[] = ["bus", "walk"];

/** Stops between start and destination (SPEC-web-app v1.4; Google allows ~9). */
export const MAX_STOPS = 5;

function parseCoord(value: string | null): Coord | null {
  const raw = value?.split(",");
  // Number("") is 0: an empty part would be a real place (Null Island)
  if (raw?.length !== 2 || raw.some((p) => p.trim() === "")) return null;
  const parts = raw.map(Number);
  if (parts.some(Number.isNaN)) return null;
  const [lat, lng] = parts;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Place ids are short (`overture:<uuid>`, `osm:node/123`); anything else is ignored. */
const MAX_ID_CHARS = 120;
const PLACE_ID = /^[\w.:/@-]+$/;

function parseId(value: string | null): string | null {
  return value && value.length <= MAX_ID_CHARS && PLACE_ID.test(value)
    ? value
    : null;
}

function parseRank(params: URLSearchParams): RankOptions {
  const sort = params.get("sort");
  const maxWalk = Number(params.get("maxWalk"));
  return {
    sort: SORT_KEYS.find((key) => key === sort) ?? DEFAULT_RANK.sort,
    maxWalkMin: maxWalk > 0 ? maxWalk : null,
    nightSkiing: params.get("night") === "1",
    hvPass: params.get("hvPass") === "1",
  };
}

export function parseViewState(search: string): ViewState {
  const params = new URLSearchParams(search);
  const mode = params.get("mode") as PanelMode | null;
  const view = params.get("view");
  // `dest=resort:<id>` / `dest=pt:<lat,lng>`; the older `resort=<id>` is still read
  const dest = params.get("dest");
  const [kind, ...rest] = dest ? dest.split(":") : [];
  const destId = rest.join(":");
  // a trip is on the field map: only a link without one is about a part of the table
  const trip = ["resort", "dest", "stops"].some((k) => params.get(k));
  return {
    origin: parseCoord(params.get("from")),
    mode: mode && MODES.includes(mode) ? mode : "walk",
    resortId:
      (kind === "resort" && destId ? destId : null) ??
      (params.get("resort") || null),
    rank: parseRank(params),
    point: kind === "pt" ? parseCoord(destId) : null,
    stops: (params.get("stops") ?? "")
      .split(";")
      .flatMap((s) => {
        const c = parseCoord(s);
        return c ? [c] : [];
      })
      .slice(0, MAX_STOPS),
    originId: parseId(params.get("fromId")),
    pointId: kind === "pt" ? parseId(params.get("destId")) : null,
    view: view === "table" || view === "field" ? view : null,
    area: trip ? null : parseId(params.get("area")),
    japan: parseId(params.get("jp")),
  };
}

export function serializeViewState({
  origin,
  mode,
  resortId,
  rank,
  point,
  stops,
  originId,
  pointId,
  view,
  area,
  japan,
}: ViewState): string {
  const params = new URLSearchParams();
  if (origin) {
    params.set("from", `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`);
  }
  if (origin && parseId(originId)) params.set("fromId", originId as string);
  // Walk is the default: with nowhere to go yet there is no way of going, and the app's own
  // address stays bare
  if (mode !== "walk" || origin || resortId || point || stops.length > 0)
    params.set("mode", mode);
  if (resortId) params.set("resort", resortId);
  if (stops.length > 0) {
    params.set(
      "stops",
      stops.map((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`).join(";"),
    );
  }
  if (point) {
    params.set("dest", `pt:${point.lat.toFixed(5)},${point.lng.toFixed(5)}`);
    if (parseId(pointId)) params.set("destId", pointId as string);
  }
  // only non-default rank options, so ordinary links stay short
  if (rank.sort !== DEFAULT_RANK.sort) params.set("sort", rank.sort);
  if (rank.maxWalkMin) params.set("maxWalk", String(rank.maxWalkMin));
  if (rank.nightSkiing) params.set("night", "1");
  if (rank.hvPass) params.set("hvPass", "1");
  if (view) params.set("view", view);
  if (parseId(area)) params.set("area", area as string);
  if (parseId(japan)) params.set("jp", japan as string);
  return params.size > 0 ? `?${params}` : "";
}
