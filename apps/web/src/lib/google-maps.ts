import type { Coord } from "@/lib/api";

/**
 * Links that open Google Maps, in the format Google documents for them ("Maps URLs",
 * https://developers.google.com/maps/documentation/urls/get-started). They need no key and call
 * no API. A place goes by its coordinate: a hotel's name can fit two hotels.
 */
const mapsUrl = (action: "search" | "dir", params: Record<string, string>) =>
  `https://www.google.com/maps/${action}/?${new URLSearchParams({ api: "1", ...params })}`;

const at = ({ lat, lng }: Coord) => `${lat},${lng}`;

/** Restaurants around a place. */
export const restaurantsUrl = (coord: Coord) =>
  mapsUrl("search", { query: `restaurants near ${at(coord)}` });

/** The way to a place; with no origin, Google starts from where the user is. */
export const directionsUrl = (coord: Coord) =>
  mapsUrl("dir", { destination: at(coord) });
