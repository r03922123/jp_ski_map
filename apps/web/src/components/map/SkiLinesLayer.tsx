import type { ExpressionSpecification } from "maplibre-gl";
import { Layer, Source } from "react-map-gl/maplibre";
import { LODGING_LAYER } from "@/components/map/LodgingLayer";

// the Japanese difficulty colours (DESIGN.md): kept clear of the blue route
const GREEN = "#1c8540";
const RED = "#cd2626";
const ORANGE = "hsl(34,100%,50%)";
const RUN_COLORS: Record<string, string> = {
  novice: GREEN,
  easy: GREEN,
  intermediate: RED,
  advanced: "#141418",
  expert: "#141418",
  // shortcut: drawn solid, not dashed; the 2026-11-23 snapshot has no freeride or extreme run, add a dashed layer when one appears
  freeride: ORANGE,
  extreme: ORANGE,
};
const UNKNOWN_RUN_COLOR = "hsl(0,0%,35%)";
/** Slate, not red: a red lift read as an intermediate run. */
export const LIFT_COLOR = "#4a5068";

/** The colour a run of this difficulty is drawn in; the layer below uses the same table. */
export const runColor = (difficulty: string | null) =>
  (difficulty && RUN_COLORS[difficulty]) || UNKNOWN_RUN_COLOR;

export const SKI_HIT_LAYER = "ski-lines-hit";
export const SKI_LAYERS = [
  "ski-selected",
  "ski-runs-casing",
  "ski-runs",
  "ski-lifts-casing",
  "ski-lifts",
  "ski-names",
  SKI_HIT_LAYER,
];

/** The same outside Hakuba Valley (SPEC-japan-resorts). */
const JAPAN = "japan-";
export const JAPAN_SKI_HIT_LAYER = `${JAPAN}${SKI_HIT_LAYER}`;
export const isSkiHit = (layerId: string | undefined) =>
  layerId === SKI_HIT_LAYER || layerId === JAPAN_SKI_HIT_LAYER;

/** One run or lift, as `/api/ski-lines` serves it (SPEC-ski-runs "Data"). */
export type SkiLine = {
  id: string;
  kind: "run" | "lift";
  name: string | null;
  difficulty: string | null;
  liftType: string | null;
  resortId: string;
  /** measured at refresh (SPEC-ski-runs v1.2): along the slope, m */
  distanceM: number | null;
  minElevationM: number | null;
  maxElevationM: number | null;
  /** average: vertical / ground length × 100 */
  slopePct: number | null;
  /** lifts only: ride time, s */
  durationS: number | null;
};

/** A run's height every `resolutionM` along it on the ground, start to end (v1.4). */
export type SkiProfile = { heightsM: number[]; resolutionM: number };

/**
 * A whole line from the `/api/ski-lines` query: a tap only sees the tile-clipped geometry,
 * and MapLibre turns nested properties such as `profile` into strings.
 */
export type SkiLineFeature = {
  type: "Feature";
  properties: SkiLine & { profile: SkiProfile | null };
  geometry:
    | { type: "LineString"; coordinates: [number, number][] }
    | { type: "Polygon"; coordinates: [number, number][][] };
};

/** A tapped feature's properties (untyped, from MapLibre) as a SkiLine, or null. */
export function skiLineOf(p: Record<string, unknown> | null | undefined) {
  if (!p || (p.kind !== "run" && p.kind !== "lift")) return null;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return {
    id: String(p.id),
    kind: p.kind,
    name: text(p.name),
    difficulty: text(p.difficulty),
    liftType: text(p.liftType),
    resortId: String(p.resortId),
    distanceM: num(p.distanceM),
    minElevationM: num(p.minElevationM),
    maxElevationM: num(p.maxElevationM),
    slopePct: num(p.slopePct),
    durationS: num(p.durationS),
  } satisfies SkiLine;
}

const RUN_COLOR_BY_DIFFICULTY = [
  "match",
  ["get", "difficulty"],
  ...Object.entries(RUN_COLORS).flat(),
  UNKNOWN_RUN_COLOR,
] as unknown as ExpressionSpecification; // spread entries: TS can't see the label/value pairs

// the valley overview (zoom 11) shows every resort's lines (v1.3)
const MINZOOM = 10;

type Width = number | ExpressionSpecification;
const width = (at10: Width, at16: Width): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  MINZOOM,
  at10,
  16,
  at16,
];

/**
 * Runs and lifts from the snapshot, under every route and pin: each layer sits below the
 * lodging pins, whatever order MapLibre adds them in. A tap on one opens its card
 * (SPEC-ski-runs v1.1); `selectedId` outlines that line, and `selectedResortId` every
 * line of a resort whose card is open (v1.4).
 */
