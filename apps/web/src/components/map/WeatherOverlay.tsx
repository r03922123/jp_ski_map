import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { Resort, WeatherSnapshot } from "@/lib/api";
import { snowQualityLabel } from "@/lib/weather-ui";

function buildSnowPoints(resorts: Resort[], weather: WeatherSnapshot) {
  const byId = new Map(weather.resorts.map((w) => [w.resortId, w]));
  const features = resorts.flatMap((r) => {
    const w = byId.get(r.id);
    if (!w) return [];
    const { lat, lng } = r.accessPoints[0].coord;
    const quality = snowQualityLabel(w.snowQuality);
    return [
      {
        type: "Feature" as const,
        properties: {
          resortId: r.id,
          snowDepthCm: w.snowDepthCm ?? 0,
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
}: {
  resorts: Resort[];
  weather: WeatherSnapshot | null;
}) {
  const data = useMemo(
    () => (weather ? buildSnowPoints(resorts, weather) : null),
    [resorts, weather],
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
