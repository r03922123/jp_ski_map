import type { Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { Block } from "@/lib/block";
import { layBlock } from "@/lib/block-stage";
import { BASE_SOURCE } from "@/lib/map-config";
import { safeInsets } from "@/lib/safe-insets";
import {
  type Box,
  hopelessMove,
  LIGHT_CHANGED,
  placeFieldLabels,
  placeLabels,
  STRIKES_OUT,
  setTableLook,
  strikes,
  type TableLook,
} from "@/lib/table";

/** The table's own layers in style.json; `table-redraw` is ProjectionLayers' to flip. */
const isTable = (id: string) => /^table-(?!redraw)/.test(id);
/** What makes it a street map: on the table there are only terrain, water, runs and lifts. */
const STREET_MAP =
  /^(tunnel|road|bridge|building|aeroway|boundary|landuse|landcover|park|natural_earth)/;
/** On a dark model the flat map's pale blue would shine. */
const WATER = "#35506b";
/** A dark room, so the block is the brightest thing in it. */
const ROOM = {
  "sky-color": "#05070a",
  "horizon-color": "#10141b",
  "fog-color": "#0a0d12",
  "sky-horizon-blend": 0.7,
  "horizon-fog-blend": 0.6,
  "fog-ground-blend": 0.8,
};
const DAY = {
  "sky-color": "#a9c9e8",
  "horizon-color": "#f3f7fb",
  "fog-color": "#f3f7fb",
};

/** Clears the street map off the table and shows the table. Returns the way back. */
function clearTable(map: MapLibreMap): () => void {
  const undo: (() => void)[] = [];
  const show = (id: string, visibility: "visible" | "none") => {
    const was = map.getLayoutProperty(id, "visibility") ?? "visible";
    map.setLayoutProperty(id, "visibility", visibility);
    undo.push(() => map.setLayoutProperty(id, "visibility", was));
  };
  for (const { id, type, ...layer } of map.getStyle().layers) {
    if (isTable(id)) show(id, "visible");
    else if (STREET_MAP.test(id)) show(id, "none");
    else if (
      type === "symbol" &&
      "source" in layer &&
      layer.source === BASE_SOURCE
    )
      show(id, "none");
    else if (id === "water" || /^waterway_/.test(id)) {
      const name = type === "fill" ? "fill-color" : "line-color";
      const was = map.getPaintProperty(id, name);
      map.setPaintProperty(id, name, WATER);
      undo.push(() => map.setPaintProperty(id, name, was));
    }
  }
  map.setSky(ROOM);
  undo.push(() => map.setSky(DAY));
  return () => {
    // the map may be gone already (the page closed), or its style be on its way back after the
    // graphics were lost, when MapLibre throws at any change (MapView makes a new map then)
    if (map.style?._loaded) for (const f of undo) f();
  };
}

/** How high every label stands on its beam of light, however much room there is. */
const BEAM_PX = 22;

/** Moves the resort labels off each other, a thin line down to each one's place. */
function raiseLabels(map: MapLibreMap, table: boolean): () => void {
  const box = map.getContainer();
  const lay = () => {
    const labels = Array.from(
      box.querySelectorAll<HTMLElement>("[data-resort-marker]"),
    );
    const at = labels.map((el) => {
      // its marker, not itself: the label may still be on its way to its last place
      const r = (el.parentElement ?? el).getBoundingClientRect();
      return {
        id: el.dataset.resortMarker as string,
        x: (r.left + r.right) / 2,
        y: r.bottom - (table ? BEAM_PX : 0),
        picked: el.getAttribute("aria-pressed") === "true",
        w: el.offsetWidth,
        h: el.offsetHeight,
      };
    });
    if (!table) {
      const places = placeFieldLabels(at, box.getBoundingClientRect());
      for (const el of labels) {
        const place = places.get(el.dataset.resortMarker as string);
        el.toggleAttribute("data-covered", !!place?.covered);
        const lift = `${place?.lift ?? 0}px`;
        if (el.style.getPropertyValue("--lift") !== lift)
          el.style.setProperty("--lift", lift);
      }
      return;
    }
    // not the folding attribution, which lies over the labels only at first; the one that stays,
    // on a wide screen, ends the room below
    const credits =
      box.querySelector<HTMLElement>(
        ".maplibregl-ctrl-attrib:not(.maplibregl-compact)",
      )?.offsetHeight ?? 0;
    const buttons: Box[] = Array.from(
      document.querySelectorAll(
        "[data-map-controls] > *, .maplibregl-ctrl-group, [data-trip-header], [data-guide-button], [data-projection-legend], [data-region-back], [data-table-now], [data-panels-back]",
      ),
      (el) => el.getBoundingClientRect(),
    ).filter((r) => r.width > 0 && r.height > 0);
    const { clientWidth, clientHeight } = map.getCanvas();
    // what the last camera move left clear of the panels
    const pad = map.getPadding();
    // with the panels folded away the names may stand in the sky, between the buttons
    const insets = safeInsets();
    // and beside them, down from the trip's bar, where the camera left more room than that
    const bar = document
      .querySelector("[data-trip-header]")
      ?.getBoundingClientRect().bottom;
    const top = document.querySelector("[data-immersed]")
      ? insets.top + 4
      : Math.min((pad.top ?? 0) - 20, (bar ?? Infinity) + 4);
    // the camera island ends 11 px before the inset it asks for
    const [left, right] = [(insets.left ?? 0) - 8, (insets.right ?? 0) - 8];
    const places = placeLabels(at, buttons, {
      left: Math.max(4, left, (pad.left ?? 0) - 12),
      right: clientWidth - Math.max(4, right),
      top: Math.max(4, top),
      bottom: clientHeight - Math.max(pad.bottom ?? 0, credits),
    });
    for (const el of labels) {
      const place = places.get(el.dataset.resortMarker as string);
      const { lift, slide } = place ?? { lift: 0, slide: 0 };
      // two names over one another are none: the list has them all. Never the picked one
      const picked = el.getAttribute("aria-pressed") === "true";
      el.toggleAttribute("data-covered", !picked && place?.covered === true);
      // only a real change: the observer below hears every write
      for (const [name, px] of [
        ["--lift", `${Math.round(lift + BEAM_PX)}px`],
        ["--slide", `${Math.round(slide)}px`],
      ])
        if (el.style.getPropertyValue(name) !== px)
          el.style.setProperty(name, px);
      // a beam passes behind the plates that stand lower than its own
      const marker = el.parentElement;
      const point = at.find((l) => l.id === el.dataset.resortMarker);
      const z = picked
        ? "10000"
        : `${Math.max(1, Math.round((point?.y ?? 0) - lift))}`;
      if (marker && marker.style.zIndex !== z) marker.style.zIndex = z;
    }
  };
  let due = 0;
  // after MapLibre has moved the markers, once a frame at most
  const later = () => {
    due ||= requestAnimationFrame(() => {
      due = 0;
      lay();
    });
  };
  later();
  // the numbers arrive after the names and make the labels wider, and MapLibre moves a
  // marker (its style) once more when the terrain under it has loaded
  const watch = new MutationObserver(later);
  watch.observe(box, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["style", "aria-pressed"],
  });
  // the legend card comes and goes beside the map
  const shell = box.closest("main");
  if (shell) watch.observe(shell, { childList: true });
  return () => {
    cancelAnimationFrame(due);
    watch.disconnect();
    for (const el of box.querySelectorAll<HTMLElement>(
      "[data-resort-marker]",
    )) {
      el.removeAttribute("data-covered");
      el.style.removeProperty("--lift");
      el.style.removeProperty("--slide");
      if (table && el.parentElement) el.parentElement.style.zIndex = "1";
    }
  };
}

