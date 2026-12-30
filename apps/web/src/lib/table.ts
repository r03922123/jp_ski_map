import { useSyncExternalStore } from "react";
import { type LngLat, SHORT_SCREEN_PX } from "@/lib/route-geo";

/**
 * The Hakuba table (SPEC-hakuba-table): the valley as a block of terrain with cut edges.
 * This file is its arithmetic: where the camera stands, whether the device keeps up, how the
 * resort labels stack.
 */

/** How much taller than life the mountains stand. */
export const TABLE_EXAGGERATION = 1.5;
export const TABLE_PITCH = 60;
/** From the east: the row of resorts across the view, the Alps behind them. */
export const TABLE_BEARING = -74;
/** On an upright phone, up the valley from the south, so that the long side runs away. */
const UPRIGHT_BEARING = -16;
/** With the screen to itself, along the row of resorts, so that it stands as tall as the phone. */
const ROW_BEARING = 5;
/** And on its side, or on a desk, turned until the block's cut south edge is out of sight. */
const WIDE_BEARING = -72;
/**
 * Further on a phone, where the frame reaches past the model's corner sooner. Under Safari's
 * tabs the near resorts would then stand on the bottom line, so a little less.
 */
const shortBearing = (height: number) => (height < 320 ? -76 : -84);
/** There the frame may run out at the sides, for a bigger block. */
const UPRIGHT_FRAME = 0.4;
/** The block of terrain, degrees (pipeline terrain.py BLOCK). */
export const BLOCK = {
  west: 137.70263671875,
  south: 36.54494944,
  east: 137.98828125,
  north: 36.8444608,
};
/** From the high oblique view down to the valley, on the first visit. */
export const ENTRY_MS = 2500;

const TILE_PX = 512; // MapLibre's world is this wide at zoom 0
const EARTH_M = 40_075_016.686;
const TAN_HALF_FOV = Math.tan((36.869_897_645_844_02 / 2) * (Math.PI / 180)); // MapLibre's default

export type Padding = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};
type TableCamera = {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
};

/** A place on the model, with the height of its ground. */
export type Spot = [lng: number, lat: number, elevationM: number];

/** How far the table reaches beyond the block, degrees (build-map-style.mjs TABLE_MARGIN). */
const MARGIN = { lng: 0.045, lat: 0.036 }; // with the lit skirt around it
/** What the opening view must hold: the table's corners and the mountains standing on it. */
const valley = (frame: number): Spot[] => [
  [BLOCK.west - MARGIN.lng * frame, BLOCK.south - MARGIN.lat * frame, 0],
  [BLOCK.east + MARGIN.lng * frame, BLOCK.south - MARGIN.lat * frame, 0],
  [BLOCK.east + MARGIN.lng * frame, BLOCK.north + MARGIN.lat * frame, 0],
  [BLOCK.west - MARGIN.lng * frame, BLOCK.north + MARGIN.lat * frame, 0],
  [BLOCK.west, BLOCK.south, 2700],
  [BLOCK.west, BLOCK.north, 2900],
];
/** The resorts and the summits behind them: the rest may run out of the screen on every side (T10). */
const HEART: Record<"wide" | "upright" | "across", Spot[]> = {
  wide: [
    // the first and the last resort of the row, with room for half a label
    [137.803, 36.552, 800],
    [137.888, 36.785, 850],
    // the nearest to you: the lowest on the screen
    [137.846, 36.62, 750],
    // Kashimayari, Goryu and Shirouma, the skyline
    [137.747, 36.624, 2889],
    [137.7527, 36.6583, 2814],
    [137.7585, 36.7587, 2932],
  ],
  // up the row of resorts: the first at the foot, the last under the skyline
  upright: [
    [137.803, 36.556, 800],
    [137.785, 36.65, 1500],
    // with room beside it for the map's buttons and its own name
    [137.915, 36.777, 850],
    [137.7585, 36.7587, 2932],
  ],
  // a projection on an upright phone: the whole row across it, with room for the end labels
  across: [
    [BLOCK.west + 0.012, BLOCK.south + 0.012, 0],
    [BLOCK.west + 0.012, BLOCK.north - 0.012, 0],
    [137.915, BLOCK.south + 0.012, 500],
    [137.915, BLOCK.north - 0.012, 500],
    [BLOCK.west, BLOCK.south, 2700],
    [BLOCK.west, BLOCK.north, 2900],
  ],
};
const ORIGIN = { lng: 137.85, lat: 36.69 };
/** About the height of the ground at the middle of that view, which MapLibre's camera is over. */
const CENTRE_ELEVATION_M = 900;

