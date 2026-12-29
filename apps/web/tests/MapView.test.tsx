import { act, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Resort, Route } from "@/lib/api";
import { MAP_STYLE_URL } from "@/lib/map-config";
import type { Camera } from "@/lib/nav/camera";
import { type LngLat, mapPadding } from "@/lib/route-geo";
import type { SavedMarker } from "@/lib/saved-places";
import { type Padding, regionView } from "@/lib/table";
import type { CardOnMap } from "@/lib/use-map-card";
import walkFixture from "./fixtures/route-walk.json";

// Task 67: under load the pilot drag sometimes did nothing. The follow camera's ease was
// scheduled in an effect; a press that landed after React committed but before that
// effect ran made React flush it first, with the old "not pressing" value, so the ease
// started inside the press and MapLibre's easeTo cancelled the drag. The mock map below
// presses in that exact window (its layout effect runs at commit, before passive effects).
const h = vi.hoisted(() => {
  const s = {
    props: {} as Record<string, (...a: unknown[]) => void>,
    pressOnNextCommit: false,
    // where the map's canvas is and where it projects a point (the camera tests change them)
    canvas: { clientHeight: 800, clientWidth: 400 },
    projected: { x: 200, y: 400 },
    // what react-map-gl's getMap() hands out, for what its ref doesn't pass on
    raw: {
      getLayer: (id: string) => ({ id }),
      setPaintProperty: vi.fn(),
      on: (name: string, then: () => void) => s.heard.set(name, then),
      off: () => {},
      moving: false,
      isMoving: () => s.raw.moving,
      getCenter: () => ({ lng: 137.9, lat: 36.66 }),
      getZoom: () => 12.5,
      getPitch: () => 60,
      getBearing: () => 33,
      getPadding: () => ({ top: 1, right: 2, bottom: 3, left: 4 }),
    },
    // what listens on that map
    heard: new Map<string, () => void>(),
    map: {
      getMap: () => s.raw,
      easeTo: vi.fn(),
      fitBounds: vi.fn(),
      flyTo: vi.fn(),
      getZoom: () => 14,
      getCenter: () => ({ lng: 137.85, lat: 36.69 }),
      getPitch: () => 0,
      getBearing: () => 0,
      project: () => s.projected,
      getStyle: () => ({ layers: [] }),
      getCanvas: () => s.canvas,
      getBounds: () => ({
        getSouth: () => 36.6,
        getWest: () => 137.8,
        getNorth: () => 36.8,
        getEast: () => 137.9,
      }),
    },
  };
  return s;
});

vi.mock("maplibre-gl", () => ({
  setWorkerUrl: () => {},
  addProtocol: () => {},
}));
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  const MapGL = React.forwardRef(function MapGL(
    p: Record<string, unknown> & { children?: ReactNode },
    ref,
  ) {
    h.props = p as typeof h.props;
    React.useImperativeHandle(ref, () => h.map);
    React.useLayoutEffect(() => {
      if (!h.pressOnNextCommit) return;
      h.pressOnNextCommit = false;
      (p.onMouseDown as () => void)?.();
    });
    return <div data-map>{p.children}</div>;
  });
  const Nothing = () => null;
  const Marker = (p: { onClick?: (e: unknown) => void }) =>
    p.onClick ? (
      <button
        type="button"
        data-marker
        onClick={() =>
          p.onClick?.({ originalEvent: { stopPropagation: () => {} } })
        }
      />
    ) : null;
  return {
    __esModule: true,
    default: MapGL,
    Layer: Nothing,
    Marker,
    NavigationControl: Nothing,
    Source: Nothing,
  };
});

const { default: MapView } = await import("@/components/MapView");

const RESORT = {
  id: "happo-one",
  name: { en: "Hakuba Happo-One", ja: "白馬八方尾根" },
  accessPoints: [{ coord: { lat: 36.69, lng: 137.83 } }],
} as unknown as Resort;
const SAVED = {
  id: "s1",
  coord: { lat: 36.7, lng: 137.84 },
  name: "Hotel",
  icon: "hotel",
} as unknown as SavedMarker;

const cam = (lng: number): Camera => ({
  center: [lng, 36.7],
  bearing: 0,
  pitch: 45,
  zoom: 16,
});

function view(
  camera: Camera | null,
  onPickOrigin: (c: { lat: number; lng: number }) => void = () => {},
  markers: {
    onSelectResort?: (id: string) => void;
    onSelectSaved?: (id: string) => void;
  } = {},
  extra: Partial<Parameters<typeof MapView>[0]> = {},
) {
  return (
    <MapView
      resorts={markers.onSelectResort ? [RESORT] : []}
      selectedResortId={null}
      origin={null}
      destination={null}
      routes={[]}
      activeRoute={0}
      lodging={[]}
      busStop={null}
      ride={null}
      flyTo={null}
      onPickOrigin={onPickOrigin}
      onSelectResort={markers.onSelectResort ?? (() => {})}
      saved={markers.onSelectSaved ? [SAVED] : []}
      onSelectSaved={markers.onSelectSaved}
      pilot={
        camera && {
          camera,
          puck: camera.center,
          heading: 0,
          covered: [],
          following: true,
          onUserMove: () => {},
          pose: "walk",
        }
      }
      {...extra}
    />
  );
}

// what an open card puts on the map: a dropped pin, or a run framed by `frame`
const pinCard = (at: { lat: number; lng: number }): CardOnMap => ({
  kind: "pin",
  at,
});
const runCard = (frame: {
  key: string;
  bounds: [LngLat, LngLat];
  spots?: [number, number, number][];
}) => ({ kind: "line", id: "r1", ring: null, frame }) satisfies CardOnMap;

describe("MapView basemap (SPEC-web-app v1.30)", () => {
  it("hands MapLibre the plain style URL on the first render", () => {
    render(view(null));
    expect(h.props.mapStyle).toBe(MAP_STYLE_URL);
  });
});

