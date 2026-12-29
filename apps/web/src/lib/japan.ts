import type {
  Bbox,
  JapanResort,
  JapanSnow,
  Resort,
  ResortReport,
  ResortSnow,
  ResortWeather,
} from "@/lib/api";
import type { Locale } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import type { LngLat } from "@/lib/route-geo";

/** How search names a resort outside Hakuba Valley: the API's RESORT_PREFIX. */
const PREFIX = "jp:";
export const japanIdOf = (placeId: string): string | null =>
  placeId.startsWith(PREFIX) ? placeId.slice(PREFIX.length) : null;

/** Every resort's place, from Gokase in Kyushu to Wakkanai, with a little room. */
export const JAPAN_BOUNDS: [LngLat, LngLat] = [
  [130.1, 32.5],
  [145, 45.5],
];

/** Below this the ten Hakuba labels lie on top of each other: they are dots like the rest. */
export const FAR_ZOOM = 8.5;
/** From here the runs and lifts are drawn (SkiLinesLayer). */
export const LINES_ZOOM = 10;

export type RunsOpen = NonNullable<ResortReport["spots"][number]["status"]>;
/** The most open first: a resort of four areas is as open as its most open one. */
const MOST_OPEN: RunsOpen[] = [
  "open",
  "mostly_open",
  "partly_open",
  "closed",
  "before_opening",
  "season_over",
];
/** Null when no area reports: unknown, never "closed". */
export const runsOpenOf = (
  report: ResortReport | null | undefined,
): RunsOpen | null =>
  MOST_OPEN.find((s) => report?.spots.some((spot) => spot.status === s)) ??
  null;

/** Whether you can ski there, for the dot's colour; null when nobody says. */
export const canSki = (status: RunsOpen | null): boolean | null =>
  status && MOST_OPEN.indexOf(status) < 3;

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
      `${PREFIX}${r.id}`,
      locale === "ja" ? r.name.ja : r.name.en,
      r.coord,
      depthText(report),
      canSki(runsOpenOf(report)),
      Object.values(r.lifts).reduce((sum, n) => sum + n, 0),
    );
  });
}

/** The valley's ten as dots, for a view too wide for their labels. */
export function valleyDots(
  resorts: Resort[],
  snow: Map<string, ResortSnow>,
  weather: ResortWeather[],
  locale: Locale,
): ResortDot[] {
  return resorts.map((r) => {
    const cm = snow.get(r.id)?.reportedDepthCm;
    return dot(
      r.id,
      shortResortName(r.name, locale),
      r.accessPoints[0].coord,
      cm == null ? null : `${Math.round(cm)}`,
      weather.find((w) => w.resortId === r.id)?.isOpen ?? null,
      (r.stats.gondolas ?? 0) + (r.stats.chairLifts ?? 0),
    );
  });
}
