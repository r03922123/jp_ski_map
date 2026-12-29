import type { MapGeoJSONFeature } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { MapLayerMouseEvent, MapTouchEvent } from "react-map-gl/maplibre";
import { ALT_HIT_LAYER } from "@/components/map/AlternateRoutes";
import {
  BUS_STOP_HIT_LAYER,
  type BusStopPick,
  busStopOf,
} from "@/components/map/BusLinesLayer";
import { JAPAN_HIT_LAYER } from "@/components/map/JapanResortsLayer";
import { LODGING_LAYER } from "@/components/map/LodgingLayer";
import {
  isSkiHit,
  type SkiLine,
  skiLineOf,
} from "@/components/map/SkiLinesLayer";
import type { Coord } from "@/lib/api";
import { linesUnder, TIE_PX } from "@/lib/pick-line";

// MapLibre's own double-click needs both clicks well inside this; OSes default to ~500 ms,
// but a longer wait makes every single pick feel late
const DOUBLE_CLICK_MS = 300;
/** Touch long-press: UIKit's default hold (0.5 s) and allowable movement (10 pt). */
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;
/** A click this soon after a touch ended was made by that finger (the mouse never touches). */
const TOUCH_CLICK_MS = 700;

/** A hotel pin's place id, which lets a route link name it again after a reload. */
const placeIdOf = (f: MapGeoJSONFeature): string | null =>
  f.layer.id === LODGING_LAYER && typeof f.properties?.placeId === "string"
    ? f.properties.placeId
    : null;

/** The place id of the resort whose dot is nearest the tap. */
function nearestDot(e: MapLayerMouseEvent): string | null {
  const far = (f: MapGeoJSONFeature) => {
    if (f.geometry.type !== "Point") return Number.POSITIVE_INFINITY;
    const [lng, lat] = f.geometry.coordinates;
    const { x, y } = e.target.project([lng, lat]);
    return Math.hypot(x - e.point.x, y - e.point.y);
  };
  const [near] = (e.features ?? [])
    .filter((f) => f.layer.id === JAPAN_HIT_LAYER)
    .sort((a, b) => far(a) - far(b));
  return typeof near?.properties?.id === "string" ? near.properties.id : null;
}

/**
 * What a click, double-click, tap or long-press on the map means (MapView's props of the
 * same names): fill an open stop box, select a route, drop a pin, open a run's card, or
 * nothing.
 */
