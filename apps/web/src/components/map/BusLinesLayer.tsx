import type { FilterSpecification } from "maplibre-gl";
import { useState } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import { LODGING_LAYER } from "@/components/map/LodgingLayer";

/** Tap target for a bus stop (SPEC-bus-schedules v1.5): opens the stop's card. */
export const BUS_STOP_HIT_LAYER = "bus-stops-hit";
/** Lines and stops as GeoJSON; the browser caches it for an hour. */
const BUS_MAP_URL = "/api/bus/map";

const isLine = [
  "==",
  ["geometry-type"],
  "LineString",
] satisfies FilterSpecification;
const isStop: FilterSpecification = ["==", ["geometry-type"], "Point"];

export type BusStopPick = {
  stopId: string;
  name: string;
  nameJa: string;
  coord: { lat: number; lng: number };
};

/** A tapped stop feature as a pick, or null when it is not a stop. */
export function busStopOf(feature: {
  properties?: Record<string, unknown> | null;
  geometry?: { type: string; coordinates?: unknown };
}): BusStopPick | null {
  const p = feature.properties ?? {};
  const g = feature.geometry;
  const at = g?.type === "Point" ? (g.coordinates as number[]) : null;
  return typeof p.stopId === "string" && typeof p.name === "string" && at
    ? {
        stopId: p.stopId,
        name: p.name,
        nameJa: typeof p.nameJa === "string" ? p.nameJa : "",
        coord: { lat: at[1], lng: at[0] },
      }
    : null;
}

type BusMap = {
  features: {
    geometry: { type: string };
    properties: { routeId?: string; color?: string };
  }[];
};

/** Route id → its line's colour, read off the bus map's line features. */
export function lineColors(map: BusMap | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of map?.features ?? []) {
    const { routeId, color } = f.properties;
    if (f.geometry.type === "LineString" && routeId && color)
      out[routeId] = color;
  }
  return out;
}

/**
 * Every shuttle line's road path in its line's colour, and its stops as white dots
 * (SPEC-bus-schedules v1.5). Under the hotel pins and the trip's own route, like the
 * lift lines. Loaded only once the layer is first turned on.
 */
export function BusLinesLayer({
  visible,
  routeId,
}: {
  visible: boolean;
  routeId?: string;
}) {
  const lines: FilterSpecification = routeId
    ? ["all", isLine, ["==", ["get", "routeId"], routeId]]
    : isLine;
  // mounted from the first time it is shown, then hidden by visibility: no refetch
  const [wanted, setWanted] = useState(visible);
  if (visible && !wanted) setWanted(true);
  if (!wanted) return null;
  const visibility = visible ? "visible" : "none";
  return (
    <Source id="bus-lines" type="geojson" data={BUS_MAP_URL}>
      <Layer
        id="bus-lines-casing"
        type="line"
        beforeId={LODGING_LAYER}
        filter={lines}
        layout={{ visibility, "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": "#ffffff",
          "line-width": 6,
          "line-opacity": 0.8,
        }}
      />
      <Layer
        id="bus-lines"
        type="line"
        beforeId={LODGING_LAYER}
        filter={lines}
        layout={{ visibility, "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": ["get", "color"],
          "line-width": 4,
          "line-opacity": 0.85,
        }}
      />
      {/* the line's colour may be a run's red or green: only a bus line has a road's stripe */}
      <Layer
        id="bus-lines-stripe"
        type="line"
        beforeId={LODGING_LAYER}
        filter={lines}
        minzoom={11}
        layout={{ visibility }}
        paint={{
          "line-color": "#ffffff",
          "line-width": 1.25,
          "line-dasharray": [4, 4],
        }}
      />
      <Layer
        id="shuttle-codes"
        type="symbol"
        beforeId={LODGING_LAYER}
        filter={lines}
        minzoom={12}
        layout={{
          visibility,
          "symbol-placement": "line",
          "symbol-spacing": 260,
          "text-field": ["upcase", ["get", "routeId"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": 13,
        }}
        paint={{
          "text-color": "#102f48",
          "text-halo-color": "#ffffff",
          "text-halo-width": 2,
        }}
      />
      <Layer
        id="bus-stops"
        type="circle"
        beforeId={LODGING_LAYER}
        filter={isStop}
        minzoom={11}
        layout={{ visibility }}
        paint={{
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            2.5,
            15,
            5,
          ],
          "circle-color": "#ffffff",
          "circle-stroke-color": "#0f172a",
          "circle-stroke-width": 1.5,
        }}
      />
      <Layer
        id="bus-stop-names"
        type="symbol"
        beforeId={LODGING_LAYER}
        filter={isStop}
        minzoom={14}
        layout={{
          visibility,
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          "text-optional": true,
        }}
        paint={{
          "text-color": "#0f172a",
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.5,
        }}
      />
      {/* invisible, finger-sized tap target: a stop dot is 5–10 px */}
      <Layer
        id={BUS_STOP_HIT_LAYER}
        type="circle"
        beforeId={LODGING_LAYER}
        filter={isStop}
        minzoom={11}
        layout={{ visibility }}
        paint={{ "circle-radius": 14, "circle-opacity": 0 }}
      />
    </Source>
  );
}