export function SkiLinesLayer({
  runIds,
  visible = true,
  selectedId = null,
  selectedResortId = null,
  regionId = null,
  japan,
}: {
  runIds?: string[];
  visible?: boolean;
  selectedId?: string | null;
  selectedResortId?: string | null;
  /** The resort the table is close up on: its lines are bold and named, the others step back. */
  regionId?: string | null;
  /** Runs and lifts outside the valley, drawn the same way from their own source. */
  japan?: SkiLineFeature[];
}) {
  const named = (id: string) => (japan ? `${JAPAN}${id}` : id);
  const bold = regionId ? 1.7 : 1;
  const faded = regionId
    ? {
        "line-opacity": (selectedId
          ? // the picked line stands out of its own resort's as well (v1.6)
            [
              "case",
              ["==", ["get", "id"], selectedId],
              1,
              ["==", ["get", "resortId"], regionId],
              0.45,
              0.2,
            ]
          : [
              "case",
              ["==", ["get", "resortId"], regionId],
              1,
              0.3,
            ]) as ExpressionSpecification,
      }
    : {};
  const match: ExpressionSpecification | undefined = runIds
    ? [
        "all",
        ["==", ["get", "kind"], "run"],
        ["in", ["get", "id"], ["literal", runIds]],
      ]
    : undefined;
  const runOpacity = match
    ? { "line-opacity": ["case", match, 1, 0.16] as ExpressionSpecification }
    : faded;
  // a black run on the dark table is told by its white edge
  const edge = (px: number, dark: number): Width =>
    regionId
      ? ["match", ["get", "difficulty"], ["advanced", "expert"], dark, px]
      : px;
  const visibility = visible ? "visible" : "none";
  return (
    // MapLibre fetches and parses the URL in its worker; cached an hour by the API
    <Source
      id={named("ski-lines")}
      type="geojson"
      data={
        japan
          ? { type: "FeatureCollection", features: japan }
          : "/api/ski-lines"
      }
    >
      <Layer
        id={named("ski-selected")}
        type="line"
        beforeId={LODGING_LAYER}
        minzoom={MINZOOM}
        filter={
          match ??
          (selectedResortId
            ? ["==", ["get", "resortId"], selectedResortId]
            : ["==", ["get", "id"], selectedId ?? ""])
        }
        layout={{ visibility, "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": "hsl(48,100%,55%)",
          "line-opacity": 0.8,
          "line-width": width(8, 14),
        }}
      />
      <Layer
        id={named("ski-runs-casing")}
        type="line"
        beforeId={LODGING_LAYER}
        minzoom={MINZOOM}
        filter={["==", ["get", "kind"], "run"]}
        layout={{ visibility, "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": "#ffffff",
          "line-width": width(edge(2.5 * bold, 3.3 * bold), edge(8, 9.5)),
          ...runOpacity,
        }}
      />
      <Layer
        id={named("ski-runs")}
        type="line"
        beforeId={LODGING_LAYER}
        minzoom={MINZOOM}
        filter={["==", ["get", "kind"], "run"]}
        layout={{ visibility, "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": RUN_COLOR_BY_DIFFICULTY,
          "line-width": width(1.5 * bold, 5),
          ...runOpacity,
        }}
      />
      <Layer
        id={named("ski-lifts-casing")}
        type="line"
        beforeId={LODGING_LAYER}
        minzoom={MINZOOM}
        filter={["==", ["get", "kind"], "lift"]}
        layout={{ visibility }}
        paint={{
          "line-color": "#ffffff",
          "line-width": width(2.5 * bold, 5),
          ...faded,
        }}
      />
      <Layer
        id={named("ski-lifts")}
        type="line"
        beforeId={LODGING_LAYER}
        minzoom={MINZOOM}
        filter={["==", ["get", "kind"], "lift"]}
        layout={{ visibility }}
        paint={{
          "line-color": LIFT_COLOR,
          "line-width": width(1 * bold, 2.5),
          ...faded,
        }}
      />
      <Layer
        id={named("ski-names")}
        type="symbol"
        beforeId={LODGING_LAYER}
        minzoom={regionId ? 12 : 14}
        {...(regionId && {
          filter: ["==", ["get", "resortId"], regionId],
        })}
        layout={{
          visibility,
          // on the table upright beside the line: laid along it on a slope a name can't be read
          ...(regionId
            ? {
                "symbol-placement": "line-center" as const,
                "text-rotation-alignment": "viewport" as const,
                "text-pitch-alignment": "viewport" as const,
              }
            : { "symbol-placement": "line" as const }),
          "text-field": ["get", "name"],
          // a font the OpenFreeMap style serves; MapLibre's default (Open Sans) 404s
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
        }}
        paint={{
          "text-color": regionId ? "#fff6e8" : "#1f2937",
          "text-halo-color": regionId ? "#0d1420" : "#ffffff",
          "text-halo-width": 1.5,
        }}
      />
      {/* invisible, finger-sized tap target: a run is 1.5–4 px wide */}
      <Layer
        id={named(SKI_HIT_LAYER)}
        type="line"
        beforeId={LODGING_LAYER}
        minzoom={MINZOOM}
        layout={{ visibility }}
        paint={{
          "line-color": "#000000",
          "line-opacity": 0,
          "line-width": 16,
        }}
      />
    </Source>
  );
}