describe("MapView follow camera (Task 67)", () => {
  beforeEach(() => {
    // jsdom has no matchMedia (prefersReducedMotion reads it)
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    h.map.easeTo.mockClear();
    h.pressOnNextCommit = false;
  });

  it("follows each new camera when nothing is pressed", () => {
    const { rerender } = render(view(cam(137.85)));
    act(() => h.props.onLoad({ target: h.map }));
    expect(h.map.easeTo).toHaveBeenCalledTimes(1);
    rerender(view(cam(137.86)));
    expect(h.map.easeTo).toHaveBeenCalledTimes(2);
  });

  it("a press that lands before the new camera's effect ran does not ease mid-press", () => {
    const { rerender } = render(view(cam(137.85)));
    act(() => h.props.onLoad({ target: h.map }));
    h.map.easeTo.mockClear();

    h.pressOnNextCommit = true;
    rerender(view(cam(137.86))); // a GPS fix commits; the finger goes down right then
    expect(h.map.easeTo).not.toHaveBeenCalled();

    // released without dragging: the camera catches up
    act(() => {
      window.dispatchEvent(new Event("pointerup"));
    });
    expect(h.map.easeTo).toHaveBeenCalledTimes(1);
    expect(h.map.easeTo.mock.calls[0][0]).toMatchObject({
      center: [137.86, 36.7],
    });
  });
});

// issue #312, U5: MapLibre's own restore leaves the 3D table smeared
describe("MapView after the system gave its graphics back", () => {
  const at = { lat: 36.7, lng: 137.84 };
  const opened = () => {
    render(view(null, undefined, undefined, { flyTo: at }));
    act(() => h.props.onLoad({ target: h.map }));
    expect(h.map.flyTo).toHaveBeenCalledTimes(1);
    h.map.flyTo.mockClear();
  };
  const restored = () => {
    const old = document.querySelector("[data-map]");
    act(() => h.heard.get("webglcontextrestored")?.());
    act(() => h.props.onLoad({ target: h.map }));
    expect(document.querySelector("[data-map]")).not.toBe(old);
  };
  beforeEach(() => {
    h.map.flyTo.mockClear();
    h.raw.moving = false;
  });

  it("is a new map, standing where the old one was left", () => {
    opened();
    restored();
    expect(h.props.initialViewState).toEqual({
      longitude: 137.9,
      latitude: 36.66,
      zoom: 12.5,
      pitch: 60,
      bearing: 33,
      padding: { top: 1, right: 2, bottom: 3, left: 4 },
    });
    // the user may have gone on from the place they searched for
    expect(h.map.flyTo).not.toHaveBeenCalled();
  });

  it("makes a move again that was cut short", () => {
    opened();
    h.raw.moving = true;
    restored();
    expect(h.map.flyTo).toHaveBeenCalledTimes(1);
  });
});

// iPhone QA (2026-11-02): a tap on the map during navigation or its preview dropped a
// new start, which replaced the trip being followed. Taps pick a start only when
// planning, never while the pilot owns the map.
describe("MapView taps while navigating", () => {
  const tap = () =>
    h.props.onClick({
      features: [],
      lngLat: { lat: 36.7, lng: 137.85 },
      originalEvent: { detail: 1 },
    });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Google Maps' dropped pin (BC-A1): a click puts a pin and its card down; only the card's
  // buttons edit the trip
  it("planning, mouse: a click drops a pin (after the double-click window) and sets no start", () => {
    const pick = vi.fn();
    const drop = vi.fn();
    render(view(null, pick, {}, { onDropPin: drop }));
    act(() => tap());
    act(() => vi.advanceTimersByTime(299));
    expect(drop).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(drop).toHaveBeenCalledWith({ lat: 36.7, lng: 137.85 }, null, null);
    expect(pick).not.toHaveBeenCalled();
  });

  it("navigating or previewing: a tap drops nothing", () => {
    const pick = vi.fn();
    const drop = vi.fn();
    render(view(cam(137.85), pick, {}, { onDropPin: drop }));
    act(() => tap());
    act(() => vi.advanceTimersByTime(400));
    expect(pick).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();
  });

  it("navigating or previewing: a resort or saved-place marker changes nothing", () => {
    const resort = vi.fn();
    const saved = vi.fn();
    render(
      view(cam(137.85), () => {}, {
        onSelectResort: resort,
        onSelectSaved: saved,
      }),
    );
    for (const m of document.querySelectorAll("[data-marker]"))
      fireEvent.click(m);
    expect(resort).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
  });

  it("planning: the same markers still choose the resort / saved place", () => {
    const resort = vi.fn();
    const saved = vi.fn();
    render(
      view(null, () => {}, { onSelectResort: resort, onSelectSaved: saved }),
    );
    for (const m of document.querySelectorAll("[data-marker]"))
      fireEvent.click(m);
    expect(resort).toHaveBeenCalledWith("happo-one");
    expect(saved).toHaveBeenCalledWith("s1");
  });
});