export function useMapGestures({
  piloting,
  placingStop,
  onSelectRoute,
  onPickOrigin,
  onDropPin,
  onMapTap,
  onSelectSkiLine,
  onChooseSkiLine,
  onSelectBusStop,
  onSelectDot,
}: {
  piloting: boolean;
  placingStop: boolean;
  onSelectRoute?: (index: number) => void;
  onPickOrigin: (coord: Coord) => void;
  onDropPin?: (coord: Coord, name: string | null, id?: string | null) => void;
  onMapTap?: () => void;
  onSelectSkiLine?: (line: SkiLine) => void;
  /** several lie too close together to tell which was meant */
  onChooseSkiLine?: (lines: SkiLine[]) => void;
  onSelectBusStop?: (stop: BusStopPick) => void;
  /** a resort's dot, by its place id */
  onSelectDot?: (id: string) => void;
}) {
  // A double-click (double-tap) zooms; its first click must not also drop a pin.
  // A pick waits out the double-click window, and a second click inside it cancels it.
  const pendingPick = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPick = () => {
    if (pendingPick.current === null) return false;
    clearTimeout(pendingPick.current);
    pendingPick.current = null;
    return true;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: cancelPick only reads a ref
  useEffect(() => () => void cancelPick(), []);

  // Touch long-press, with the platform defaults: UIKit's long press (0.5 s, 10 pt of
  // allowable movement) and Android's long-press timeout. A second finger is a pinch, a
  // finger that travels is a pan; neither drops a pin.
  const hold = useRef<{
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const longPressed = useRef(false); // its lift-off click belongs to the press
  const lastTouch = useRef(0); // a click this soon after a touch came from a finger
  const endHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: endHold only reads a ref
  useEffect(() => () => endHold(), []);
  // react-map-gl 8 sets `features` on touch events too (its _onPointerEvent queries
  // the interactive layers for every pointer event); only its types leave it out
  const startHold = (e: MapTouchEvent & { features?: MapGeoJSONFeature[] }) => {
    endHold();
    lastTouch.current = Date.now();
    longPressed.current = false;
    if (e.points.length !== 1 || piloting || !onDropPin) return;
    // pressed on a hotel pin: the card is about that hotel (its spot and name)
    const hotel = e.features?.find((f) => f.layer.id === LODGING_LAYER);
    const geom = hotel?.geometry;
    const coord: Coord =
      geom?.type === "Point"
        ? { lat: geom.coordinates[1], lng: geom.coordinates[0] }
        : { lat: e.lngLat.lat, lng: e.lngLat.lng };
    const name =
      geom?.type === "Point"
        ? ((hotel?.properties?.name as string) ?? null)
        : null;
    const id = hotel ? placeIdOf(hotel) : null;
    hold.current = {
      x: e.point.x,
      y: e.point.y,
      timer: setTimeout(() => {
        hold.current = null;
        longPressed.current = true;
        onDropPin(coord, name, id);
      }, LONG_PRESS_MS),
    };
  };
  const moveHold = (e: MapTouchEvent) => {
    const h = hold.current;
    if (!h) return;
    if (
      e.points.length !== 1 ||
      Math.hypot(e.point.x - h.x, e.point.y - h.y) > LONG_PRESS_SLOP_PX
    )
      endHold();
  };

  const click = (e: MapLayerMouseEvent) => {
    const feature = e.features?.[0];
    // a route line selects that route, unless a stop is being placed: a stop along
    // the way is the likeliest tap then
    if (feature?.layer.id === ALT_HIT_LAYER && !placingStop) {
      onSelectRoute?.(Number(feature.properties?.index));
      return;
    }
    // navigating (or previewing): the pilot owns the map, a tap must not replace
    // the trip being followed with a new start
    if (piloting) return;
    // the click that ends a long-press: the press already dropped its pin
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    // the second click of a double-click: it zooms, nothing is picked
    if (cancelPick() || e.originalEvent.detail > 1) return;
    const byFinger = Date.now() - lastTouch.current < TOUCH_CLICK_MS;
    // a bus stop opens its card (SPEC-bus-schedules v1.5), like a run or lift below
    const stop =
      feature?.layer.id === BUS_STOP_HIT_LAYER && !placingStop
        ? busStopOf(feature)
        : null;
    if (stop && onSelectBusStop) {
      if (byFinger) onSelectBusStop(stop);
      else
        pendingPick.current = setTimeout(() => {
          pendingPick.current = null;
          onSelectBusStop(stop);
        }, DOUBLE_CLICK_MS);
      return;
    }
    // a resort's dot (SPEC-japan-resorts): of the targets under the tap, the nearest
    const dot =
      feature?.layer.id === JAPAN_HIT_LAYER && !placingStop
        ? nearestDot(e)
        : null;
    if (dot && onSelectDot) {
      if (byFinger) onSelectDot(dot);
      else
        pendingPick.current = setTimeout(() => {
          pendingPick.current = null;
          onSelectDot(dot);
        }, DOUBLE_CLICK_MS);
      return;
    }
    // a run or lift says what it is (SPEC-ski-runs v1.1); an open stop box still takes
    // the point. A finger looks at once; a mouse waits out a double-click, which zooms
    const line =
      isSkiHit(feature?.layer.id) && !placingStop
        ? skiLineOf(feature?.properties)
        : null;
    if (line && onSelectSkiLine) {
      // the top one is not always the nearest (v1.6); measured now, before the map can move
      const hits = (e.features ?? []).filter((f) => isSkiHit(f.layer.id));
      const near =
        new Set(hits.map((f) => f.properties?.id)).size > 1
          ? linesUnder(
              hits,
              e.point,
              (at) => e.target.project(at),
              byFinger ? TIE_PX.finger : TIE_PX.mouse,
            )
          : [line];
      const pick = () => {
        if (near.length > 1 && onChooseSkiLine) onChooseSkiLine(near);
        else onSelectSkiLine(near[0]);
      };
      if (byFinger) pick();
      else
        pendingPick.current = setTimeout(() => {
          pendingPick.current = null;
          pick();
        }, DOUBLE_CLICK_MS);
      return;
    }
    // a lodging pin snaps the point onto the hotel itself (a resort's dot does not: with a
    // stop box open the tap is a point on the map)
    const pin =
      feature?.layer.id === JAPAN_HIT_LAYER ? undefined : feature?.geometry;
    const at: Coord =
      pin?.type === "Point"
        ? { lat: pin.coordinates[1], lng: pin.coordinates[0] }
        : { lat: e.lngLat.lat, lng: e.lngLat.lng };
    const name =
      pin?.type === "Point"
        ? ((feature?.properties?.name as string) ?? null)
        : null;
    const id = feature ? placeIdOf(feature) : null;
    // a finger looks, it doesn't edit (BC-A1): a hotel pin opens its card, empty map
    // closes one. An open stop box is the exception: the user asked for a point.
    if (byFinger && onDropPin && !placingStop) {
      if (pin?.type === "Point") onDropPin(at, name, id);
      else onMapTap?.();
      return;
    }
    // a mouse click drops a pin with its card, as a long-press does (Google Maps, BC-A1);
    // an open stop box takes the point instead
    pendingPick.current = setTimeout(() => {
      pendingPick.current = null;
      if (onDropPin && !placingStop) onDropPin(at, name, id);
      else onPickOrigin(at);
    }, DOUBLE_CLICK_MS);
  };
  const touchEnd = () => {
    endHold();
    lastTouch.current = Date.now();
  };
  return { startHold, moveHold, endHold, touchEnd, click, cancelPick };
}
