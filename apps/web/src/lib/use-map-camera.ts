import { type RefObject, useEffect, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { JAPAN_BOUNDS } from "@/lib/japan";
import {
  type CameraCommand,
  type CameraMemory,
  type CameraWishes,
  decideCamera,
} from "@/lib/map-camera";
import { flatValley } from "@/lib/map-config";
import {
  cardPadding,
  type LngLat,
  MARKER_PX,
  MD_BREAKPOINT_PX,
  mapPadding,
  SHORT_SCREEN_PX,
} from "@/lib/route-geo";
import { safeInsets } from "@/lib/safe-insets";
import {
  ENTRY_MS,
  entryStart,
  firstVisit,
  panorama,
  regionView,
  TABLE_BEARING,
  TABLE_EXAGGERATION,
  TABLE_PITCH,
} from "@/lib/table";

const PANORAMA_EDGE_PX = 24;
/** As close as a fit goes, on the table and off it. */
const LINE_MAX_ZOOM = 16;
/** Room for a picked line's outline, which is wider than the line. */
const OUTLINE_PX = 12;
/** How much taller than the window is wide the row of resorts stands up the valley. */
const UPRIGHT_SHAPE = 1.35;
const SMALL_PHONE_PX = 640; // where the map's buttons lie in a row (globals.css)
// BottomSheet's `duration-200` height transition, and a frame to spare
const SHEET_SETTLE_MS = 250;

/**
 * MapView's camera: after each commit, decideCamera picks the one move that is due, and
 * this runs it on MapLibre.
 */
export function useMapCamera(
  mapRef: RefObject<MapRef | null>,
  {
    served,
    unserved,
    pressed,
    pressing,
    ...wishes
  }: Omit<CameraWishes, "fingerDown" | "inView" | "skiSettled"> & {
    /** what the camera was last moved for, and the same as it was before that move */
    served: RefObject<CameraMemory>;
    unserved: RefObject<CameraMemory>;
    /** a finger on the map now: set before React sees the press (see MapView) */
    pressed: RefObject<boolean>;
    /** the same as rendered, so that a release decides again */
    pressing: boolean;
  },
) {
  // shortcut: waits out BottomSheet's 200 ms height transition (a new destination collapses
  // it) before measuring the card; watch the covers instead if the sheet's timing changes
  const skiKey = wishes.ski?.key ?? "";
  const skiWait = `${skiKey}/${pressing}/${wishes.mapReady}/${wishes.piloting}`;
  const [settled, setSettled] = useState("");
  useEffect(() => {
    if (!skiKey) {
      setSettled(""); // a re-pick of the same run waits for its sheet again
      return;
    }
    const t = setTimeout(() => setSettled(skiWait), SHEET_SETTLE_MS);
    return () => clearTimeout(t);
  }, [skiKey, skiWait]);

  // the entry waits for the map to load, unless something else moved it first
  const entry = useRef<(() => void) | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    const next = decideCamera(served.current, {
      ...wishes,
      fingerDown: pressed.current,
      inView: (at) => map !== null && inClear(map, at),
      skiSettled: settled === skiWait,
    });
    // due again once there is a map to move
    if (next.command && !map) return;
    if (next.command) unserved.current = served.current;
    served.current = next.served;
    if (!map || !next.command) return;
    if (next.command.kind === "panorama") {
      showValley(
        map,
        wishes.mapReady ? "back" : "arriving",
        entry,
        (wishes.home ?? wishes.valley)?.across,
        wishes.table,
      );
      return;
    }
    entry.current = null; // whatever comes next replaces an entry still waiting
    run(map, next.command, wishes.table);
  });
  useEffect(() => {
    if (!wishes.mapReady) return;
    if (!pressed.current) entry.current?.();
    // under a finger it waits for the lift, as the way back to the valley
    else if (entry.current) served.current = { ...served.current, home: "" };
    entry.current = null;
  }, [wishes.mapReady, pressed, served]);
}

/**
 * The whole valley. Arriving, the map opens on it at once; on a browser's first visit it
 * opens high above and comes down once the map has loaded.
 */