// Cluster A (docs/ux/2026-11-03-ux-review.md): one tap on the phone map replaced the start
// with "Dropped pin", with no undo. Google Maps (BC-A1, docs/ux/behaviour-cards.md): a tap
// on the map changes nothing; a long-press drops a pin with a card, and only a button on
// the card edits the trip. Hold time and slop are the platform defaults: UIKit's long
// press (0.5 s, 10 pt allowable movement), Android's long-press timeout (400–500 ms).
describe("MapView touch: a tap looks, a long-press drops a pin", () => {
  const at = { lat: 36.7, lng: 137.85 };
  const touch = (name: string, x = 100, y = 100, fingers = 1) =>
    h.props[name]({
      point: { x, y },
      points: Array.from({ length: fingers }, () => ({ x, y })),
      lngLat: at,
      originalEvent: {},
    });
  const click = (features: unknown[] = []) =>
    h.props.onClick({ features, lngLat: at, originalEvent: { detail: 1 } });
  const tapMap = (features: unknown[] = []) => {
    touch("onTouchStart");
    touch("onTouchEnd");
    click(features);
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a tap on empty map keeps the start: nothing is picked, an open card closes", () => {
    const pick = vi.fn();
    const drop = vi.fn();
    const mapTap = vi.fn();
    render(view(null, pick, {}, { onDropPin: drop, onMapTap: mapTap }));
    act(() => tapMap());
    act(() => vi.advanceTimersByTime(800));
    expect(pick).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();
    expect(mapTap).toHaveBeenCalledTimes(1);
  });

  it("a long-press drops a pin there; its own lift-off click closes nothing", () => {
    const pick = vi.fn();
    const drop = vi.fn();
    const mapTap = vi.fn();
    render(view(null, pick, {}, { onDropPin: drop, onMapTap: mapTap }));
    act(() => touch("onTouchStart"));
    act(() => vi.advanceTimersByTime(499));
    expect(drop).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(drop).toHaveBeenCalledWith(at, null, null);
    act(() => {
      touch("onTouchEnd");
      click();
    });
    act(() => vi.advanceTimersByTime(800));
    expect(pick).not.toHaveBeenCalled();
    expect(mapTap).not.toHaveBeenCalled();
  });

  it("a pan (finger moves past 10 px), a pinch (two fingers) or an early lift drops nothing", () => {
    const drop = vi.fn();
    render(view(null, () => {}, {}, { onDropPin: drop }));
    act(() => {
      touch("onTouchStart");
      touch("onTouchMove", 100, 111);
    });
    act(() => vi.advanceTimersByTime(800));
    act(() => touch("onTouchStart", 100, 100, 2));
    act(() => vi.advanceTimersByTime(800));
    act(() => {
      touch("onTouchStart");
      touch("onTouchEnd");
    });
    act(() => vi.advanceTimersByTime(800));
    expect(drop).not.toHaveBeenCalled();
  });

  it("a finger that wobbles within 10 px still counts as a press", () => {
    const drop = vi.fn();
    render(view(null, () => {}, {}, { onDropPin: drop }));
    act(() => {
      touch("onTouchStart");
      touch("onTouchMove", 106, 104);
    });
    act(() => vi.advanceTimersByTime(500));
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it("a tap on a hotel pin opens that hotel's card, named", () => {
    const pick = vi.fn();
    const drop = vi.fn();
    render(view(null, pick, {}, { onDropPin: drop }));
    act(() =>
      tapMap([
        {
          layer: { id: "lodging-pins" },
          geometry: { type: "Point", coordinates: [137.86, 36.71] },
          properties: { name: "Hotel Hakuba", placeId: "osm:node/7" },
        },
      ]),
    );
    act(() => vi.advanceTimersByTime(800));
    expect(drop).toHaveBeenCalledWith(
      { lat: 36.71, lng: 137.86 },
      "Hotel Hakuba",
      "osm:node/7",
    );
    expect(pick).not.toHaveBeenCalled();
  });

  it("a mouse click on a hotel pin drops the pin at the hotel, named", () => {
    const pick = vi.fn();
    const drop = vi.fn();
    render(view(null, pick, {}, { onDropPin: drop }));
    act(() =>
      click([
        {
          layer: { id: "lodging-pins" },
          geometry: { type: "Point", coordinates: [137.86, 36.71] },
          properties: { name: "Hotel Hakuba", placeId: "osm:node/7" },
        },
      ]),
    );
    act(() => vi.advanceTimersByTime(400));
    expect(drop).toHaveBeenCalledWith(
      { lat: 36.71, lng: 137.86 },
      "Hotel Hakuba",
      "osm:node/7",
    );
    expect(pick).not.toHaveBeenCalled();
  });

  // S4 (journey matrix): a long-press that lands on a hotel pin is about that hotel
  it("a long-press on a hotel pin drops the pin at the hotel, named", () => {
    const drop = vi.fn();
    render(view(null, () => {}, {}, { onDropPin: drop }));
    act(() =>
      h.props.onTouchStart({
        point: { x: 100, y: 100 },
        points: [{ x: 100, y: 100 }],
        lngLat: at,
        originalEvent: {},
        features: [
          {
            layer: { id: "lodging-pins" },
            geometry: { type: "Point", coordinates: [137.86, 36.71] },
            properties: { name: "Hotel Hakuba", placeId: "osm:node/7" },
          },
        ],
      }),
    );
    act(() => vi.advanceTimersByTime(500));
    expect(drop).toHaveBeenCalledWith(
      { lat: 36.71, lng: 137.86 },
      "Hotel Hakuba",
      "osm:node/7",
    );
  });

  // SPEC-ski-runs v1.1: a run or lift says what it is, by finger or mouse
  const LIFT = {
    layer: { id: "ski-lines-hit" },
    geometry: { type: "LineString", coordinates: [] },
    properties: {
      id: "l1",
      kind: "lift",
      name: "Alpen Quad",
      liftType: "chair_lift",
      resortId: "happo-one",
    },
  };
  it("a tap or click on a run or lift opens its card and picks nothing", () => {
    const pick = vi.fn();
    const line = vi.fn();
    render(
      view(null, pick, {}, { onDropPin: () => {}, onSelectSkiLine: line }),
    );
    act(() => tapMap([LIFT]));
    act(() => click([LIFT]));
    act(() => vi.advanceTimersByTime(800));
    expect(line).toHaveBeenCalledTimes(2);
    expect(line).toHaveBeenCalledWith({
      id: "l1",
      kind: "lift",
      name: "Alpen Quad",
      difficulty: null,
      liftType: "chair_lift",
      resortId: "happo-one",
      distanceM: null,
      minElevationM: null,
      maxElevationM: null,
      slopePct: null,
      durationS: null,
    });
    expect(pick).not.toHaveBeenCalled();
  });

  // v1.6: the tap targets overlap, and the one drawn on top is not always the nearest
  it("a tap takes the nearest line, and asks where two are too close to tell", () => {
    const line = vi.fn();
    const ask = vi.fn();
    render(
      view(
        null,
        () => {},
        {},
        {
          onDropPin: () => {},
          onSelectSkiLine: line,
          onChooseSkiLine: ask,
        },
      ),
    );
    const at = (id: string, y: number) => ({
      ...LIFT,
      geometry: {
        type: "LineString",
        coordinates: [
          [0, y],
          [100, y],
        ],
      },
      properties: { ...LIFT.properties, id },
    });
    const tap = (features: unknown[]) =>
      act(() => {
        touch("onTouchStart");
        touch("onTouchEnd");
        h.props.onClick({
          features,
          lngLat: { lng: 0, lat: 0 },
          point: { x: 50, y: 0 },
          target: { project: ([x, y]: number[]) => ({ x, y }) },
          originalEvent: { detail: 1 },
        });
      });
    tap([at("top", 8), at("near", 0)]);
    expect(line).toHaveBeenCalledWith(expect.objectContaining({ id: "near" }));
    expect(ask).not.toHaveBeenCalled();
    tap([at("top", 3), at("near", 0)]);
    expect(ask).toHaveBeenCalledWith([
      expect.objectContaining({ id: "near" }),
      expect.objectContaining({ id: "top" }),
    ]);
    expect(line).toHaveBeenCalledTimes(1);
  });

  // a mouse double-click zooms; in a resort most land on a run's 16 px band
  it("a mouse double-click on a run zooms and opens no card", () => {
    const line = vi.fn();
    render(view(null, () => {}, {}, { onSelectSkiLine: line }));
    act(() => click([LIFT]));
    act(() =>
      h.props.onClick({
        features: [LIFT],
        lngLat: at,
        originalEvent: { detail: 2 },
      }),
    );
    act(() => vi.advanceTimersByTime(800));
    expect(line).not.toHaveBeenCalled();
  });

  it("a long-press on a run drops a pin; its lift-off opens no run card", () => {
    const drop = vi.fn();
    const line = vi.fn();
    render(
      view(null, () => {}, {}, { onDropPin: drop, onSelectSkiLine: line }),
    );
    act(() => touch("onTouchStart"));
    act(() => vi.advanceTimersByTime(500));
    act(() => {
      touch("onTouchEnd");
      click([LIFT]);
    });
    expect(drop).toHaveBeenCalledTimes(1);
    expect(line).not.toHaveBeenCalled();
  });

  it("an open stop box takes a tap on a run as the stop's point", () => {
    const pick = vi.fn();
    const line = vi.fn();
    render(view(null, pick, {}, { placingStop: true, onSelectSkiLine: line }));
    act(() => click([LIFT]));
    act(() => vi.advanceTimersByTime(400));
    expect(line).not.toHaveBeenCalled();
    expect(pick).toHaveBeenCalledWith(at);
  });

  // SPEC-japan-resorts: at a country's scale the finger-sized targets overlap
  it("a tap on resort dots opens the nearest one; an open stop box takes the point", () => {
    const DOT = (id: string, x: number) => ({
      layer: { id: "japan-resorts-hit" },
      geometry: { type: "Point", coordinates: [x, 100] },
      properties: { id },
    });
    const dots = [DOT("jp:far", 90), DOT("jp:near", 104), DOT("jp:mid", 107)];
    const event = {
      features: dots,
      lngLat: at,
      point: { x: 100, y: 100 },
      target: { project: ([x, y]: [number, number]) => ({ x, y }) },
      originalEvent: { detail: 1 },
    };
    const pick = vi.fn();
    const drop = vi.fn();
    const dot = vi.fn();
    const props = { onDropPin: drop, onSelectDot: dot };
    const { rerender } = render(view(null, pick, {}, props));
    act(() => h.props.onClick(event));
    act(() => vi.advanceTimersByTime(400));
    expect(dot).toHaveBeenCalledWith("jp:near");
    expect(drop).not.toHaveBeenCalled();
    rerender(view(null, pick, {}, { ...props, placingStop: true }));
    act(() => h.props.onClick(event));
    act(() => vi.advanceTimersByTime(400));
    expect(dot).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith(at);
  });

  it("an open stop box still takes a tap: the user asked for a point", () => {
    const pick = vi.fn();
    render(view(null, pick, {}, { placingStop: true, onDropPin: () => {} }));
    act(() => tapMap());
    act(() => vi.advanceTimersByTime(400));
    expect(pick).toHaveBeenCalledWith(at);
  });

  it("navigating or previewing: a long-press drops nothing", () => {
    const drop = vi.fn();
    render(view(cam(137.85), () => {}, {}, { onDropPin: drop }));
    act(() => touch("onTouchStart"));
    act(() => vi.advanceTimersByTime(800));
    expect(drop).not.toHaveBeenCalled();
  });

  // v1.9 (found by e2e): the top trip card covers the map's top edge, so a pin dropped
  // there opened its card underneath it. Google eases the camera to a dropped pin (BC-A1);
  // ours does too, once the finger is up (an ease inside a press cancels gestures, T67)
  it("a dropped pin brings the camera to it, clear of the top card and the sheet, after the finger lifts", () => {
    h.map.easeTo.mockClear();
    const extra = { card: pinCard(at) };
    const { rerender } = render(view(null, () => {}, {}, {}));
    act(() => h.props.onLoad({ target: h.map }));
    act(() => touch("onTouchStart"));
    rerender(view(null, () => {}, {}, extra));
    expect(h.map.easeTo).not.toHaveBeenCalled(); // finger still down
    act(() => {
      window.dispatchEvent(new Event("touchend"));
    });
    expect(h.map.easeTo).toHaveBeenCalledTimes(1);
    const [opts] = h.map.easeTo.mock.calls[0] as [
      { center: [number, number]; padding: { top: number; bottom: number } },
    ];
    expect(opts.center).toEqual([at.lng, at.lat]);
    expect(opts.padding.top).toBeGreaterThanOrEqual(120); // the trip card
    expect(opts.padding.bottom).toBeGreaterThanOrEqual(0.4 * 800); // the sheet
    // the same pin doesn't pull the camera again on later renders
    rerender(view(null, () => {}, {}, { card: pinCard({ ...at }) }));
    expect(h.map.easeTo).toHaveBeenCalledTimes(1);
  });
});

// SPEC-ski-runs v1.5: a picked run, lift or resort is framed clear of its card
describe("MapView frames a picked run or resort", () => {
  const RUN = {
    key: "r1",
    bounds: [
      [137.8, 36.7],
      [137.81, 36.71],
    ] as [LngLat, LngLat],
  };
  const RESORT_LINES = {
    key: "resort:happo-one",
    bounds: [
      [137.79, 36.69],
      [137.83, 36.72],
    ] as [LngLat, LngLat],
  };
  const walk = walkFixture as unknown as Route;
  const fits = () =>
    h.map.fitBounds.mock.calls as [
      [LngLat, LngLat],
      {
        padding: { top: number; bottom: number };
        absolutePadding?: boolean;
        maxZoom?: number;
      },
    ][];
  // something on the page at this top edge, as a card or the sheet would be
  const cover = (attr: string, top: number) => {
    const el = document.createElement("div");
    el.setAttribute(attr, "");
    el.getBoundingClientRect = () => ({ top }) as DOMRect;
    document.body.append(el);
    return el;
  };

  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    h.map.fitBounds.mockClear();
    h.map.easeTo.mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const el of document.querySelectorAll("[data-map-card], [data-sheet]"))
      el.remove();
  });
  // past the sheet's 200 ms height transition, when the fit measures the covers
  const settle = () => act(() => vi.advanceTimersByTime(300));

  it("on the table a line is framed by its heights, seen the way you were looking", () => {
    cover("data-map-card", 500);
    const spots: [number, number, number][] = [
      [137.8, 36.7, 1400],
      [137.81, 36.71, 900],
    ];
    const { rerender } = render(view(null, () => {}, {}, { table: true }));
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    h.map.easeTo.mockClear();
    const frame = { ...RUN, spots };
    rerender(view(null, () => {}, {}, { table: true, card: runCard(frame) }));
    settle();
    expect(h.map.fitBounds).not.toHaveBeenCalled();
    const [opts] = h.map.easeTo.mock.calls.at(-1) as [
      {
        zoom: number;
        pitch: number;
        bearing: number;
        padding: { bottom: number };
      },
    ];
    expect(opts).toMatchObject({ pitch: 60, bearing: h.map.getBearing() });
    expect(opts.zoom).toBeLessThanOrEqual(16);
    // the card, and the outline around the line
    expect(opts.padding.bottom).toBeGreaterThan(800 - 500);
  });

  it("the drawn ground's height counts in metres, and a tile not there yet for nothing", () => {
    const spots: [number, number, number][] = [
      [137.8, 36.7, 1400],
      [137.81, 36.71, 900],
    ];
    const framed = (drawn: (() => number) | undefined) => {
      Object.assign(h.map, { queryTerrainElevation: drawn });
      const { rerender, unmount } = render(
        view(null, () => {}, {}, { table: true }),
      );
      act(() => h.props.onLoad({ target: h.map }));
      settle();
      h.map.easeTo.mockClear();
      const card = runCard({ ...RUN, spots });
      rerender(view(null, () => {}, {}, { table: true, card }));
      settle();
      const [{ center, zoom, padding }] = h.map.easeTo.mock.calls.at(-1) as [
        ReturnType<typeof regionView> & { padding: Padding },
      ];
      unmount();
      return { center, zoom, padding };
    };
    try {
      const { padding, ...own } = framed(undefined);
      const room = { width: 400, height: 800, padding };
      const line = { ...room, region: { spots, bearing: 0 }, maxZoom: 16 };
      // MapLibre answers 0, not null, where no tile has loaded
      expect(framed(() => 0).center[1]).toBeCloseTo(own.center[1], 4);
      // and 1.5 times the height where one has
      const real = regionView({ ...line, ground: () => 1150 });
      expect(framed(() => 1725)).toMatchObject({
        center: real.center,
        zoom: real.zoom,
      });
    } finally {
      Object.assign(h.map, { queryTerrainElevation: undefined });
    }
  });

  it("asking which line was meant leaves the region where it was tapped", () => {
    const region = {
      resortId: "happo-one",
      bounds: RUN.bounds,
      spots: [
        [137.8, 36.7, 1400],
        [137.81, 36.71, 900],
      ] as [number, number, number][],
      bearing: -90,
    };
    const { rerender } = render(
      view(null, () => {}, {}, { table: true, region }),
    );
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    expect(h.map.easeTo).toHaveBeenCalled();
    h.map.easeTo.mockClear();
    const card: CardOnMap = { kind: "lines", frame: null };
    rerender(view(null, () => {}, {}, { table: true, region, card }));
    settle();
    expect(h.map.easeTo).not.toHaveBeenCalled();
  });

  it("fits a tapped run's whole line once, above its card, after the finger lifts", () => {
    cover("data-map-card", 500); // the card's top edge on the 400 x 800 map
    const { rerender } = render(view(null));
    act(() => h.props.onLoad({ target: h.map }));
    act(() => h.props.onMouseDown());
    rerender(view(null, () => {}, {}, { card: runCard(RUN) }));
    settle();
    expect(h.map.fitBounds).not.toHaveBeenCalled(); // the button is still down
    act(() => {
      window.dispatchEvent(new Event("mouseup"));
    });
    settle();
    expect(fits()).toHaveLength(1);
    const [bounds, opts] = fits()[0];
    expect(bounds).toEqual(RUN.bounds);
    expect(opts).toMatchObject({ absolutePadding: true, maxZoom: 16 });
    expect(opts.padding.bottom).toBeGreaterThanOrEqual(800 - 500);
    expect(opts.padding.top).toBeGreaterThanOrEqual(118); // the trip card
    // later renders of the same pick leave the map where the user takes it
    rerender(view(null, () => {}, {}, { card: runCard({ ...RUN }) }));
    settle();
    expect(fits()).toHaveLength(1);
    // a resort card frames all its lines
    rerender(
      view(
        null,
        () => {},
        {},
        { card: { kind: "resort", id: "happo-one", frame: RESORT_LINES } },
      ),
    );
    settle();
    expect(fits()).toHaveLength(2);
    expect(fits()[1][0]).toEqual(RESORT_LINES.bounds);
    // closed, then the same run picked again: framed again
    rerender(view(null, () => {}, {}, { card: null }));
    rerender(view(null, () => {}, {}, { card: runCard(RUN) }));
    settle();
    expect(fits()).toHaveLength(3);
  });

  it("waits for the sheet again when the same run is picked again", () => {
    cover("data-map-card", 500);
    const { rerender } = render(
      view(null, () => {}, {}, { card: runCard(RUN) }),
    );
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    expect(fits()).toHaveLength(1);
    rerender(view(null, () => {}, {}, { card: null }));
    rerender(view(null, () => {}, {}, { card: runCard(RUN) }));
    expect(fits()).toHaveLength(1); // the sheet is still moving
    settle();
    expect(fits()).toHaveLength(2);
  });

  it("measures the sheet where it settles, not where it was when the card opened", () => {
    cover("data-map-card", 600);
    const sheet = cover("data-sheet", 760); // swiped low
    render(view(null, () => {}, {}, { card: runCard(RUN) }));
    act(() => h.props.onLoad({ target: h.map }));
    // the new destination collapses the sheet up to 500 px within its 200 ms transition
    sheet.getBoundingClientRect = () => ({ top: 500 }) as DOMRect;
    settle();
    expect(fits()).toHaveLength(1);
    expect(fits()[0][1].padding.bottom).toBeGreaterThanOrEqual(800 - 500);
  });

  it("on a phone, a sheet hidden there covers nothing", () => {
    cover("data-map-card", 600);
    cover("data-sheet", 100).setAttribute("data-phone-hidden", "");
    render(view(null, () => {}, {}, { card: runCard(RUN) }));
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    expect(fits()[0][1].padding.bottom).toBeLessThan(800 - 100);
  });

  it("a long-pressed pin replacing the card fits no route: the pin's ease frames it", () => {
    cover("data-map-card", 500);
    const route = { routes: [walk], origin: { lat: 36.69, lng: 137.85 } };
    const { rerender } = render(
      view(null, () => {}, {}, { ...route, card: runCard(RUN) }),
    );
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    expect(fits()).toHaveLength(1);
    // the finger is down; the long-press timer drops a pin and the card becomes the pin's
    act(() => h.props.onMouseDown());
    rerender(
      view(
        null,
        () => {},
        {},
        {
          ...route,
          card: pinCard({ lat: 36.7, lng: 137.85 }),
        },
      ),
    );
    expect(fits()).toHaveLength(1);
    act(() => {
      window.dispatchEvent(new Event("mouseup"));
    });
    settle();
    expect(fits()).toHaveLength(1);
    expect(h.map.easeTo).toHaveBeenCalled();
  });

  it("on a phone, keeps clear of the sheet when it stands above the card", () => {
    cover("data-map-card", 600);
    cover("data-sheet", 450);
    render(view(null, () => {}, {}, { card: runCard(RUN) }));
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    expect(fits()[0][1].padding.bottom).toBeGreaterThanOrEqual(800 - 450);
  });

  it("the route fit waits while a ski card is open, then fits the route on close", () => {
    cover("data-map-card", 500);
    const route = { routes: [walk], origin: { lat: 36.69, lng: 137.85 } };
    const { rerender } = render(
      view(null, () => {}, {}, { ...route, card: runCard(RUN) }),
    );
    act(() => h.props.onLoad({ target: h.map }));
    settle();
    expect(fits()).toHaveLength(1);
    expect(fits()[0][0]).toEqual(RUN.bounds);
    rerender(view(null, () => {}, {}, { ...route, card: null }));
    expect(fits()).toHaveLength(2);
    expect(fits()[1][0]).not.toEqual(RUN.bounds);
  });
});

