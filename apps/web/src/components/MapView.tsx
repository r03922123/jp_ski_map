"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { type Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import MapGL, {
  type MapRef,
  Marker,
  NavigationControl,
  type ViewStateChangeEvent,
} from "react-map-gl/maplibre";
import { facesLeft, Hero } from "@/components/HeroMarker";
import {
  ALT_HIT_LAYER,
  AlternateRoutes,
} from "@/components/map/AlternateRoutes";
import { BlockLabels } from "@/components/map/BlockLabels";
import {
  BUS_STOP_HIT_LAYER,
  BusLinesLayer,
  type BusStopPick,
} from "@/components/map/BusLinesLayer";
import {
  BoardingStop,
  RideLabel,
  RideLine,
  RideStops,
} from "@/components/map/BusRide";
import { DotList } from "@/components/map/DotList";
import { JapanRelief } from "@/components/map/JapanRelief";
import {
  JAPAN_HIT_LAYER,
  JapanResortsLayer,
} from "@/components/map/JapanResortsLayer";
import { LiveCamMarkers } from "@/components/map/LiveCamMarkers";
import { LODGING_LAYER, LodgingLayer } from "@/components/map/LodgingLayer";
import { ProjectionLayers } from "@/components/map/ProjectionLayers";
import { ResortMarkers } from "@/components/map/ResortMarkers";
import { RouteLabels } from "@/components/map/RouteLabels";
import { SavedMarkers } from "@/components/map/SavedMarkers";
import {
  JAPAN_SKI_HIT_LAYER,
  SKI_HIT_LAYER,
  type SkiLine,
  SkiLinesLayer,
} from "@/components/map/SkiLinesLayer";
import { TableLight } from "@/components/map/TableLight";
import { TrailLayers } from "@/components/map/TrailLayers";
import { TripStopMarkers } from "@/components/map/TripStopMarkers";
import { WeatherOverlay } from "@/components/map/WeatherOverlay";
import { WeatherParticles } from "@/components/map/WeatherParticles";
import { estimatedCm } from "@/components/NewSnow";
import { PixelSprite } from "@/components/PixelSprite";
import { fmtForecast, minus } from "@/components/SkiDayStrip";
import type {
  Bbox,
  Coord,
  HourForecast,
  Place,
  Resort,
  ResortWeather,
  Route,
  WeatherSnapshot,
} from "@/lib/api";
import { BLOCK_SHADE } from "@/lib/block-stage";
import { addGround } from "@/lib/block-tiles";
import { watchContext } from "@/lib/context-loss";
import { ICONS, type Pose } from "@/lib/game/sprites";
import { useI18n } from "@/lib/i18n";
import { FAR_ZOOM } from "@/lib/japan";
import { type CameraMemory, NOTHING_SERVED } from "@/lib/map-camera";
import {
  BASE_SOURCE,
  flatValley,
  HAKUBA_VIEW,
  MAP_STYLE_URL,
  MAPLIBRE_WORKER_URL,
} from "@/lib/map-config";
import type { Camera } from "@/lib/nav/camera";
import { addPmtiles } from "@/lib/pmtiles";
import type { Projection } from "@/lib/projection";
import type { Region } from "@/lib/region";
import type { RideStopMark } from "@/lib/ride-stops";
import { type LngLat, MD_BREAKPOINT_PX, mapPadding } from "@/lib/route-geo";
import { safeInsets } from "@/lib/safe-insets";
import type { SavedMarker } from "@/lib/saved-places";
import type { SnowAhead } from "@/lib/snow-ahead";
import type { ResortSnow } from "@/lib/snow-contract";
import { TABLE_EXAGGERATION, type TableLook } from "@/lib/table";
import type { Sun } from "@/lib/table-light/now";
import { useCompactCredits } from "@/lib/use-compact-credits";
import type { JapanOnMap } from "@/lib/use-japan";
import type { BlockLabel, JapanTable } from "@/lib/use-japan-table";
import { useMapCamera } from "@/lib/use-map-camera";
import type { CardOnMap } from "@/lib/use-map-card";
import { useMapGestures } from "@/lib/use-map-gestures";
import { useMapLanguage } from "@/lib/use-map-language";
import { useTableStage } from "@/lib/use-table-stage";

setWorkerUrl(MAPLIBRE_WORKER_URL);
addPmtiles();
addGround();

/** From the base map's first tile, how long to wait for the rest before showing it. */
/** the same each time, so that nothing is made anew for it */
const NO_SUN: Sun[] = [];
const NO_WEATHER: ResortWeather[] = [];
const TILES_WAIT_MS = 1500;
/** The same for the table's terrain, which has more to it. */
const TERRAIN_WAIT_MS = 6000;

/** How strong the relief is in each look of the layers panel. */
const RELIEF: Record<string, number> = {
  Alpine: 0.8,
  Relief: 1,
  Sport: 0.55,
};

