import { type RefObject, useEffect, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { Messages } from "@/lib/i18n";
import { mapAttribution } from "@/lib/map-config";
import { MD_BREAKPOINT_PX, SHORT_SCREEN_PX } from "@/lib/route-geo";

/** MapLibre's controls that say something, by the class it gives them. */
const NAMED = {
  ".maplibregl-ctrl-zoom-in": "NavigationControl.ZoomIn",
  ".maplibregl-ctrl-zoom-out": "NavigationControl.ZoomOut",
  ".maplibregl-ctrl-compass": "NavigationControl.ResetBearing",
  ".maplibregl-ctrl-attrib-button": "AttributionControl.ToggleAttribution",
} as const;

/**
 * The map's own words and credits in the page's language. MapLibre reads both once, when the
 * map is made; a new map for the other language would lose the view and the trip on it, so the
 * words are changed in place. Returns the credits' options, for the map to be made with.
 */
export function useMapLanguage(
  mapRef: RefObject<MapRef | null>,
  mapReady: boolean,
  t: Messages,
) {
  // one object for the map's life: the credits control reads it again on every update
  const [credits] = useState(() => ({
    customAttribution: mapAttribution(t.mapCredits),
    // MapLibre's own cut-off is 640 px, but the sheet covers the corner up to `md`
    // and on its side a phone has no line to spare for them
    compact:
      window.innerWidth < MD_BREAKPOINT_PX ||
      window.innerHeight < SHORT_SCREEN_PX ||
      undefined,
  }));
  useEffect(() => {
    credits.customAttribution = mapAttribution(t.mapCredits);
    const map = mapReady ? mapRef.current?.getMap() : null;
    // the same words as last time: the map was made with them
    if (!map?._locale || map._locale["Map.Title"] === t.mapLibre["Map.Title"])
      return;
    const before = map._locale["Marker.Title"];
    Object.assign(map._locale, t.mapLibre); // for the markers still to come
    const box = map.getContainer();
    map.getCanvas().setAttribute("aria-label", t.mapLibre["Map.Title"]);
    for (const [selector, id] of Object.entries(NAMED)) {
      const el = box.querySelector<HTMLElement>(selector);
      if (!el) continue;
      el.title = t.mapLibre[id];
      el.setAttribute("aria-label", t.mapLibre[id]);
    }
    for (const el of box.querySelectorAll(".maplibregl-marker"))
      if (el.getAttribute("aria-label") === before)
        el.setAttribute("aria-label", t.mapLibre["Marker.Title"]);
    map.fire("terrain"); // the credits control writes itself anew on this event
  }, [mapRef, mapReady, t, credits]);
  return credits;
}