/** Times the frames of every move, and flattens the table if the device can't keep up. */
export function guardFrames(map: MapLibreMap): () => void {
  let frames: number[] = [];
  let last = 0;
  let began = performance.now();
  let drawn = 0;
  // the entry may be on its way already
  let judging = map.isMoving();
  // a lighting change or one slow sample needs a verdict even after the camera stops
  let owed = false;
  let inARow = 0;
  const judge = (found: number) => {
    inARow = found && inARow + found;
    frames = []; // the next verdict needs its own
    if (inARow >= STRIKES_OUT) setTableLook("slow");
  };
  // A drag or time away from the page interrupts the consecutive samples.
  const left = () => {
    judging = false;
    owed = false;
    frames = [];
    inARow = 0;
    last = 0;
  };
  // a hand on the map draws only when it moves, so only the map's own moves are timed
  const start = (e: { originalEvent?: unknown }) => {
    if (e.originalEvent) return left();
    judging = true;
    last = 0; // the pause since the last move was no frame
    began = performance.now();
    drawn = 0;
  };
  const frame = () => {
    if (!owed && !(judging && map.isMoving())) return;
    const now = performance.now();
    if (last) frames.push(now - last);
    last = now;
    drawn++;
    const found = strikes(frames);
    if (found !== null) {
      judge(found);
      // one slow second is no answer yet: the map draws on for the next
      owed = found > 0 && inARow < STRIKES_OUT;
    }
    if (owed) map.triggerRepaint();
  };
  const end = () => {
    if (judging && hopelessMove(performance.now() - began, drawn))
      judge(STRIKES_OUT);
    judging = false;
  };
  // the light over the table gave way first: the frames so far say nothing of the table now.
  // The flight may be too short to tell again, so the map draws on until there is an answer.
  const lighter = () => {
    owed = true;
    map.triggerRepaint();
    frames = [];
    last = 0;
    began = performance.now();
    drawn = 0;
  };
  // a phone that is turned lays the whole page out anew: those frames say nothing of the device
  const reshaped = () => {
    frames = [];
    last = 0;
    began = performance.now();
    drawn = 0;
  };
  map.on("resize", reshaped);
  map.on(LIGHT_CHANGED as "movestart", lighter);
  map.on("movestart", start);
  map.on("render", frame);
  map.on("moveend", end);
  document.addEventListener("visibilitychange", left);
  return () => {
    map.off("resize", reshaped);
    map.off(LIGHT_CHANGED as "movestart", lighter);
    map.off("movestart", start);
    map.off("render", frame);
    map.off("moveend", end);
    document.removeEventListener("visibilitychange", left);
  };
}