/**
 * The camera that shows the whole valley in the part of the map the panels leave clear, from
 * the side with the Alps behind. The usual fitBounds knows neither the tilt nor the heights.
 */
export function panorama({
  width,
  height,
  padding,
  across = false,
  alone = false,
}: {
  width: number;
  height: number;
  padding: Padding;
  /** From the side on a phone too: the slopes face you, for what is projected on them. */
  across?: boolean;
  /** Nothing else on the screen (T7): the frame may run out of it, for a bigger model. */
  alone?: boolean;
}): TableCamera {
  // by the window, not the clear part: a card that opens must not turn the table
  const upright = width < height;
  return hold({
    width,
    height,
    padding,
    spots: alone
      ? HEART[upright ? (across ? "across" : "upright") : "wide"]
      : valley(upright ? UPRIGHT_FRAME : 1),
    centreM: CENTRE_ELEVATION_M,
    bearing:
      upright && !across
        ? alone
          ? ROW_BEARING
          : UPRIGHT_BEARING
        : alone && !upright
          ? height < SHORT_SCREEN_PX
            ? shortBearing(height)
            : WIDE_BEARING
          : TABLE_BEARING,
  });
}

/** The height of the ground at a point, from the runs around it: the nearer counts more. */
function groundAt([lng, lat]: [number, number], spots: Spot[]): number {
  let [sum, weights] = [0, 0];
  for (const [x, y, height] of spots) {
    const [dx, dy] = [(x - lng) * 0.8, y - lat];
    const weight = 1 / (dx * dx + dy * dy + 1e-7) ** 2;
    sum += weight * height;
    weights += weight;
  }
  return sum / weights;
}

/** The heights are 30 m apart: closer than this the ground is a smooth blur. */
const REGION_MAX_ZOOM = 14.7;

/** Further from the ground than this, the camera does not turn about what it was given. */
const OFF_GROUND_M = 40;

/** The camera close up on one resort: its ground fills the clear part of the map. */
export const regionView = ({
  region: { spots: known, bearing },
  maxZoom,
  ground,
  ...room
}: {
  width: number;
  height: number;
  padding: Padding;
  region: { spots: Spot[]; bearing: number };
  maxZoom?: number;
  /** The height of the drawn ground, m; null where its tiles are still on their way. */
  ground?: (at: [lng: number, lat: number]) => number | null;
}): TableCamera => {
  const spots = known.map(
    ([lng, lat, h]): Spot => [lng, lat, ground?.([lng, lat]) ?? h],
  );
  // the camera turns about the ground at its centre, and that centre moves with the height
  // it is given: halve the resort's own heights until the two agree
  const heights = spots.map((p) => p[2]);
  let [low, high] = [Math.min(...heights), Math.max(...heights)];
  // the hill between a line's ends may stand above them both, or lie below
  if (ground) [low, high] = [low - 300, high + 300];
  const from = (centreM: number, pivot?: Spot) =>
    fit({ ...room, spots, centreM, bearing, maxZoom, pivot });
  let best = from(low);
  let off = 0;
  for (let i = 0; i < 12; i++) {
    const centreM = (low + high) / 2;
    best = from(centreM);
    const under =
      ground?.(best.view.center) ?? groundAt(best.view.center, spots);
    if (under > centreM) low = centreM;
    else high = centreM;
    off = Math.abs(under - centreM);
  }
  // a run along a ridge can be seen with its middle over the valley behind, where no height
  // agrees, and one high above that ground leaves the clear part: turn about the point of the
  // run itself that shows it largest
  if (ground && (off > OFF_GROUND_M || best.overPx > 2)) {
    const about = spots.map((pivot) => from(pivot[2], pivot));
    const whole = about.filter(({ overPx }) => overPx <= 2);
    best = whole.length
      ? whole.reduce((a, b) => (b.view.zoom > a.view.zoom ? b : a))
      : about.reduce((a, b) => (b.overPx < a.overPx ? b : a));
  }
  const { view } = best;
  return { ...view, zoom: Math.min(maxZoom ?? REGION_MAX_ZOOM, view.zoom) };
};

