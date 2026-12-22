import type { FilterSpecification, Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { BASE_SOURCE } from "@/lib/map-config";
import {
  type Box,
  moveTooSlow,
  placeLabels,
  setTableLook,
  type TableLook,
  tooSlow,
} from "@/lib/table";

const TABLE_LAYERS = ["table-top", "table-shadow", "table-cut"];
/** Street-level detail that only clutters a model of the valley. */
const TOO_FINE = /^(poi_|highway|road_shield|road_one_way|airport)/;
/** A dark room, so the block is the brightest thing in it. */
const ROOM = {
  "sky-color": "#0c1016",
  "horizon-color": "#1d232c",
  "fog-color": "#1d232c",
  "sky-horizon-blend": 0.7,
  "horizon-fog-blend": 0.6,
  "fog-ground-blend": 0.7,
};
const DAY = {
  "sky-color": "#a9c9e8",
  "horizon-color": "#f3f7fb",
  "fog-color": "#f3f7fb",
};

/** The base map's label layers on the block only, and back. Returns the way back. */
function clearTable(map: MapLibreMap): () => void {
  const { layers, sources } = map.getStyle();
  const table = sources.table as unknown as {
    data: { features: { geometry: { coordinates: [number, number][] } }[] };
  };
  const block = {
    type: "Polygon" as const,
    coordinates: [table.data.features[1].geometry.coordinates],
  };
  const undo: (() => void)[] = [];
  for (const layer of layers) {
    if (layer.type !== "symbol" || layer.source !== BASE_SOURCE) continue;
    const { id, filter } = layer;
    if (TOO_FINE.test(id)) {
      map.setLayoutProperty(id, "visibility", "none");
      const was = layer.layout?.visibility ?? "visible";
      undo.push(() => map.setLayoutProperty(id, "visibility", was));
    } else {
      map.setFilter(id, [
        "all",
        filter ?? true,
        ["within", block],
      ] as FilterSpecification);
      undo.push(() => map.setFilter(id, filter ?? null));
    }
  }
  for (const id of TABLE_LAYERS)
    map.setLayoutProperty(id, "visibility", "visible");
  undo.push(() => {
    for (const id of TABLE_LAYERS)
      map.setLayoutProperty(id, "visibility", "none");
  });
  map.setSky(ROOM);
  undo.push(() => map.setSky(DAY));
  return () => {
    // the map may be gone already (the page closed)
    if (map.style) for (const f of undo) f();
  };
}

/** Moves the resort labels off each other, a thin line down to each one's place. */
function raiseLabels(map: MapLibreMap): () => void {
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
        y: r.bottom,
        w: el.offsetWidth,
        h: el.offsetHeight,
      };
    });
    // not the attribution: it folds away on its own, and lies over the labels until then
    const buttons: Box[] = Array.from(
      document.querySelectorAll(
        "[data-map-controls] > *, .maplibregl-ctrl-group, [data-trip-header], [data-projection-legend]",
      ),
      (el) => el.getBoundingClientRect(),
    ).filter((r) => r.width > 0 && r.height > 0);
    const { clientWidth, clientHeight } = map.getCanvas();
    // what the last camera move left clear of the panels
    const pad = map.getPadding();
    const places = placeLabels(at, buttons, {
      left: Math.max(4, (pad.left ?? 0) - 12),
      right: clientWidth - 4,
      top: Math.max(4, (pad.top ?? 0) - 20),
      bottom: clientHeight - (pad.bottom ?? 0),
    });
    for (const el of labels) {
      const { lift, slide } = places.get(el.dataset.resortMarker as string) ?? {
        lift: 0,
        slide: 0,
      };
      // only a real change: the observer below hears every write
      for (const [name, px] of [
        ["--lift", `${Math.round(lift)}px`],
        ["--slide", `${Math.round(slide)}px`],
      ])
        if (el.style.getPropertyValue(name) !== px)
          el.style.setProperty(name, px);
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
    attributeFilter: ["style"],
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
      el.style.removeProperty("--lift");
      el.style.removeProperty("--slide");
    }
  };
}

/** Times the frames of every move, and flattens the table if the device can't keep up. */
function guardFrames(map: MapLibreMap): () => void {
  let frames: number[] = [];
  let last = 0;
  let began = 0;
  let drawn = 0;
  const start = () => {
    last = 0; // the pause since the last move was no frame
    began = performance.now();
    drawn = 0;
  };
  const frame = () => {
    if (!map.isMoving()) return;
    const now = performance.now();
    if (last) frames.push(now - last);
    last = now;
    drawn++;
    const slow = tooSlow(frames);
    if (slow) setTableLook("slow");
    if (slow !== null) frames = [];
  };
  // a finger resting on the map draws nothing, so only the map's own moves are timed whole
  const end = (e: { originalEvent?: unknown }) => {
    if (!e.originalEvent && moveTooSlow(performance.now() - began, drawn))
      setTableLook("slow");
  };
  map.on("movestart", start);
  map.on("render", frame);
  map.on("moveend", end);
  return () => {
    map.off("movestart", start);
    map.off("render", frame);
    map.off("moveend", end);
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
  }: { styleReady: boolean; on: boolean; look: TableLook },
) {
  useEffect(() => {
    const map = styleReady && on ? mapRef.current?.getMap() : null;
    if (!map) return;
    const undo = [clearTable(map), raiseLabels(map)];
    return () => {
      for (const f of undo) f();
    };
  }, [mapRef, styleReady, on]);

  // the user's own choice of 3D stands, however slow
  const guarded = on && look === "auto";
  useEffect(() => {
    const map = styleReady && guarded ? mapRef.current?.getMap() : null;
    return map ? guardFrames(map) : undefined;
  }, [mapRef, styleReady, guarded]);
}