type MapViewProps = {
  resorts: Resort[];
  /** Which resorts keep a label; every one when absent. Numbers still count them all. */
  shownResortIds?: string[];
  selectedResortId: string | null;
  origin: Coord | null;
  destination: Coord | null;
  /** Primary first, then alternates. A new array (new search) refits the map. */
  routes: Route[];
  activeRoute: number;
  onSelectRoute?: (index: number) => void;
  /** Shape range of the step to highlight on the active route. */
  highlight?: [number, number] | null;
  lodging: Place[];
  /** Boarding stop of the chosen bus option. */
  busStop: Coord | null;
  /** The bus ride of the chosen option: its road path, its stops, route color, and ride time. */
  ride: {
    route: Route;
    stops: RideStopMark[];
    label: string | null;
    color?: string;
    routeId?: string;
  } | null;
  /** When this changes, the map flies to it (e.g. a search result). */
  flyTo: Coord | null;
  onLoad?: () => void;
  /** What the labels stand on is there (the table's terrain, else the base map's tiles): the
      placeholder can go. May repeat. */
  onTiles?: () => void;
  /** The browser gave the map nothing to draw on (no WebGL 2), so none is coming. */
  onNoGraphics?: () => void;
  onViewChange?: (view: { bbox: Bbox; zoom: number }) => void;
  /** The point for an open stop box (and a mouse click's point when there is no onDropPin). */
  onPickOrigin: (coord: Coord) => void;
  onSelectResort: (id: string) => void;
  /** Saved places (SPEC-saved-places); tapping one calls `onSelectSaved`. */
  saved?: SavedMarker[];
  onSelectSaved?: (id: string) => void;
  /** The trip's stops, in order (numbered 1, 2, …). */
  stops?: { coord: Coord; name: string }[];
  /** A stop box is open: a tap places the stop, even on a route line. */
  placingStop?: boolean;
  /**
   * A mouse click, a touch long-press or a tap on a hotel pin drops a pin there. A click
   * or tap never edits the trip itself (Google Maps, docs/ux/behaviour-cards.md BC-A1).
   */
  onDropPin?: (coord: Coord, name: string | null, id?: string | null) => void;
  /** Touch: a tap on the map that edits nothing (it closes the open card). */
  onMapTap?: () => void;
  /** A tap or click on a run or lift (SPEC-ski-runs v1.1). */
  onSelectSkiLine?: (line: SkiLine) => void;
  /** The same where several lie too close to tell apart (v1.6), nearest first. */
  onChooseSkiLine?: (lines: SkiLine[]) => void;
  /** Tap on a live camera pin. */
  onSelectCam?: (resortId: string) => void;
  /**
   * What the open card puts on the map (the card is MapShell's): a dropped pin, drawn as
   * Google's red pin; or a run, lift or resort outlined (SPEC-ski-runs v1.4), with a ring
   * at the point picked on a run's height profile, and its whole lines framed clear of the
   * card once per frame key, the route fit waiting while a frame is set (v1.5).
   */
  card?: CardOnMap | null;
  /** The sheet is a slim ETA + Start bar on a landscape phone (BottomSheet `slim`). */
  slimSheet?: boolean;
  /** Live resort weather, snow quality, and radar tiles (/api/weather). */
  weather?: WeatherSnapshot | null;
  /** what the table's light shows of this hour (SPEC-hakuba-table T7) */
  sun?: Sun | null;
  /** The sun hour by hour, for its way over the table (T8). */
  sunHours?: Sun[];
  airNow?: ResortWeather[];
  /** a hand moved the map */
  onGrab?: () => void;
  /** Frozen ResortSnow contract map keyed by resortId. */
  snowByResort?: Map<string, ResortSnow>;
  /** the snow has no answer yet */
  snowWaiting?: boolean;
  /** Turn-by-turn mode (SPEC-pilot): follow camera, position puck, covered part grey. */
  pilot?: {
    camera: Camera | null;
    puck: LngLat | null;
    heading: number | null;
    covered: LngLat[];
    following: boolean;
    /** the user dragged the map: stop following until they re-centre */
    onUserMove: () => void;
    /** the rider's pose (SPEC-game-theme) */
    pose: Pose;
  } | null;
  /** show live camera badges on resort markers */
  showCams?: boolean;
  /** show runs and lift lines on the map */
  showSkiLines?: boolean;
  /** show every shuttle line, coloured by line, and its stops (SPEC-bus-schedules v1.5) */
  terrainStyle?: string;
  routeFilter?: string;
  showBusLines?: boolean;
  /** A tap or click on a stop of the bus layer. */
  onSelectBusStop?: (stop: BusStopPick) => void;
  /** The valley as a tilted block of terrain on a dark table (SPEC-hakuba-table). */
  table?: boolean;
  /** Who decided that this device gets the 3D table, or not. */
  tableLook?: TableLook;
  /** What is thrown onto the table, and the hour of its sunlight. */
  projection?: Projection | null;
  /** the ski day to come that the snow projection shows, if not the past 24 hours */
  snowAhead?: SnowAhead | null;
  /** Its legend is up, so the labels may carry its numbers. */
  projectionNamed?: boolean;
  sunHour?: HourForecast | null;
  /** The resort the table is close up on (SPEC-hakuba-table T4). */
  region?: Region | null;
  /** how often a region was left for the whole valley */
  valleyAsked?: number;
  /** the resorts outside the valley, on the flat map (SPEC-japan-resorts) */
  japan?: JapanOnMap | null;
  /** one of them on the table instead of the valley (SPEC-japan-resorts "In 3D") */
  elsewhere?: JapanTable | null;
  /** how often all Japan was asked for */
  japanAsked?: number;
  /** A tap on a resort's dot, by its place id. */
  onSelectDot?: (id: string) => void;
  /** The same by the keyboard: the card takes the focus. */
  onChooseDot?: (id: string) => void;
  /** Nothing is picked: on the table, the camera shows the whole valley. */
  atHome?: boolean;
};