// Characterization of every camera move MapView makes, so that moving them into one
// module changes none: what each move asks MapLibre for, when it waits, and which one the
// camera ends on when two are due at once.
describe("MapView camera moves (characterization)", () => {
  const walk = walkFixture as unknown as Route;
  const walkLine = walk.geometry.coordinates as LngLat[];
  const START = { lat: 36.697364, lng: 137.853928 };
  const END = { lat: 36.699198, lng: 137.862239 };
  const trip = { routes: [walk], origin: START, destination: END };
  const RUN = {
    key: "r1",
    bounds: [
      [137.8, 36.7],
      [137.81, 36.71],
    ] as [LngLat, LngLat],
  };
  const box = (points: LngLat[]) => [
    [
      Math.min(...points.map((p) => p[0])),
      Math.min(...points.map((p) => p[1])),
    ],
    [
      Math.max(...points.map((p) => p[0])),
      Math.max(...points.map((p) => p[1])),
    ],
  ];
  const fits = () => h.map.fitBounds.mock.calls;
  const eases = () => h.map.easeTo.mock.calls;
  /** The move the camera ends on: MapLibre's last call replaces any before it. */
  const lastMove = () =>
    (["easeTo", "fitBounds", "flyTo"] as const)
      .flatMap((name) =>
        h.map[name].mock.invocationCallOrder.map((order) => ({ name, order })),
      )
      .sort((a, b) => a.order - b.order)
      .at(-1)?.name;
  const load = () => act(() => h.props.onLoad({ target: h.map }));
  const fingerDown = () =>
    act(() =>
      h.props.onTouchStart({
        point: { x: 100, y: 100 },
        points: [{ x: 100, y: 100 }],
        lngLat: START,
        originalEvent: {},
      }),
    );
  const lift = (type = "touchend") =>
    act(() => {
      window.dispatchEvent(new Event(type));
    });
  const settle = () => act(() => vi.advanceTimersByTime(300));
  const reducedMotion = (on: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: on,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  };

  beforeEach(() => {
    reducedMotion(false);
    h.map.fitBounds.mockClear();
    h.map.easeTo.mockClear();
    h.map.flyTo.mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    h.canvas = { clientHeight: 800, clientWidth: 400 };
    h.projected = { x: 200, y: 400 };
  });

  it("fits the routes and both end markers once, clear of the panels, when the map loads", () => {
    const { rerender } = render(view(null, () => {}, {}, trip));
    expect(fits()).toHaveLength(0);
    load();
    expect(fits()).toEqual([
      [
        box([...walkLine, [START.lng, START.lat], [END.lng, END.lat]]),
        {
          padding: mapPadding({ width: 400, height: 800 }),
          absolutePadding: true,
          maxZoom: 16,
          pitch: 0,
          bearing: 0,
          duration: 700,
        },
      ],
    ]);
    // a parent re-render hands over new arrays of the same routes: the user keeps the map
    rerender(view(null, () => {}, {}, { ...trip, routes: [{ ...walk }] }));
    expect(fits()).toHaveLength(1);
    // another option picked: fitted again
    rerender(view(null, () => {}, {}, { ...trip, activeRoute: 1 }));
    expect(fits()).toHaveLength(2);
  });

  it("does not animate the route fit under reduced motion", () => {
    reducedMotion(true);
    render(view(null, () => {}, {}, trip));
    load();
    expect(fits()[0][1]).toMatchObject({ duration: 0 });
  });

  it("navigating: no route fit; leaving navigation fits the route again", () => {
    const { rerender } = render(view(null, () => {}, {}, trip));
    load();
    expect(fits()).toHaveLength(1);
    rerender(view(cam(137.85), () => {}, {}, trip));
    rerender(view(cam(137.86), () => {}, {}, trip));
    expect(fits()).toHaveLength(1);
    rerender(view(null, () => {}, {}, trip));
    expect(fits()).toHaveLength(2);
  });

  it("the route refits when the finger lifts after the map was resized under it", () => {
    render(view(null, () => {}, {}, trip));
    load();
    expect(fits()).toHaveLength(1);
    fingerDown();
    h.canvas = { clientHeight: 400, clientWidth: 800 }; // the phone turned
    act(() => h.props.onResize({ target: h.map }));
    expect(fits()).toHaveLength(1);
    lift();
    expect(fits()).toHaveLength(2);
    expect(fits()[1][1]).toMatchObject({
      padding: mapPadding({ width: 800, height: 400 }),
    });
  });

  it("a tall phone: the slim bar moves no fit", () => {
    const { rerender } = render(view(null, () => {}, {}, trip));
    load();
    rerender(view(null, () => {}, {}, { ...trip, slimSheet: true }));
    expect(fits()).toHaveLength(1);
  });

  it("a short phone: the slim bar refits, leaving room for the bar only", () => {
    h.canvas = { clientHeight: 375, clientWidth: 667 };
    const { rerender } = render(view(null, () => {}, {}, trip));
    load();
    rerender(view(null, () => {}, {}, { ...trip, slimSheet: true }));
    expect(fits()).toHaveLength(2);
    expect(fits()[1][1]).toMatchObject({
      padding: mapPadding({ width: 667, height: 375, slimSheet: true }),
    });
  });

  it("one end and no route: eased into the clear part once, after the finger lifts", () => {
    h.projected = { x: 200, y: 700 }; // under the sheet
    const { rerender } = render(view(null));
    load();
    act(() => h.props.onMouseDown());
    rerender(view(null, () => {}, {}, { origin: START }));
    expect(eases()).toHaveLength(0);
    lift("mouseup");
    expect(eases()).toEqual([
      [
        {
          center: [START.lng, START.lat],
          padding: mapPadding({ width: 400, height: 800 }),
          duration: 600,
        },
      ],
    ]);
    rerender(view(null, () => {}, {}, { origin: { ...START } }));
    expect(eases()).toHaveLength(1);
  });

  it("one end already in the clear part: the camera stays", () => {
    render(view(null, () => {}, {}, { destination: END }));
    load();
    expect(eases()).toHaveLength(0);
  });

  it("navigating: a lone end is not eased to", () => {
    h.projected = { x: 200, y: 700 };
    render(view(cam(137.85), () => {}, {}, { origin: START }));
    load();
    for (const [opts] of eases())
      expect(opts.center).not.toEqual([START.lng, START.lat]);
  });

  it("a search result flies there at zoom 14, and the flight replaces the lone end's ease", () => {
    h.projected = { x: 200, y: 700 };
    const { rerender } = render(view(null, () => {}, {}, { origin: START }));
    load();
    expect(eases()).toHaveLength(1);
    const found = { lat: 36.71, lng: 137.86 };
    rerender(view(null, () => {}, {}, { origin: found, flyTo: found }));
    expect(h.map.flyTo.mock.calls).toEqual([
      [
        {
          center: [found.lng, found.lat],
          zoom: 14,
          padding: mapPadding({ width: 400, height: 800 }),
        },
      ],
    ]);
    expect(lastMove()).toBe("flyTo");
    rerender(view(null, () => {}, {}, { origin: found, flyTo: found }));
    expect(h.map.flyTo).toHaveBeenCalledTimes(1);
    // each new result flies, even to the same spot
    rerender(view(null, () => {}, {}, { origin: found, flyTo: { ...found } }));
    expect(h.map.flyTo).toHaveBeenCalledTimes(2);
  });

  it("a closed pin card, then the same spot pinned again: eased to again", () => {
    const pin = { card: pinCard(START) };
    const { rerender } = render(view(null));
    load();
    rerender(view(null, () => {}, {}, pin));
    expect(eases()).toHaveLength(1);
    rerender(view(null));
    rerender(view(null, () => {}, {}, pin));
    expect(eases()).toHaveLength(2);
  });

  it("navigating: a ski card frames nothing, and leaving navigation frames it", () => {
    const { rerender } = render(
      view(cam(137.85), () => {}, {}, { card: runCard(RUN) }),
    );
    load();
    settle();
    expect(fits()).toHaveLength(0);
    rerender(view(null, () => {}, {}, { card: runCard(RUN) }));
    settle();
    expect(fits()).toHaveLength(1);
    expect(fits()[0][0]).toEqual(RUN.bounds);
  });

  it("the follow camera eases with the puck low on the screen, once the map is ready", () => {
    render(view(cam(137.85)));
    expect(eases()).toHaveLength(0);
    load();
    expect(eases()).toEqual([
      [
        {
          center: [137.85, 36.7],
          bearing: 0,
          pitch: 45,
          zoom: 16,
          padding: { top: 320, bottom: 0, left: 0, right: 0 },
          duration: 900,
        },
      ],
    ]);
  });

  it("the relief is strong at rest, follows the look, and steps back under bus lines", () => {
    const relief = () => h.raw.setPaintProperty.mock.lastCall;
    const { rerender } = render(view(null));
    load();
    expect(relief()).toEqual(["shade", "raster-opacity", 0.8]);
    rerender(view(null, () => {}, {}, { terrainStyle: "Relief" }));
    expect(relief()?.[2]).toBe(1);
    rerender(
      view(null, () => {}, {}, { terrainStyle: "Relief", showBusLines: true }),
    );
    expect(relief()?.[2]).toBe(0.45);
  });

  it("the table stands the map up and has terrain; the field map lies flat", () => {
    const { rerender } = render(view(null, () => {}, {}, { table: false }));
    load();
    expect(h.props.terrain).toBeNull();
    expect(eases()).toHaveLength(0);

    rerender(view(null, () => {}, {}, { table: true }));
    expect(h.props.terrain).toEqual({ source: "terrain", exaggeration: 1.5 });
    expect(eases().at(-1)?.[0]).toMatchObject({ pitch: 60, bearing: -74 });

    rerender(view(null, () => {}, {}, { table: false }));
    expect(h.props.terrain).toBeNull();
    expect(eases().at(-1)?.[0]).toMatchObject({ pitch: 0, bearing: 0 });
  });
});

