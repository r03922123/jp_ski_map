import type { Messages } from "@/lib/i18n";

export const HAKUBA_VIEW = { latitude: 36.7, longitude: 137.86, zoom: 11 };
/** The northern- and southernmost resorts' access points (Cortina, Jigatake): data/resorts.json. */
export const VALLEY_ENDS = { north: 36.77721, south: 36.55807 };
/** Over a point its label, and a gap; under the last one the credits' two lines, and a gap. */
const LABEL_ROOM_PX = { top: 48, bottom: 56 };

const mercator = (lat: number) =>
  0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
const latitudeOf = (y: number) =>
  (Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI)) * 180) / Math.PI;

/**
 * The flat map's whole valley in a window from md up: HAKUBA_VIEW, moved south or drawn smaller
 * only as far as it takes to keep all ten labels over the credits. (On a phone the sheet lies
 * over the south, and there is HAKUBA_VIEW.)
 */
export function flatValley(width: number, height: number) {
  if (width < 768 || height < 480) return HAKUBA_VIEW;
  const [north, south] = [
    mercator(VALLEY_ENDS.north),
    mercator(VALLEY_ENDS.south),
  ];
  const room = height - LABEL_ROOM_PX.top - LABEL_ROOM_PX.bottom;
  const zoom = Math.min(
    HAKUBA_VIEW.zoom,
    Math.log2(room / (512 * (south - north))),
  );
  const px = 512 * 2 ** zoom;
  const centre = Math.max(
    mercator(HAKUBA_VIEW.latitude),
    south - (height / 2 - LABEL_ROOM_PX.bottom) / px,
  );
  return { ...HAKUBA_VIEW, latitude: latitudeOf(centre), zoom };
}

/** Whether a view of the flat map holds the whole row of resorts. */
export const showsValley = (view: {
  south: number;
  west: number;
  north: number;
  east: number;
}) =>
  view.south < VALLEY_ENDS.south &&
  view.north > VALLEY_ENDS.north &&
  view.west < HAKUBA_VIEW.longitude &&
  view.east > HAKUBA_VIEW.longitude;

/** Ours, versioned here: scripts/build-map-style.mjs makes it from OpenFreeMap's Liberty. */
export const MAP_STYLE_URL = "/map/style.json";
/** The style's source of land, water, roads and labels. */
export const BASE_SOURCE = "openmaptiles";

const LICENCES_URL =
  "https://github.com/r03922123/jp_ski_map/blob/main/DATA-LICENSES.md";

/** Shown after the tile style's own credits. Overture's providers ask for their licence (ADR-0004). The terrain's
    notice is Copernicus' own sentence, which its licence wants unchanged in every language. */
export const mapAttribution = (words: Messages["mapCredits"]) =>
  `${words.runs}: <a href="https://openskimap.org" target="_blank" rel="noopener">OpenSkiMap</a> | ${words.snow}: <a href="https://www.hakubavalley.com/en/weather_en/" target="_blank" rel="noopener">Hakuba Valley</a>, <a href="https://weathernews.jp/ski/" target="_blank" rel="noopener">Weathernews</a>, <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> | ${words.shuttle}: <a href="https://www.hakubavalley.com/en/access_en/shuttlebus_en/" target="_blank" rel="noopener">Hakuba Valley</a> | ${words.places}: <a href="https://overturemaps.org/" target="_blank" rel="noopener">Overture Maps Foundation</a> (<a href="${LICENCES_URL}" target="_blank" rel="noopener">${words.licences}</a>) | ${words.terrain}: <a href="${LICENCES_URL}#terrain" target="_blank" rel="noopener">produced using Copernicus WorldDEM-30</a> © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved`;

/** Copied from node_modules by scripts/copy-maplibre-worker.mjs before dev/build. */
export const MAPLIBRE_WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