/**
 * Bottom-to-top order of our route layers. react-map-gl adds layers asynchronously (when
 * their source is ready), so the order they land in can differ from the JSX order; this
 * is re-applied on every style change, moving layers only when one is out of place.
 */
export const ROUTE_LAYER_ORDER = [
  "route-alts-casing",
  "route-alts-line",
  "route-alts-hit",
  "ride-casing",
  "ride-line",
  "route-active-casing",
  "route-active-line",
  "route-covered-line",
  "route-highlight-line",
  "ride-stop-dots",
  "ride-stop-names",
];

export function keepRouteLayerOrder(map: MapLibreMap): void {
  const present = ROUTE_LAYER_ORDER.filter((id) => map.getLayer(id));
  const drawn = (map.getStyle()?.layers ?? [])
    .map((l) => l.id)
    .filter((id) => present.includes(id));
  if (drawn.join() === present.join()) return;
  for (const id of present) map.moveLayer(id); // each to the top, bottom one first
}

type HasCanvas = Pick<MapLibreMap, "getCanvas">;
const sizeOf = (map: HasCanvas) => {
  const canvas = map.getCanvas();
  return `${canvas.clientWidth}x${canvas.clientHeight}`;
};

/** What a map hands to the one that takes its place. */
type Handover = {
  view: {
    longitude: number;
    latitude: number;
    zoom: number;
    pitch: number;
    bearing: number;
    padding: ReturnType<MapLibreMap["getPadding"]>;
  };
  served: CameraMemory;
  canvasSize: string;
};

/**
 * The map, made anew after the system took its graphics away and gave them back. MapLibre
 * restores the style itself, but on the 3D table it goes on drawing with textures of the lost
 * context, which left smeared ground until a reload (issue #312, U5).
 */
export default function MapView(props: MapViewProps) {
  const [{ life, from }, setMap] = useState<{
    life: number;
    from: Handover | null;
  }>({ life: 0, from: null });
  return (
    <OneMap
      key={life}
      {...props}
      from={from}
      onRestored={(next) => setMap({ life: life + 1, from: next })}
    />
  );
}

/** Inside the map, so that it listens from the moment there is one. */
function ContextWatch({
  mapRef,
  table,
  onRestored,
}: {
  mapRef: RefObject<MapRef | null>;
  table: boolean;
  onRestored: (map: MapLibreMap) => void;
}) {
  const now = useRef({ table, onRestored });
  now.current = { table, onRestored };
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    return watchContext(
      map,
      () => now.current.table,
      () => now.current.onRestored(map),
    );
  }, [mapRef]);
  return null;
}