const STEPS = 24;
type Fit = {
  width: number;
  height: number;
  padding: Padding;
  spots: Spot[];
  /** the height of the ground the camera is over */
  centreM: number;
  bearing: number;
  maxZoom?: number;
  /** The ground to turn about; without one, what puts the spots in the middle. */
  pivot?: Spot;
};

/** The closest tilted camera with all the spots inside the clear part of the map. */
const hold = (room: Fit): TableCamera => fit(room).view;

/** The same, with how far the spots still ran out of it when the search ended, px. */
function fit({
  width,
  height,
  padding,
  spots,
  centreM,
  bearing,
  maxZoom = Infinity,
  pivot,
}: Fit): { view: TableCamera; overPx: number } {
  const clearW = Math.max(80, width - padding.left - padding.right);
  const clearH = Math.max(80, height - padding.top - padding.bottom);
  const turn = (bearing * Math.PI) / 180;
  const tilt = (TABLE_PITCH * Math.PI) / 180;
  // measured from the valley, or from what is shown elsewhere in Japan
  const [lng0, lat0] = spots[0];
  const origin =
    Math.abs(lat0 - ORIGIN.lat) + Math.abs(lng0 - ORIGIN.lng) < 1
      ? ORIGIN
      : { lng: lng0, lat: lat0 };
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);
  const metre = EARTH_M / 360; // a degree of latitude
  const points = spots.map(([lng, lat, h]) => ({
    e: (lng - origin.lng) * metre * cosLat,
    n: (lat - origin.lat) * metre,
    u: (h - centreM) * TABLE_EXAGGERATION,
  }));
  const distance = (0.5 * height) / TAN_HALF_FOV; // camera to centre, px
  let zoom = 10;
  let overPx = 0;
  let at = pivot
    ? {
        e: (pivot[0] - origin.lng) * metre * cosLat,
        n: (pivot[1] - origin.lat) * metre,
      }
    : { e: 0, n: 0 };
  for (let i = 0; i < STEPS; i++) {
    const px = (TILE_PX * 2 ** zoom) / (EARTH_M * cosLat);
    const seen = points.map((p) => {
      const [e, n] = [(p.e - at.e) * px, (p.n - at.n) * px];
      const right = e * Math.cos(turn) - n * Math.sin(turn);
      const ahead = e * Math.sin(turn) + n * Math.cos(turn);
      const up = p.u * px;
      const depth = Math.max(
        distance * 0.2,
        distance + ahead * Math.sin(tilt) - up * Math.cos(tilt),
      );
      return {
        x: (right * distance) / depth,
        y: (-(ahead * Math.cos(tilt) + up * Math.sin(tilt)) * distance) / depth,
      };
    });
    const [xs, ys] = [seen.map((p) => p.x), seen.map((p) => p.y)];
    let [left, right] = [Math.min(...xs), Math.max(...xs)];
    let [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    if (pivot) {
      // it stays in the middle: as much room on the one side as the other needs
      [right, bottom] = [Math.max(right, -left), Math.max(bottom, -top)];
      [left, top] = [-right, -bottom];
    }
    // of the last two steps the worse: a search that swings ends on either
    overPx = Math.max(
      i < STEPS - 1 ? -Infinity : overPx,
      right - clearW / 2,
      -left - clearW / 2,
      bottom - clearH / 2,
      -top - clearH / 2,
    );
    // the clear part's middle is the screen origin here: MapLibre's padding puts it there
    const dx = (left + right) / 2 / px;
    const dy = -(top + bottom) / 2 / px / Math.cos(tilt);
    at = {
      e: at.e + dx * Math.cos(turn) + dy * Math.sin(turn),
      n: at.n - dx * Math.sin(turn) + dy * Math.cos(turn),
    };
    // held at every step: a 17 m run sends the zoom so far up that its middle is lost
    zoom = Math.min(
      maxZoom,
      zoom +
        Math.log2(Math.min(clearW / (right - left), clearH / (bottom - top))),
    );
  }
  return {
    view: {
      center: [origin.lng + at.e / metre / cosLat, origin.lat + at.n / metre],
      zoom,
      pitch: TABLE_PITCH,
      bearing,
    },
    overPx,
  };
}

/** Where the entry starts: higher up, less tilted, turned a little away. */
export const entryStart = (to: TableCamera): TableCamera => ({
  ...to,
  zoom: to.zoom - 1.1,
  pitch: 28,
  bearing: to.bearing + 38,
});

