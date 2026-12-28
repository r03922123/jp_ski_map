import { useMemo } from "react";
import { Layer, Marker, Source } from "react-map-gl/maplibre";
import { PixelSprite } from "@/components/PixelSprite";
import type { Coord, Route } from "@/lib/api";
import { ICONS } from "@/lib/game/sprites";
import { useI18n } from "@/lib/i18n";
import { MODE_COLORS } from "@/lib/mode-colors";
import { type RideStopMark, rideStopFeatures } from "@/lib/ride-stops";
import { type LngLat, labelAnchor } from "@/lib/route-geo";
import { EMPTY } from "./TrailLayers";

const DEFAULT_RIDE_COLOR = MODE_COLORS.bus.hex;
const RIDE_CASING = MODE_COLORS.bus.casing;

/** The bus ride's polyline, drawn in the selected route's mode color. */
export function RideLine({
  route,
  color = DEFAULT_RIDE_COLOR,
}: {
  route: Route | null;
  color?: string;
}) {
  return (
    <Source id="ride" type="geojson" data={route ? route.geometry : EMPTY}>
      <Layer
        id="ride-casing"
        type="line"
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": RIDE_CASING, "line-width": 9 }}
      />
      <Layer
        id="ride-line"
        type="line"
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": color, "line-width": 6 }}
      />
    </Source>
  );
}

/** The ride's ordered stops as dots and names, stroked in the route's mode color. */
export function RideStops({
  stops,
  color = DEFAULT_RIDE_COLOR,
}: {
  stops: RideStopMark[] | undefined;
  color?: string;
}) {
  const rideStopsGeoJson = useMemo(
    () => rideStopFeatures(stops ?? []),
    [stops],
  );
  return (
    <Source id="ride-stops" type="geojson" data={rideStopsGeoJson}>
      <Layer
        id="ride-stop-dots"
        type="circle"
        paint={{
          "circle-radius": ["match", ["get", "role"], "via", 5, 8],
          "circle-color": "#ffffff",
          "circle-stroke-color":
            color === DEFAULT_RIDE_COLOR ? RIDE_CASING : color,
          "circle-stroke-width": ["match", ["get", "role"], "via", 2.5, 3.5],
        }}
      />
      <Layer
        id="ride-stop-names"
        type="symbol"
        layout={{
          "text-field": [
            "step",
            ["zoom"],
            ["case", ["==", ["get", "role"], "via"], "", ["get", "name"]],
            14,
            ["get", "name"],
          ],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["match", ["get", "role"], "via", 11, 12.5],
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          "text-max-width": 9,
        }}
        paint={{
          "text-color": RIDE_CASING,
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.6,
        }}
      />
    </Source>
  );
}

/** Boarding stop of the chosen bus option. */
export function BoardingStop({ at }: { at: Coord | null }) {
  const { t } = useI18n();
  return (
    at && (
      <Marker latitude={at.lat} longitude={at.lng} anchor="bottom">
        <PixelSprite id="stop" sprite={ICONS.stop} alt={t.busStop} />
      </Marker>
    )
  );
}

/** The ride's chip (line and ride time) halfway along it; hidden while navigating. */
export function RideLabel({
  ride,
  piloting,
}: {
  ride: {
    route: Route;
    label: string | null;
    color?: string;
    routeId?: string;
  } | null;
  piloting: boolean;
}) {
  const { t } = useI18n();
  const rideLabelAt =
    ride && ride.route.geometry.coordinates.length > 1
      ? labelAnchor(ride.route.geometry.coordinates as LngLat[], [])
      : null;
  const bg = ride?.color ?? DEFAULT_RIDE_COLOR;
  return (
    ride &&
    rideLabelAt &&
    !piloting && (
      <Marker
        longitude={rideLabelAt[0]}
        latitude={rideLabelAt[1]}
        anchor="bottom"
        style={{ zIndex: 3, pointerEvents: "none" }}
      >
        <span
          data-route-label="ride"
          style={
            bg !== DEFAULT_RIDE_COLOR ? { backgroundColor: bg } : undefined
          }
          className="mb-1 whitespace-nowrap rounded-lg bg-teal-700 px-2 py-1 text-xs font-semibold text-white shadow-md ring-1 ring-teal-900"
        >
          🚌 {ride.routeId ? `${ride.routeId.toUpperCase()} · ` : ""}
          {ride.label ?? t.busWord}
        </span>
      </Marker>
    )
  );
}
