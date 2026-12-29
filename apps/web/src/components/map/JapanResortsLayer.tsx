import type { ExpressionSpecification, MapLayerMouseEvent } from "maplibre-gl";
import { useEffect } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { ResortDot } from "@/lib/japan";
import { useForecastAhead } from "@/lib/use-japan";

/** Interactive: a tap on a dot opens that resort's card. */
export const JAPAN_HIT_LAYER = "japan-resorts-hit";

const SKI = ["get", "ski"];
const bySki = (yes: string, no: string, unknown: string) =>
  [
    "match",
    SKI,
    "yes",
    yes,
    "no",
    no,
    unknown,
  ] as unknown as ExpressionSpecification;

/**
 * Every resort as a dot with its name and the depth it reports (SPEC-japan-resorts). Blue: some
 * runs are open; grey: none is; hollow: nobody says. Drawn by MapLibre, which leaves out the names
 * that would collide: the resort with more lifts keeps its own.
 */
export function JapanResortsLayer({
  dots,
  selectedId,
}: {
  dots: ResortDot[];
  /** the resort whose card is open */
  selectedId: string | null;
}) {
  const { current: map } = useMap();
  const ahead = useForecastAhead();
  useEffect(() => {
    if (!map) return;
    const over = (e: MapLayerMouseEvent) =>
      ahead(e.features?.[0]?.properties.id ?? null);
    const off = () => ahead(null);
    map.on("mousemove", JAPAN_HIT_LAYER, over);
    map.on("mouseleave", JAPAN_HIT_LAYER, off);
    return () => {
      map.off("mousemove", JAPAN_HIT_LAYER, over);
      map.off("mouseleave", JAPAN_HIT_LAYER, off);
    };
  }, [map, ahead]);
  return (
    <Source
      id="japan-resorts"
      type="geojson"
      data={{ type: "FeatureCollection", features: dots }}
    >
      <Layer
        id="japan-resorts-selected"
        type="circle"
        filter={["==", ["get", "id"], selectedId ?? ""]}
        paint={{ "circle-radius": 13, "circle-color": "hsl(48,100%,55%)" }}
      />
      <Layer
        id="japan-resorts-dots"
        type="circle"
        layout={{
          "circle-sort-key": ["get", "lifts"],
        }}
        paint={{
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3, 9, 7],
          "circle-color": bySki("#1a5fb4", "#8390a3", "#ffffff"),
          "circle-stroke-color": bySki("#ffffff", "#ffffff", "#5b6b82"),
          "circle-stroke-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            1,
            9,
            2,
          ],
        }}
      />
      <Layer
        id="japan-resorts-names"
        type="symbol"
        minzoom={5}
        layout={{
          "text-field": [
            "case",
            ["==", ["get", "depth"], ""],
            ["get", "name"],
            ["concat", ["get", "name"], "\n", ["get", "depth"]],
          ],
          // a font the OpenFreeMap style serves; MapLibre's default (Open Sans) 404s
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 5, 11, 10, 13],
          "text-max-width": 9,
          "text-variable-anchor": ["top", "bottom", "left", "right"],
          "text-radial-offset": 0.8,
          "text-justify": "auto",
          "symbol-sort-key": ["-", 0, ["get", "lifts"]],
        }}
        paint={{
          "text-color": bySki("#0f3f7d", "#4a5568", "#4a5568"),
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.6,
        }}
      />
      {/* invisible, finger-sized tap target */}
      <Layer
        id={JAPAN_HIT_LAYER}
        type="circle"
        paint={{
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 10, 9, 20],
          "circle-opacity": 0,
        }}
      />
    </Source>
  );
}