// --- does the device keep up ---

/** Fired on the map when the light over the table has given something up. */
export const LIGHT_CHANGED = "table-light-changed";

const SLOW_FRAME_MS = 50; // under 20 frames a second a moving map stutters
const HOPELESS_FRAME_MS = 200; // under 5 it stands still
const JUDGE_AFTER_MS = 1000; // of movement, however few frames that is
const WARM_UP_FRAMES = 2; // the first ones load tiles and compile shaders
/**
 * Strikes in a row that flatten the table. A slow second is one: a resort that loads as the flight
 * lands stalls an iPhone 12 for that long (56 to 83 ms a frame), and the next second is on time.
 * A hopeless one is both.
 */
export const STRIKES_OUT = 2;

/**
 * The strikes against a moving map for its typical frame; null while there are too few to say.
 * Hopeless is a map with no frame quicker than that: four long pauses of a loading resort fill a
 * second too, and the typical one of those says nothing of the device.
 */
export function strikes(frameMs: number[]): 0 | 1 | 2 | null {
  const steady = frameMs.slice(WARM_UP_FRAMES).sort((a, b) => a - b);
  const total = steady.reduce((sum, ms) => sum + ms, 0);
  if (steady.length < 3 || total < JUDGE_AFTER_MS) return null;
  const typical = steady[Math.floor(steady.length / 2)];
  if (steady[0] > HOPELESS_FRAME_MS) return 2;
  return typical > SLOW_FRAME_MS ? 1 : 0;
}

/**
 * Whether a whole camera move was hopeless, which may be over before enough frames were drawn to
 * call one typical. Not for a move that is merely slow: a few long pauses make a slow average of a
 * fast flight.
 */
export const hopelessMove = (ms: number, frames: number): boolean =>
  ms >= JUDGE_AFTER_MS && ms / Math.max(1, frames) > HOPELESS_FRAME_MS;

// --- the look this device gets, remembered ---

const LOOK_KEY = "hakuba:table-look";
const SEEN_KEY = "hakuba:table-seen";
/** A slow moment (low battery, another app) shouldn't flatten the table for good. */
const SLOW_FOR_MS = 24 * 3_600_000;

/** `full` and `flat` are the user's own choice; `slow` is the frame guard's. */
export type TableLook = "auto" | "full" | "flat" | "slow";

const listeners = new Set<() => void>();
let look: TableLook | null = null;

function readLook(): TableLook {
  try {
    const [saved, at] = (localStorage.getItem(LOOK_KEY) ?? "").split("@");
    if (saved === "full" || saved === "flat") return saved;
    if (saved === "slow" && Date.now() - Number(at) < SLOW_FOR_MS) return saved;
  } catch {
    // storage blocked: decided anew on every visit
  }
  return "auto";
}

export function setTableLook(next: TableLook): void {
  look = next;
  try {
    localStorage.setItem(
      LOOK_KEY,
      next === "slow" ? `slow@${Date.now()}` : next,
    );
  } catch {
    // kept for this visit only
  }
  for (const l of listeners) l();
}

/** Tests only: read storage again, as a page load would. */
export function resetTableLookForTests(): void {
  look = null;
}

export function useTableLook(): TableLook {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => {
      look ??= readLook();
      return look;
    },
    () => "auto",
  );
}