// the placeholder under the map goes when the base map's own tiles are in, no earlier
it("reports the base tiles once a tile of the base source completes it", () => {
  const onTiles = vi.fn();
  render(view(null, undefined, {}, { onTiles }));
  const data = (e: object) => act(() => h.props.onSourceData(e));
  data({ sourceId: "openmaptiles", isSourceLoaded: true }); // its index, no tile yet
  data({ sourceId: "terrain", isSourceLoaded: true, tile: {} });
  data({ sourceId: "openmaptiles", isSourceLoaded: false, tile: {} });
  expect(onTiles).not.toHaveBeenCalled();
  data({ sourceId: "openmaptiles", isSourceLoaded: true, tile: {} });
  expect(onTiles).toHaveBeenCalledTimes(1);
});

it("says when the browser gives it nothing to draw on, and not for a tile's error", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const onNoGraphics = vi.fn();
  render(view(null, undefined, {}, { onNoGraphics }));
  act(() => h.props.onError({ target: {}, error: new Error("a tile") }));
  expect(onNoGraphics).not.toHaveBeenCalled();
  // react-map-gl's report of a map it couldn't make
  act(() => h.props.onError({ target: null, error: new Error("no WebGL") }));
  expect(onNoGraphics).toHaveBeenCalledOnce();
  logged.mockRestore();
});

