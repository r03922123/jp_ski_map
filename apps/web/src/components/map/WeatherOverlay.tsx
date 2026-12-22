import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { Resort, WeatherSnapshot } from "@/lib/api";
import { headlineDepth, type ResortSnow } from "@/lib/snow-contract";
import { snowQualityLabel } from "@/lib/weather-ui";

function buildSnowPoints(
  resorts: Resort[],
  weather: WeatherSnapshot,
  snowByResort: Map<string, ResortSnow>,
) {
  const byId = new Map(weather.resorts.map((w) => [w.resortId, w]));
  const features = resorts.flatMap((r) => {
    const w = byId.get(r.id);
    // no depth is no glow: a 0 here would draw "no snow" where nothing is known
    const depth = headlineDepth(snowByResort.get(r.id));
    if (!w || !depth) return [];
    const { lat, lng } = r.accessPoints[0].coord;
    const quality = snowQualityLabel(w.snowQuality);
    return [
      {
        type: "Feature" as const,
        properties: {
          resortId: r.id,
          snowDepthCm: depth.cm,
          isOpen: Boolean(w.isOpen),
          isPowder: quality === "Powder" || quality === "Fresh",
        },
        geometry: {
          type: "Point" as const,
          coordinates: [lng, lat] as [number, number],
        },
      },
    ];
  });
  return { type: "FeatureCollection" as const, features };
}

/**
 * 2D snow-depth aura layer around each Hakuba resort, colored by open status & snow quality.
 */
export function WeatherOverlay({
  resorts,
  weather,
  snowByResort,
}: {
  resorts: Resort[];
  weather: WeatherSnapshot | null;
  snowByResort?: Map<string, ResortSnow>;
}) {
  const data = useMemo(
    () =>
      weather && snowByResort
        ? buildSnowPoints(resorts, weather, snowByResort)
        : null,
    [resorts, weather, snowByResort],
  );

  if (!data || data.features.length === 0) return null;

  return (
    <Source id="snow-depth-points" type="geojson" data={data}>
      <Layer
        id="snow-depth-glow"
        type="circle"
        beforeId="waterway_tunnel"
        paint={{
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["get", "snowDepthCm"],
            0,
            14,
            50,
            26,
            120,
            42,
          ],
          "circle-color": [
            "case",
            ["==", ["get", "isPowder"], true],
            "#06b6d4",
            ["==", ["get", "isOpen"], true],
            "#3b82f6",
            "#94a3b8",
          ],
          "circle-opacity": 0.28,
          "circle-blur": 0.7,
        }}
      />
    </Source>
  );
}