function showValley(
  map: MapRef,
  visit: "arriving" | "back",
  entry: RefObject<(() => void) | null>,
  across?: boolean,
  table = true,
) {
  if (!table) {
    // back from a region on a device that has the flat map, or the table just gave way to it:
    // the room the table left for the panels goes too, or the valley stays beside the middle
    const { clientWidth, clientHeight } = map.getContainer();
    const { longitude, latitude, zoom } = flatValley(clientWidth, clientHeight);
    map.easeTo({
      center: [longitude, latitude],
      zoom,
      pitch: 0,
      bearing: 0,
      padding: { top: 0, bottom: 0, left: 0, right: 0 },
      duration: prefersReducedMotion() ? 0 : 900,
    });
    return;
  }
  const canvas = map.getCanvas();
  const alone = document.querySelector("[data-immersed]") !== null;
  const padding = alone ? wholeScreen(canvas, across) : cardPaddingOf(map);
  // from md the home panel is a small card in the corner, over the dark room, not the table
  if (
    !alone &&
    document.querySelector("[data-sheet][data-state=low], [data-panel=hidden]")
  )
    padding.left = Math.min(padding.left, PANORAMA_EDGE_PX);
  // an upright phone gives the table its whole width, beside and below the map's buttons
  if (
    canvas.clientWidth < MD_BREAKPOINT_PX &&
    canvas.clientHeight > canvas.clientWidth &&
    !alone
  ) {
    padding.left = padding.right = 0;
    const buttons = controlsBox()?.bottom ?? 0;
    padding.top = Math.max(
      padding.top,
      Math.min(buttons - 100, canvas.clientHeight - padding.bottom - 240),
    );
  }
  const to = panorama({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    padding,
    across,
    alone,
  });
  if (visit === "back") {
    map.easeTo({
      ...to,
      padding,
      duration: prefersReducedMotion() || isFar(map, to.center) ? 0 : 900,
    });
    return;
  }
  if (!firstVisit() || prefersReducedMotion()) {
    map.jumpTo({ ...to, padding });
    return;
  }
  map.jumpTo({ ...entryStart(to), padding });
  entry.current = () =>
    map.easeTo({ ...to, padding, duration: ENTRY_MS, easing: easeInOut });
}

const FAR_DEG = 0.5;
const isFar = (map: MapRef, [lng, lat]: LngLat) => {
  const at = map.getCenter();
  return Math.hypot(at.lng - lng, at.lat - lat) > FAR_DEG;
};

const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function run(
  map: MapRef,
  move: Exclude<CameraCommand, { kind: "panorama" }>,
  table: boolean,
) {
  const ms = (duration: number) => (prefersReducedMotion() ? 0 : duration);
  // on the table a fit keeps the way you were looking; the flat map has north up
  const stand = table
    ? { pitch: TABLE_PITCH, bearing: map.getBearing() }
    : { pitch: 0, bearing: 0 };
  // these keep the map's tilt, unless it is the other map's: a link to a place on the table
  // moves there before the table was ever stood up
  const level =
    map.getPitch() > 0 === table
      ? {}
      : table
        ? { pitch: TABLE_PITCH, bearing: TABLE_BEARING }
        : stand;
  switch (move.kind) {
    case "fitRoute":
      map.fitBounds(move.bounds, {
        padding: paddingOf(map, move.slimSheet),
        // replaces what navigation or a dropped pin left on the map: added to that, the
        // padding can exceed the map, and the fit silently does nothing
        absolutePadding: true,
        maxZoom: 16,
        ...stand,
        duration: ms(700),
      });
      return;
    case "centre":
      map.easeTo({
        center: move.at,
        // the pin card covers less than the sheet's share, so the clear map's middle is clear
        padding: paddingOf(map),
        ...level,
        duration: ms(600),
      });
      return;
    case "fly":
      map.flyTo({
        center: move.at,
        zoom: 14,
        padding: paddingOf(map),
        ...(table ? stand : level),
      });
      return;
    case "tilt":
      map.easeTo({
        ...stand,
        bearing: table ? TABLE_BEARING : 0,
        padding: paddingOf(map),
        duration: ms(700),
      });
      return;
    case "frameSki":
      // one line keeps the way you were looking; a flat fit would leave out its heights, and
      // the card then lies over its lower end
      if (table && (move.region || move.spots)) {
        const canvas = map.getCanvas();
        const padding = cardPaddingOf(map);
        // under the way back to the valley
        const back = document.querySelector("[data-region-back]");
        padding.top = Math.max(
          padding.top,
          (back?.getBoundingClientRect().bottom ?? 0) + 12,
        );
        // and over the credits
        padding.bottom = Math.max(padding.bottom, 56);
        if (!move.region) {
          padding.top += OUTLINE_PX;
          padding.bottom += OUTLINE_PX;
        }
        map.easeTo({
          ...regionView({
            width: canvas.clientWidth,
            height: canvas.clientHeight,
            padding,
            region: move.region ?? {
              spots: move.spots ?? [],
              bearing: map.getBearing(),
            },
            ...(move.region?.maxZoom && { maxZoom: move.region.maxZoom }),
            ...(!move.region && {
              maxZoom: LINE_MAX_ZOOM,
              ground: (at) => {
                // 0 where the tile is not there yet; no ground here is at the sea
                const drawn = map.queryTerrainElevation?.(at);
                return drawn ? drawn / TABLE_EXAGGERATION : null;
              },
            }),
          }),
          padding,
          // from one end of Japan to the other there is no ground to fly over
          duration: isFar(map, move.bounds[0]) ? 0 : ms(1400),
          easing: easeInOut,
        });
        return;
      }
      map.fitBounds(move.bounds, {
        padding: cardPaddingOf(map),
        // as the route fit: replaces what an ease left on the map instead of adding to it
        absolutePadding: true,
        maxZoom: LINE_MAX_ZOOM,
        // the view navigation leaves is tilted
        ...(table || move.north ? stand : { pitch: 0 }),
        duration: ms(table ? 1400 : 600),
      });
      return;
    case "japan":
      map.fitBounds(JAPAN_BOUNDS, {
        // measured: a phone's sheet of today's snow is higher than a route's
        padding: cardPaddingOf(map),
        absolutePadding: true,
        ...stand,
        duration: ms(1400),
      });
      return;
    case "follow": {
      const { center, bearing, pitch, zoom } = move.camera;
      map.easeTo({
        center,
        bearing,
        pitch,
        zoom,
        // the puck sits in the lower part of the screen, the road ahead above it
        padding: {
          top: map.getCanvas().clientHeight * 0.4,
          bottom: 0,
          left: 0,
          right: 0,
        },
        duration: ms(900),
      });
    }
  }
}