function OneMap({
  from,
  onRestored,
  resorts,
  shownResortIds,
  selectedResortId,
  origin,
  destination,
  routes,
  activeRoute,
  onSelectRoute,
  highlight = null,
  lodging,
  busStop,
  ride = null,
  flyTo,
  onLoad,
  onTiles,
  onNoGraphics,
  onViewChange,
  onPickOrigin,
  onSelectResort,
  saved = [],
  onSelectSaved,
  stops = [],
  placingStop = false,
  onDropPin,
  onMapTap,
  onSelectSkiLine,
  onChooseSkiLine,
  onSelectCam,
  showCams = false,
  showSkiLines = true,
  terrainStyle = "Alpine",
  routeFilter,
  showBusLines = false,
  onSelectBusStop,
  table = false,
  tableLook = "auto",
  atHome = false,
  region = null,
  valleyAsked = 0,
  japan = null,
  elsewhere = null,
  japanAsked = 0,
  onSelectDot,
  onChooseDot,
  projection = null,
  snowAhead = null,
  projectionNamed = false,
  sunHour = null,
  card = null,
  slimSheet = false,
  weather = null,
  sun = null,
  sunHours = NO_SUN,
  airNow = NO_WEATHER,
  onGrab,
  snowByResort,
  snowWaiting = false,
  pilot = null,
}: MapViewProps & {
  from: Handover | null;
  onRestored: (next: Handover) => void;
}) {
  const { t } = useI18n();
  const navigating = showBusLines || routes.length > 0 || !!ride;
  const mapRef = useRef<MapRef>(null);
  const [farOut, setFarOut] = useState(false);
  // the dot the keyboard is at
  const [dotAt, setDotAt] = useState<string | null>(null);
  // routes can arrive before the map instance exists (shared URL); fit once it has
  const [mapReady, setMapReady] = useState(false);
  const [pinsReady, setPinsReady] = useState(false);
  const [styleReady, setStyleReady] = useState(false);
  const grounded = useRef(false);
  const tilesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gestures = useMapGestures({
    piloting: pilot !== null,
    placingStop,
    onSelectRoute,
    onPickOrigin,
    onDropPin,
    onMapTap,
    onSelectSkiLine,
    onChooseSkiLine,
    onSelectBusStop,
    onSelectDot,
  });

  // Fit the whole route set once per new search or picked option, clear of the directions
  // panel. Keyed on what is drawn, not on prop identity: a parent re-render (e.g. after
  // this map reports a pan) must never re-fit, or the user can't pan at all. The size
  // counts because a resized window or a rotated phone moves the panels.
  const [canvasSize, setCanvasSize] = useState(from?.canvasSize ?? "");
  // the markers stand at the true points, which the route only reaches at the nearest road
  const endPoints = [origin, destination, busStop].flatMap((p) =>
    p ? [[p.lng, p.lat] as LngLat] : [],
  );
  const drawn = [...routes, ...(ride ? [ride.route] : [])];
  // the slim bar only moves the fit on a short phone: elsewhere (Saved toggling it) no refit
  const [canvasW, canvasH] = canvasSize.split("x").map(Number);
  const fitBottom = mapPadding({
    width: canvasW,
    height: canvasH,
    slimSheet,
    safe: safeInsets(),
  }).bottom;
  const fitKey = `${canvasSize}/${fitBottom}/${activeRoute}/${endPoints.join(";")}/${drawn
    .map(
      (r) =>
        `${r.mode}:${r.durationS}:${r.distanceM}:${r.geometry.coordinates.length}`,
    )
    .join("|")}`;
  const piloting = pilot !== null;

  useCompactCredits(mapRef, mapReady, fitKey);
  const credits = useMapLanguage(mapRef, mapReady, t);

  // A finger or mouse button down on the map. MapLibre's easeTo stops gesture handlers,
  // so an ease that starts mid-press (a GPS fix, the map finishing loading) would cancel
  // the swipe. The camera's eases wait for the release, then catch up; a press that became
  // a drag stops following.
  // The state decides the camera again on release; the ref is what it reads. A press can
  // land after React committed a new camera but before the camera's effect ran: React then
  // runs the effect first, with the old state, and the ease would start inside the press
  // (Task 67). The ref is set before React sees the press.
  const [pressing, setPressing] = useState(false);
  const pressed = useRef(false);
  // the map was resized under a finger that started on it (a phone turned): that touch
  // no longer points at what it started on, so its lift is no tap (see release). Only
  // that touch: both are cleared when it ends or is cancelled
  const mapTouch = useRef(false);
  const resizedUnderFinger = useRef(false);
  const press = () => {
    // any press on the map lets go of a search box, as in Google Maps: its suggestions
    // close and a phone's keyboard drops (a finger, unlike a mouse, moves no focus). Only
    // a box you type in: a focused radio or checkbox keeps its place in the Tab order
    const box = document.activeElement;
    if (
      box instanceof HTMLTextAreaElement ||
      (box instanceof HTMLInputElement &&
        (box.type === "search" || box.type === "text"))
    )
      box.blur();
    pressed.current = true;
    setPressing(true);
  };
  useEffect(() => {
    const release = (e?: Event) => {
      // a lifted finger with another still on the map is not a release
      // (no `instanceof TouchEvent`: desktop Firefox has no TouchEvent global)
      if (e && "touches" in e && (e as TouchEvent).touches.length > 0) return;
      // no tap: the browser would follow it with a mousedown on the map, which MapLibre
      // takes as a grab and stops the fit this release starts (the old fit stayed)
      // a touchend goes where its touch began: only the map finger's lift, not a second
      // finger's tap on the sheet
      if (
        e?.type === "touchend" &&
        resizedUnderFinger.current &&
        e.cancelable &&
        mapRef.current?.getContainer().contains(e.target as Node)
      )
        e.preventDefault();
      // pointerup comes before touchend: the touch isn't over yet
      if (e?.type !== "pointerup" && e?.type !== "mouseup") {
        mapTouch.current = false;
        resizedUnderFinger.current = false;
      }
      pressed.current = false;
      setPressing(false);
    };
    // touchend too: a touch sequence without pointer events (some WebViews, scripted
    // touches) would otherwise leave the map thinking a finger is still down
    // mouseup too: the mousedown a browser sends after a tap presses the map again
    const ends = [
      "mouseup",
      "pointerup",
      "pointercancel",
      "touchend",
      "touchcancel",
      "blur",
    ];
    for (const e of ends) window.addEventListener(e, release);
    return () => {
      for (const e of ends) window.removeEventListener(e, release);
    };
  }, []);

  // A resize under a finger waits for the finger to lift (see onResize).
  useEffect(() => {
    const map = mapRef.current;
    if (mapReady && map && !pressing) setCanvasSize(sizeOf(map));
  }, [pressing, mapReady]);

  // on a phone a projection turns the table until the row of resorts faces you
  const mapWidth = Number(canvasSize.split("x")[0]);
  const across =
    projection !== null && projection !== "air" && mapWidth < MD_BREAKPOINT_PX;

  // the relief steps back while a route or the bus lines are read
  // and gives way to the sunlight of the chosen hour, which draws its own
  const sunlit = table && projection === "sun";
  const projected = table && projectionNamed ? projection : null;
  const night = sunlit && sunHour !== null && sunHour.sun.altitudeDeg <= 0;
  const relief = sunlit
    ? 0.75
    : table
      ? 1
      : navigating
        ? 0.45
        : (RELIEF[terrainStyle] ?? RELIEF.Alpine);

  // One end and no route yet: nothing to fit, so if a panel has it, bring it into the
  // clear part, once per place and window size (afterwards the user may pan it away).
  const lone = origin && !destination ? origin : !origin ? destination : null;
  const loneKey = lone ? `${lone.lng},${lone.lat}/${canvasSize}` : "";

  // A dropped pin's card must not open under the trip card on top or the sheet (v1.9).
  // Google eases the camera to a dropped pin (BC-A1); ours centres it in the clear part
  // of the map, once per pin.
  const runIds =
    card?.kind === "resort" || card?.kind === "japan" ? card.runIds : undefined;
  const pin = card?.kind === "pin" ? card.at : null;

  // Follow camera. Keyed on its values: usePilot hands over a new object every render,
  // and an identity-keyed ease would follow each of its own moveend reports.
  const cam = pilot?.following ? pilot.camera : null;
  const camKey = cam
    ? `${cam.center[0].toFixed(6)},${cam.center[1].toFixed(6)},${Math.round(cam.bearing)},${cam.pitch},${cam.zoom.toFixed(2)}`
    : "";

  const served = useRef(from?.served ?? NOTHING_SERVED);
  const unserved = useRef(NOTHING_SERVED);
  useMapCamera(mapRef, {
    served,
    unserved,
    mapReady,
    piloting,
    pressed,
    pressing,
    route: {
      key: fitKey,
      lines: drawn.map((r) => r.geometry.coordinates as LngLat[]),
      ends: endPoints,
      slimSheet,
    },
    lone: lone && { key: loneKey, at: [lone.lng, lone.lat] },
    flyTo,
    pin: pin && { key: `${pin.lat},${pin.lng}`, at: [pin.lng, pin.lat] },
    // the region stays framed while its resort's card is open and after; a run's card in it
    // frames the run, and a dropped pin is centred, until they close
    ski:
      region && !runIds && card?.kind !== "line" && card?.kind !== "pin"
        ? {
            // framed again when a card comes or goes, which changes the clear part
            key: `region:${region.resortId}/${region.spots.length}/${card !== null}/${mapWidth}/${table}`,
            bounds: region.bounds,
            region,
          }
        : card && card.kind !== "pin"
          ? card.frame
          : null,
    hold: card?.kind === "lines",
    follow: cam && { key: camKey, camera: cam },
    table,
    home:
      table && atHome && !region && (styleReady || from)
        ? { key: `${mapWidth}/${across}`, across }
        : null,
    valley: valleyAsked > 0 ? { key: `${valleyAsked}`, across } : null,
    japan: japanAsked > 0 ? { key: `${japanAsked}` } : null,
  });
  useTableStage(mapRef, {
    styleReady,
    on: table,
    look: tableLook,
    block: elsewhere?.ground.block ?? null,
  });
  // after the stage: another resort's block brings its own shading
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new block has a new layer
  useEffect(() => {
    const map = mapReady ? mapRef.current?.getMap() : null;
    for (const layer of [BLOCK_SHADE, "shade-far", "shade"])
      if (map?.getLayer(layer)) {
        map.setPaintProperty(layer, "raster-brightness-max", night ? 0.3 : 1);
        map.setPaintProperty(layer, "raster-opacity", relief);
      }
  }, [mapReady, styleReady, relief, night, elsewhere?.id, table]);

  const active = routes[activeRoute] ?? null;

  const visibleIds =
    showBusLines && routeFilter && !shownResortIds ? [] : shownResortIds;
  function reportView(map: MapLibreMap) {
    setFarOut(map.getZoom() < FAR_ZOOM);
    const b = map.getBounds();
    onViewChange?.({
      bbox: {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
      },
      zoom: map.getZoom(),
    });
  }

  // the table is a new object each minute, and its lines a file the map reads anew
  // biome-ignore lint/correctness/useExhaustiveDependencies: by what is drawn of it
  const blockLines = useMemo(
    () =>
      elsewhere && {
        block: elsewhere.ground.block,
        lines: elsewhere.lines,
        lights: elsewhere.lights,
      },
    [elsewhere?.ground, elsewhere?.lines, elsewhere?.lights],
  );
  const blockRecord = elsewhere?.record;
  const blockId = elsewhere?.id;
  const blockSnow = useMemo(
    () =>
      blockRecord && blockId ? new Map([[blockId, blockRecord]]) : undefined,
    [blockRecord, blockId],
  );
  /** What is projected, on a label of another resort's block. */
  const blockValue = (shown: Projection, { id, open }: BlockLabel) => {
    const record = id === blockId ? blockRecord : undefined;
    if (shown === "lifts")
      return {
        name: t.runsOpenNow,
        value: open ? t.runsOpenShort[open] : "—",
      };
    if (shown === "air")
      return {
        name: t.summitTemps,
        value:
          record?.temperatureC == null ? "—" : `${minus(record.temperatureC)}°`,
      };
    if (shown === "snow" && snowAhead)
      return {
        name: t.forecastFor(snowAhead.date),
        value: fmtForecast(snowAhead.byResort.get(id) ?? null, t.estShort),
      };
    if (shown === "snow")
      return {
        name: t.newSnow24h,
        value:
          record?.newSnowCm == null
            ? "—"
            : `${estimatedCm(record.newSnowCm)} cm ${t.estShort}`,
      };
    return null;
  };

  const weatherByResort = weather
    ? new Map(weather.resorts.map((w) => [w.resortId, w]))
    : undefined;

  return (
    <>
      {/* before the map, so that Tab comes to it before the map's own buttons and links */}
      {japan && pinsReady && (
        <DotList
          map={mapRef.current ?? undefined}
          dots={japan.dots}
          onActive={setDotAt}
          onSelect={(id) => onChooseDot?.(id)}
        />
      )}
      <MapGL
        ref={mapRef}
        initialViewState={
          from?.view ??
          (table
            ? HAKUBA_VIEW
            : flatValley(window.innerWidth, window.innerHeight))
        }
        mapStyle={MAP_STYLE_URL}
        maxPitch={75}
        // react-map-gl ignores `undefined` and requires `null` to call map.setTerrain(null),
        // though its MapProps type omits `| null`.
        terrain={
          table
            ? { source: "terrain", exaggeration: TABLE_EXAGGERATION }
            : (null as unknown as undefined)
        }
        style={{ position: "absolute", inset: 0, zIndex: 0 }}
        locale={t.mapLibre}
        attributionControl={credits}
        interactiveLayerIds={[
          LODGING_LAYER,
          ALT_HIT_LAYER,
          SKI_HIT_LAYER,
          // only while drawn: MapLibre complains about a layer that isn't there
          ...(showBusLines ? [BUS_STOP_HIT_LAYER] : []),
          ...(japan ? [JAPAN_HIT_LAYER] : []),
          ...(japan || elsewhere ? [JAPAN_SKI_HIT_LAYER] : []),
        ]}
        onLoad={(e) => {
          // e2e checks what is actually drawn (layer order, rendered stop dots)
          if (process.env.NODE_ENV !== "production") {
            Object.assign(window, { __hakubaMap: e.target });
          }
          reportView(e.target);
          setCanvasSize(sizeOf(e.target));
          setMapReady(true);
          onTiles?.(); // whatever failed to load, nothing more is coming
          onLoad?.();
        }}
        // react-map-gl reports a map it couldn't make here too, as an error with no target
        onError={(e) => {
          console.error(e.error);
          if (!(e.target as unknown)) onNoGraphics?.();
        }}
        // before "load", which also waits for terrain, radar and the ski lines
        onSourceData={(e) => {
          if (!e.tile) return;
          // on the table the resorts stand on the terrain, not on the street map it hides
          const ground = e.sourceId === (table ? "terrain" : BASE_SOURCE);
          if (ground && e.isSourceLoaded) {
            // MapLibre put the markers down before the ground was there, and looks again only
            // when the map is idle, which moving snow and light can put off
            if (table && !grounded.current) e.target.fire("terrain");
            grounded.current = true;
            onTiles?.();
          }
          // a tile that hangs or fails must not hide the ones that arrived, nor terrain that
          // never comes the page
          else if (ground || e.sourceId === BASE_SOURCE)
            tilesTimer.current ??= setTimeout(
              () => onTiles?.(),
              table ? TERRAIN_WAIT_MS : TILES_WAIT_MS,
            );
        }}
        // not under a finger: a re-fit must never pull the map away mid-gesture
        onResize={(e) => {
          if (!pressed.current) setCanvasSize(sizeOf(e.target));
          else if (mapTouch.current) {
            resizedUnderFinger.current = true;
            gestures.endHold(); // nor a long-press: turning the phone drops no pin
          }
        }}
        onZoom={(e) => setFarOut(e.viewState.zoom < FAR_ZOOM)}
        onMoveEnd={(e: ViewStateChangeEvent) => reportView(e.target)}
        onStyleData={(e) => {
          keepRouteLayerOrder(e.target);
          if (e.target.getLayer(LODGING_LAYER)) setPinsReady(true);
          if (!styleReady && e.target.getLayer("table-top")) {
            setCanvasSize(sizeOf(e.target)); // the table's first view is due before "load"
            setStyleReady(true);
          }
        }}
        onDragStart={() => pilot?.onUserMove()}
        onMoveStart={(e) => {
          if (e.originalEvent) onGrab?.();
        }}
        // MapLibre names no event of the hand's for a wheel's move
        onWheel={() => onGrab?.()}
        // a phone's compass is there only to turn the map back (globals.css, v1.38)
        onRotate={(e) =>
          e.target
            .getContainer()
            .toggleAttribute(
              "data-turned",
              Math.abs(e.viewState.bearing) >= 0.5,
            )
        }
        // wired when the map is created, so a press during loading counts too
        onMouseDown={press}
        onTouchStart={(e) => {
          mapTouch.current = true;
          resizedUnderFinger.current = false;
          press();
          gestures.startHold(e);
        }}
        onTouchMove={gestures.moveHold}
        onTouchEnd={gestures.touchEnd}
        onTouchCancel={gestures.endHold}
        onClick={gestures.click}
        onDblClick={() => gestures.cancelPick()}
      >
        <ContextWatch
          mapRef={mapRef}
          table={table}
          onRestored={(map) => {
            const { lng, lat } = map.getCenter();
            onRestored({
              view: {
                longitude: lng,
                latitude: lat,
                zoom: map.getZoom(),
                pitch: map.getPitch(),
                bearing: map.getBearing(),
                padding: map.getPadding(),
              },
              // a move that was cut short is made again
              served:
                mapReady && !map.isMoving() ? served.current : unserved.current,
              canvasSize,
            });
          }}
        />
        <NavigationControl position="bottom-right" />
        {/* the table has its own weather, in its light */}
        {!table && (
          <WeatherParticles
            mapRef={mapRef}
            mapReady={mapReady}
            resorts={resorts}
            weather={weather}
          />
        )}
        {pin && (
          <Marker
            longitude={pin.lng}
            latitude={pin.lat}
            anchor="bottom"
            // above every other marker (they use z-index 1–5); a tap on it reaches the map
            style={{ zIndex: 6, pointerEvents: "none" }}
          >
            <DroppedPin />
          </Marker>
        )}
        {card?.kind === "line" && card.ring && (
          <Marker
            longitude={card.ring.lng}
            latitude={card.ring.lat}
            // a tap on it reaches the map; above the run, under the dropped pin
            style={{ zIndex: 5, pointerEvents: "none" }}
          >
            <span
              data-profile-ring
              aria-hidden="true"
              className="block size-5 rounded-full border-[3px] border-foreground bg-white/50 shadow-[0_0_0_2px_white]"
            />
          </Marker>
        )}
        <LodgingLayer lodging={lodging} />
        {/* on the table light means a projection, which this depth glow is not */}
        {!table && (
          <WeatherOverlay
            resorts={resorts}
            weather={weather}
            snowByResort={snowByResort}
          />
        )}
        {/* these go under the lodging pins, which must be on the map first */}
        {pinsReady && (
          <SkiLinesLayer
            runIds={card?.kind === "resort" ? runIds : undefined}
            visible={(showSkiLines || !!runIds) && !elsewhere}
            selectedId={card?.kind === "line" ? card.id : null}
            selectedResortId={
              card?.kind === "resort" && !(table && region) ? card.id : null
            }
            regionId={(table && region?.resortId) || null}
          />
        )}
        {japan && styleReady && (
          <JapanRelief blocks={japan.relief} opacity={relief} />
        )}
        {japan && pinsReady && (
          <>
            <SkiLinesLayer
              japan={japan.lines}
              runIds={card?.kind === "japan" ? runIds : undefined}
              visible={showSkiLines || !!runIds}
              selectedId={card?.kind === "line" ? card.id : null}
              selectedResortId={card?.kind === "japan" ? card.id : null}
            />
            <JapanResortsLayer
              dots={japan.dots}
              selectedId={
                dotAt ?? (card?.kind === "japan" ? `jp:${card.id}` : null)
              }
            />
          </>
        )}
        {!elsewhere && pinsReady && styleReady && (
          <ProjectionLayers
            mapRef={mapRef}
            shown={table ? projection : null}
            resorts={resorts}
            snowByResort={snowByResort}
            snowAhead={snowAhead}
            hour={sunHour}
          />
        )}
        {elsewhere && pinsReady && styleReady && (
          <ProjectionLayers
            key={`projection-${elsewhere.id}`}
            mapRef={mapRef}
            shown={table ? projection : null}
            resorts={elsewhere.labels}
            snowByResort={blockSnow}
            snowAhead={snowAhead}
            hour={sunHour}
            elsewhere={blockLines}
          />
        )}
        {elsewhere && pinsReady && (
          <SkiLinesLayer
            japan={elsewhere.lines}
            runIds={card?.kind === "japan" ? runIds : undefined}
            visible={showSkiLines || !!runIds}
            selectedId={card?.kind === "line" ? card.id : null}
            regionId={elsewhere.id}
          />
        )}
        {table && elsewhere && pinsReady && styleReady && (
          <TableLight
            key={elsewhere.id}
            mapRef={mapRef}
            ground={elsewhere.ground}
            name={elsewhere.name}
            resorts={elsewhere.resorts}
            snowByResort={elsewhere.snow}
            sun={sunlit ? (sunHour?.sun ?? null) : elsewhere.sun}
            sunHours={elsewhere.sunHours}
            weather={elsewhere.weather}
            projection={projection}
            selectedId={`jp:${elsewhere.id}`}
          />
        )}
        {elsewhere && (
          <BlockLabels
            labels={elsewhere.labels}
            openId={card?.kind === "japan" ? card.id : null}
            projected={
              projected ? (label) => blockValue(projected, label) : null
            }
            onSelect={(id) => onSelectDot?.(`jp:${id}`)}
          />
        )}
        {table && !elsewhere && pinsReady && styleReady && (
          <TableLight
            mapRef={mapRef}
            resorts={resorts}
            snowByResort={snowByResort}
            sun={sun}
            sunHours={sunHours}
            weather={airNow}
            projection={projection}
            selectedId={
              region?.resortId ?? (card?.kind === "resort" ? card.id : null)
            }
          />
        )}
        <BusLinesLayer visible={showBusLines} routeId={routeFilter} />
        <AlternateRoutes routes={routes} activeRoute={activeRoute} />
        {/* Route layers stay mounted, empty when unused, so MapLibre stacks them in this
          fixed order (it stacks by when a layer was added): bus line under the walk
          route, then the part already covered, the step highlight, and the bus
          stop dots on top. */}
        <RideLine route={ride?.route ?? null} color={ride?.color} />
        <TrailLayers
          active={active}
          covered={pilot?.covered ?? null}
          highlight={highlight}
        />
        <RideStops stops={ride?.stops} color={ride?.color} />
        {farOut &&
          resorts.some((r) => !visibleIds || visibleIds.includes(r.id)) && (
            <Marker
              latitude={HAKUBA_VIEW.latitude}
              longitude={HAKUBA_VIEW.longitude}
              // over the sea: centred, it hid the resorts of Nagano and Niigata
              anchor="bottom-right"
              style={{ zIndex: 5 }}
            >
              <button
                type="button"
                data-valley-marker
                disabled={piloting}
                className="min-h-11 rounded-full border-2 border-white bg-primary px-4 text-sm font-bold whitespace-nowrap text-primary-foreground shadow-md"
                onClick={(e) => {
                  e.stopPropagation();
                  const view = flatValley(
                    window.innerWidth,
                    window.innerHeight,
                  );
                  mapRef.current?.easeTo({
                    center: [view.longitude, view.latitude],
                    zoom: view.zoom,
                    duration: 600,
                  });
                }}
              >
                {t.hakubaValley} +
              </button>
            </Marker>
          )}
        <ResortMarkers
          resorts={farOut || elsewhere ? [] : resorts}
          shownResortIds={visibleIds}
          selectedResortId={selectedResortId}
          openResortId={card?.kind === "resort" ? card.id : null}
          piloting={piloting}
          weatherByResort={navigating ? undefined : weatherByResort}
          // bus lines and routes hide the depths, not the numbers of what is projected
          snowByResort={navigating && !projected ? undefined : snowByResort}
          snowWaiting={snowWaiting}
          onTable={table}
          projection={projected}
          snowAhead={snowAhead}
          onSelectResort={onSelectResort}
        />
        <LiveCamMarkers
          resorts={resorts}
          visible={showCams && !farOut && !elsewhere}
          selectedResortId={selectedResortId}
          piloting={piloting}
          onSelectCam={(id) => onSelectCam?.(id)}
        />
        {pilot?.puck && (
          <Marker
            longitude={pilot.puck[0]}
            latitude={pilot.puck[1]}
            // the rider stands on the spot: feet at the position, never rotated
            anchor="bottom"
            // not interactive: a drag that starts on your own position must pan the map
            // on top of everything, and never in the way of a tap
            style={{ zIndex: 5, pointerEvents: "none" }}
          >
            <Hero
              pose={pilot.pose}
              left={facesLeft(pilot.heading, pilot.camera?.bearing ?? 0)}
              alt={t.yourPosition}
              scale={2} // a tilted navigation map: big enough to find at a glance
            />
          </Marker>
        )}

        <SavedMarkers
          saved={saved}
          piloting={piloting}
          onSelectSaved={onSelectSaved}
        />
        <TripStopMarkers stops={stops} />
        <BoardingStop at={busStop} />
        <RouteLabels
          routes={routes}
          activeRoute={activeRoute}
          piloting={piloting}
          onSelectRoute={onSelectRoute}
        />
        <RideLabel ride={ride} piloting={piloting} />
        {destination && (
          <Marker
            latitude={destination.lat}
            longitude={destination.lng}
            anchor="bottom"
            // nothing to tap: a press here is a press on the map (a pan must start)
            style={{ zIndex: 1, pointerEvents: "none" }}
          >
            <PixelSprite
              id="flag"
              sprite={ICONS.flag}
              alt={t.destinationWord}
            />
          </Marker>
        )}
        {origin && (
          <Marker
            latitude={origin.lat}
            longitude={origin.lng}
            anchor={pilot ? "center" : "bottom"}
            // nothing to tap: a press here is a press on the map (a pan must start)
            style={{ pointerEvents: "none" }}
          >
            {pilot ? (
              <span
                role="img"
                aria-label={t.startingPoint}
                className="block size-[18px] rounded-full border-[3px] border-white bg-blue-600 shadow-[0_0_0_6px_rgb(37_99_235/0.2),0_1px_4px_rgb(0_0_0/0.4)]"
              />
            ) : (
              <Hero pose="idle" alt={t.startingPoint} />
            )}
          </Marker>
        )}
      </MapGL>
    </>
  );
}

/** Google's red dropped pin, at its size (27 × 43 px), its tip on the spot. */
function DroppedPin() {
  return (
    <svg
      data-dropped-pin
      aria-hidden="true"
      width="27"
      height="43"
      viewBox="0 0 27 43"
      className="drop-shadow-md"
    >
      <path
        d="M13.5 0C6 0 0 6 0 13.4 0 23.5 13.5 43 13.5 43S27 23.5 27 13.4C27 6 21 0 13.5 0Z"
        fill="#EA4335"
        stroke="#B31412"
      />
      <circle cx="13.5" cy="13.5" r="5" fill="#B31412" />
    </svg>
  );
}
