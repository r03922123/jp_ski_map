import type { Bbox, JapanResort, JapanSnow, ResortReport } from "@/lib/api";
import type { Locale } from "@/lib/i18n";
import type { LngLat } from "@/lib/route-geo";

/** Whether there is a slope to show in 3D and on parchment: an indoor one has none.
 * A list the browser kept from before the API sent flags has none of them. */
export const hasTerrain = ({ flags }: Partial<Pick<JapanResort, "flags">>) =>
  !flags?.includes("no_terrain");

/** How search names a resort outside Hakuba Valley: the API's RESORT_PREFIX. */
export const JAPAN_PREFIX = "jp:";
export const japanIdOf = (placeId: string): string | null =>
  placeId.startsWith(JAPAN_PREFIX) ? placeId.slice(JAPAN_PREFIX.length) : null;

/** Every resort's place, from Gokase in Kyushu to Wakkanai, with a little room. */
export const JAPAN_BOUNDS: [LngLat, LngLat] = [
  [130.1, 32.5],
  [145, 45.5],
];

/** Below this the ten Hakuba labels lie on top of each other: one button stands for them. */
export const FAR_ZOOM = 8;
/** From here the runs and lifts are drawn (SkiLinesLayer). */
export const LINES_ZOOM = 10;

export type RunsOpen = NonNullable<ResortReport["spots"][number]["status"]>;
const SKIABLE = new Set<RunsOpen>(["open", "mostly_open", "partly_open"]);

/** Whether you can ski there, for the dot's colour; null when nobody says. */
export const canSki = (status: RunsOpen | null): boolean | null =>
  status && SKIABLE.has(status);

/**
 * One status for the resort from its reporting areas.
 * A resort of several areas is "open" only when every area says "open", and
 * "mostly_open" only when every area says "open" or "mostly_open". If at least
 * one area is skiable and another is less open or unknown, the resort as a whole
 * is "partly_open". If no area is skiable and any area is unknown, stay null
 * rather than calling the resort closed.
 */
export function runsOpenOf(
  report: ResortReport | null | undefined,
): RunsOpen | null {
  const spots = report?.spots;
  if (!spots || spots.length === 0) return null;
  const known = spots
    .map((spot) => spot.status)
    .filter((s): s is RunsOpen => s !== null);
  if (known.length === 0) return null;
  const allKnown = known.length === spots.length;
  if (known.some((s) => SKIABLE.has(s))) {
    if (allKnown && known.every((s) => s === "open")) return "open";
    if (allKnown && known.every((s) => s === "open" || s === "mostly_open"))
      return "mostly_open";
    return "partly_open";
  }
  if (!allKnown) return null;
  return known.every((s) => s === known[0]) ? known[0] : "closed";
}

/** The reported depths of a resort's areas, "120" or "120–150"; null when none is reported. */
export function depthText(
  report: ResortReport | null | undefined,
): string | null {
  const cm = report?.spots.flatMap((s) => s.depthCm ?? []) ?? [];
  if (cm.length === 0) return null;
  const [low, high] = [Math.min(...cm), Math.max(...cm)];
  return low === high ? `${low}` : `${low}–${high}`;
}

const POINT_ROOM = 0.008; // ~800 m each way

/** What the map frames for a resort: its runs and lifts, or the ground around its point. */
export function frameOf({ bounds, coord }: JapanResort): [LngLat, LngLat] {
  return bounds
    ? [
        [bounds.west, bounds.south],
        [bounds.east, bounds.north],
      ]
    : [
        [coord.lng - POINT_ROOM, coord.lat - POINT_ROOM],
        [coord.lng + POINT_ROOM, coord.lat + POINT_ROOM],
      ];
}

/** The prefectures whose runs and lifts a view shows, by the resorts in it. */
export function prefecturesIn(
  resorts: JapanResort[],
  view: { bbox: Bbox; zoom: number } | null,
): string[] {
  if (!view || view.zoom < LINES_ZOOM) return [];
  const { south, west, north, east } = view.bbox;
  const seen = resorts.filter((r) => {
    const [[w, s], [e, n]] = frameOf(r);
    return r.bounds && s < north && n > south && w < east && e > west;
  });
  return [...new Set(seen.map((r) => r.prefecture.code))].sort();
}

/** A resort as a dot on the flat map. */
export type ResortDot = {
  type: "Feature";
  properties: {
    /** as search names it: "jp:" for one outside the valley */
    id: string;
    name: string;
    /** "120 cm", or "" with no report */
    depth: string;
    ski: "yes" | "no" | "unknown";
    /** more lifts, more likely to keep its name where names collide */
    lifts: number;
  };
  geometry: { type: "Point"; coordinates: LngLat };
};

const dot = (
  id: string,
  name: string,
  at: { lat: number; lng: number },
  depth: string | null,
  ski: boolean | null,
  lifts: number,
): ResortDot => ({
  type: "Feature",
  properties: {
    id,
    name,
    depth: depth === null ? "" : `${depth} cm`,
    ski: ski === null ? "unknown" : ski ? "yes" : "no",
    lifts,
  },
  geometry: { type: "Point", coordinates: [at.lng, at.lat] },
});

/** Every resort outside the valley, with what it reports. */
export function japanDots(
  resorts: JapanResort[],
  snow: JapanSnow | undefined,
  locale: Locale,
): ResortDot[] {
  const reports = new Map(snow?.resorts.map((r) => [r.resortId, r]));
  return resorts.map((r) => {
    const report = reports.get(r.id);
    return dot(
      `${JAPAN_PREFIX}${r.id}`,
      locale === "ja" ? r.name.ja : r.name.en,
      r.coord,
      depthText(report),
      canSki(runsOpenOf(report)),
      Object.values(r.lifts).reduce((sum, n) => sum + n, 0),
    );
  });
}
