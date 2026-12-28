import type { Map as MapLibreMap } from "maplibre-gl";

/**
 * How often this browser took the map's graphics away, kept on the device: nothing is sent.
 * More lost than restored means a map that stayed black.
 */
export const CONTEXT_LOSS_KEY = "hakuba:context-losses";

type ContextLosses = {
  lost: number;
  restored: number;
  /** when it last happened, and whether the 3D table was up */
  lastAt: string | null;
  lastOnTable: boolean;
};
const NONE: ContextLosses = {
  lost: 0,
  restored: 0,
  lastAt: null,
  lastOnTable: false,
};
/** This visit's, where storage is blocked. */
let kept = NONE;

function read(): ContextLosses {
  try {
    const saved = JSON.parse(localStorage.getItem(CONTEXT_LOSS_KEY) ?? "null");
    if (Number.isInteger(saved?.lost) && Number.isInteger(saved?.restored))
      return { ...NONE, ...saved };
  } catch {
    // storage blocked, or not ours
  }
  return kept;
}

function count(what: "lost" | "restored", table: boolean) {
  const was = read();
  kept = { ...was, [what]: was[what] + 1 };
  if (what === "lost")
    kept = { ...kept, lastAt: new Date().toISOString(), lastOnTable: table };
  try {
    localStorage.setItem(CONTEXT_LOSS_KEY, JSON.stringify(kept));
  } catch {
    // kept for this visit only
  }
  console.warn(`[map] graphics ${what}`, kept);
}

/**
 * Counts the map's lost graphics and says when they are back. MapLibre fires the same two
 * events after replacing its workers: the map needs the same care then, but nothing was lost.
 */
export function watchContext(
  map: MapLibreMap,
  onTable: () => boolean,
  onRestored: () => void,
): () => void {
  let real = false;
  const lost = () => {
    real =
      map.getCanvas().getContext("webgl2")?.isContextLost() === true || real;
    if (real) count("lost", onTable());
  };
  const restored = () => {
    if (real) count("restored", onTable());
    real = false;
    onRestored();
  };
  map.on("webglcontextlost", lost);
  map.on("webglcontextrestored", restored);
  return () => {
    map.off("webglcontextlost", lost);
    map.off("webglcontextrestored", restored);
  };
}