/**
 * The map as a model on a table (SPEC-hakuba-table T2): the block with its cut edges on a
 * dark top. The 3D itself is MapView's `terrain`; this is the setting around it.
 */
export function useTableStage(
  mapRef: RefObject<MapRef | null>,
  {
    styleReady,
    on,
    look,
    block = null,
  }: {
    styleReady: boolean;
    on: boolean;
    look: TableLook;
    /** another resort's block on it, instead of the valley's */
    block?: Block | null;
  },
) {
  useEffect(() => {
    const map = styleReady ? mapRef.current?.getMap() : null;
    if (!map) return;
    if (!on) return raiseLabels(map, false);
    const undo = [clearTable(map), raiseLabels(map, true)];
    return () => {
      for (const f of undo) f();
    };
  }, [mapRef, styleReady, on]);

  useEffect(() => {
    const map = styleReady && on && block ? mapRef.current?.getMap() : null;
    return map ? layBlock(map, block as Block) : undefined;
  }, [mapRef, styleReady, on, block]);

  // the user's own choice of 3D stands, however slow
  const guarded = on && look === "auto";
  useEffect(() => {
    const map = styleReady && guarded ? mapRef.current?.getMap() : null;
    return map ? guardFrames(map) : undefined;
  }, [mapRef, styleReady, guarded]);
}