// physical test, 2026-12-26: names floated over the dark room for seconds before the model came
it("on the table waits for the terrain, not for the street map it hides", () => {
  vi.useFakeTimers();
  try {
    const onTiles = vi.fn();
    render(view(null, undefined, {}, { onTiles, table: true }));
    const data = (e: object) => act(() => h.props.onSourceData(e));
    data({ sourceId: "openmaptiles", isSourceLoaded: true, tile: {} });
    act(() => vi.advanceTimersByTime(3000));
    expect(onTiles).not.toHaveBeenCalled();
    const fire = vi.fn();
    const terrain = { sourceId: "terrain", isSourceLoaded: true, tile: {} };
    data({ ...terrain, target: { fire } });
    expect(onTiles).toHaveBeenCalledTimes(1);
    // the markers, put down before it came, are set on it: once, not for each tile after
    expect(fire).toHaveBeenCalledWith("terrain");
    data({ ...terrain, target: { fire } });
    expect(fire).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("doesn't wait for a base tile that never comes once others are in", () => {
  vi.useFakeTimers();
  try {
    const onTiles = vi.fn();
    render(view(null, undefined, {}, { onTiles }));
    act(() =>
      h.props.onSourceData({
        sourceId: "openmaptiles",
        isSourceLoaded: false,
        tile: {},
      }),
    );
    expect(onTiles).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1500));
    expect(onTiles).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