/** Whether this browser has seen the entry; asking marks it seen. */
export function firstVisit(): boolean {
  try {
    if (localStorage.getItem(SEEN_KEY)) return false;
    localStorage.setItem(SEEN_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

// --- resort labels on leader lines ---

export type Box = { left: number; top: number; right: number; bottom: number };

const LABEL_GAP_PX = 3;
const MAX_LIFT_PX = 210;
/** How near a label's end its leader line may leave it. */
const LINE_INSET_PX = 10;
/** Where along a label its leader line may leave it, best first. */
const SLIDES = [0, -0.3, 0.3, -0.6, 0.6, -1, 1];

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

type Label = { id: string; x: number; y: number; w: number; h: number };
/** `covered`: there was no room, and on its point it lies over another label. */
type Place = { lift: number; slide: number; covered?: true };

/** The field has no sky. Stay directly over the point and keep a picked card's
 * anchor fixed, even when a nearby label must give way until the next zoom. */
export function placeFieldLabels(
  labels: (Label & { picked: boolean })[],
  viewport: Box,
): Map<string, Place> {
  const positions = new Map<string, Place>();
  const taken: Box[] = [];
  const order = [...labels].sort(
    (a, b) => Number(b.picked) - Number(a.picked) || b.y - a.y,
  );
  for (const label of order) {
    const place: Place = { lift: 0, slide: 0 };
    let box = boxOf(label, place);
    if (!overlaps(box, viewport)) continue;
    if (!label.picked) {
      positions.set(label.id, place);
      // Always move above the whole collision. A short leader keeps the
      // connection clear without moving the apparent location sideways.
      for (;;) {
        const hit = taken.find((other) => overlaps(box, other));
        if (!hit) break;
        place.lift += Math.ceil(box.bottom - hit.top);
        box = boxOf(label, place);
        if (box.top < viewport.top || place.lift > 2 * label.h) {
          place.covered = true;
          break;
        }
      }
    }
    if (!place.covered) taken.push(boxOf(label, place, LABEL_GAP_PX));
  }
  return positions;
}

/**
 * How far to raise each label above its point, and slide it along its leader line, so that
 * none covers another or a map button. The nearest stand lowest: the far ones have the sky
 * behind them. A label left without room has the first choice in another round; one that
 * still finds none, or whose point is out of sight, stays on its point, and is `covered` if
 * that puts it over another one that shows.
 */
export function placeLabels(
  labels: Label[],
  taken: Box[],
  clear: Box,
): Map<string, Place> {
  const order = [...labels].sort((a, b) => b.y - a.y);
  let best = placeInOrder(order, taken, clear);
  let tried = best;
  for (let i = 0; i < labels.length && tried.crowded.length > 0; i++) {
    // whoever found no room chooses first next time
    const first = new Set(tried.crowded);
    order.sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)));
    tried = placeInOrder(order, taken, clear);
    if (tried.crowded.length < best.crowded.length) best = tried;
  }
  for (const id of best.crowded) {
    const on = (l: Label) => boxOf(l, best.places.get(l.id) as Place);
    const label = labels.find((l) => l.id === id) as Label;
    const over = labels.some(
      (l) =>
        l !== label &&
        !best.places.get(l.id)?.covered &&
        overlaps(on(l), on(label)),
    );
    if (over)
      best.places.set(id, { ...(best.places.get(id) as Place), covered: true });
  }
  return best.places;
}

/** Where a label stands, and the room it keeps around it. */
const boxOf = (
  { x, y, w, h }: Label,
  { lift, slide }: Place,
  gap = 0,
): Box => ({
  left: x + slide - w / 2 - gap,
  right: x + slide + w / 2 + gap,
  top: y - lift - h - gap,
  bottom: y - lift + gap,
});

function placeInOrder(labels: Label[], taken: Box[], clear: Box) {
  const placed = [...taken];
  const places = new Map<string, Place>();
  const crowded: string[] = [];
  for (const label of labels) {
    const { id, x, y, w, h } = label;
    const boxAt = (place: Place) => boxOf(label, place, LABEL_GAP_PX);
    const reach = Math.max(0, w / 2 - LINE_INSET_PX);
    const inSight =
      x > clear.left &&
      x < clear.right &&
      y > clear.top &&
      y < clear.bottom + h;
    let best: Place | null = null;
    for (const share of inSight ? SLIDES : []) {
      const place = { lift: 0, slide: share * reach };
      for (
        let box = boxAt(place);
        place.lift <= MAX_LIFT_PX;
        box = boxAt(place)
      ) {
        const hit = placed.find((p) => overlaps(p, box));
        if (!hit) break;
        place.lift += Math.max(1, box.bottom - hit.top);
      }
      const box = boxAt(place);
      const fits =
        place.lift <= MAX_LIFT_PX &&
        box.top >= clear.top &&
        box.left >= clear.left &&
        box.right <= clear.right;
      if (fits && (!best || cost(place) < cost(best))) best = place;
    }
    if (inSight && !best) crowded.push(id);
    // no room: on its point, but whole
    const over = Math.max(0, clear.left - (x - w / 2));
    const place = best ?? { lift: 0, slide: inSight ? over : 0 };
    places.set(id, place);
    placed.push(boxAt(place));
  }
  return { places, crowded };
}

/** A label straight above its point reads best, so a slide counts for something. */
const cost = ({ lift, slide }: Place) => lift + Math.abs(slide) / 3;