const paddingOf = (map: MapRef, slimSheet = false) => {
  const canvas = map.getCanvas();
  const width = canvas.clientWidth;
  const pad = mapPadding({
    width,
    height: canvas.clientHeight,
    slimSheet,
    safe: safeInsets(),
  });
  // v1.38: on an upright phone the strip of buttons has the right edge, and an end marker
  // under it could be neither seen nor tapped. A row is under the trip card: as before
  const strip = width < MD_BREAKPOINT_PX ? controlsBox() : null;
  if (strip && !strip.row && canvas.clientHeight > width)
    pad.right = Math.max(pad.right, width - strip.left + MARKER_PX / 2 + 4);
  return pad;
};
/** With the panels folded away (SPEC-hakuba-table T7): under their button, over the line. */
const wholeScreen = (
  { clientWidth: width, clientHeight: height }: HTMLCanvasElement,
  across = false,
) => {
  const { top, bottom, left = 0, right = 0 } = safeInsets();
  // on its side a phone has the buttons in its corners: the skyline stands between them, and
  // the mountains run on under the camera island, which the buttons and names have to clear
  if (height < SHORT_SCREEN_PX)
    return {
      top: top + 8,
      right: (right * 4) / 5,
      bottom: Math.max(8, bottom) + 46,
      left: (left * 4) / 5,
    };
  const under = bottom + 104;
  if (width >= height || across)
    return { top: top + 72, right, bottom: under, left };
  // upright, the names of the far resorts stand in the sky, and height to spare is sky too:
  // under the model there would be bare table
  const names = height < SMALL_PHONE_PX ? 140 : 100;
  return {
    top: Math.max(top + names, height - under - UPRIGHT_SHAPE * width),
    right,
    bottom: under,
    left,
  };
};
/** Padding for the map above the open card, and on a phone the sheet under it (v1.5). */
const cardPaddingOf = (map: MapRef) => {
  const canvas = map.getCanvas();
  const phone = canvas.clientWidth < MD_BREAKPOINT_PX;
  // from md the sheet is the side panel, which the padding's left already clears, and so
  // is a card over it, however high that card reaches
  // (where it is laid out: folded away (T7) it is drawn off the screen, the card is not)
  const sheet = document.querySelector<HTMLElement>("[data-sheet]");
  const panelRight = phone || !sheet ? 0 : sheet.offsetLeft + sheet.offsetWidth;
  const covers = Array.from(
    document.querySelectorAll(
      phone
        ? "[data-map-card], [data-projection-legend], [data-sheet]:not([data-phone-hidden])"
        : "[data-map-card]",
    ),
    (el) => el.getBoundingClientRect(),
  ).filter((r) => phone || r.right > panelRight + 1);
  return cardPadding({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    // the canvas fills the window, so page and map coordinates agree
    coverTop: Math.min(canvas.clientHeight, ...covers.map((r) => r.top)),
    controls: controlsBox(),
    safe: safeInsets(),
  });
};
/**
 * The map's right-hand buttons as one box: the column's own box also holds the gaps beside
 * them. A location error is no button: it is wider, and stays until the next try.
 */
function controlsBox() {
  const rects = Array.from(
    document.querySelectorAll(
      "[data-map-controls] > *:not([data-locate-error])",
    ),
    (el) => el.getBoundingClientRect(),
  ).filter((r) => r.width > 0 && r.height > 0);
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.left));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  return {
    left,
    bottom,
    row:
      Math.max(...rects.map((r) => r.right)) - left >
      bottom - Math.min(...rects.map((r) => r.top)),
  };
}
/** Whether a point already shows in the part of the map the panels leave clear. */
function inClear(map: MapRef, at: LngLat) {
  const pad = paddingOf(map);
  const canvas = map.getCanvas();
  const { x, y } = map.project(at);
  return (
    x >= pad.left &&
    x <= canvas.clientWidth - pad.right &&
    y >= pad.top &&
    y <= canvas.clientHeight - pad.bottom
  );
}
