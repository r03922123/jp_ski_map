import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { type Coord, type Resort, skiLinesQuery } from "@/lib/api";
import { routeBounds } from "@/lib/route-geo";
import { type Spot, TABLE_BEARING } from "@/lib/table";

type Pair = [lng: number, lat: number];

/** One resort's part of the valley, as the table shows it close up (SPEC-hakuba-table T4). */
export type Region = {
  resortId: string;
  /** every run and lift with the height of its ground, for the tilted camera to hold */
  spots: Spot[];
  /** the same from above, for the flat map */
  bounds: [Pair, Pair];
  /** facing uphill, so that the slopes face you */
  bearing: number;
  /** how close the camera may come; without it as close as the valley's heights allow */
  maxZoom?: number;
};

/** Half the ground shown around a resort whose lines could not be loaded, degrees. */
const AROUND = { lng: 0.014, lat: 0.011 };
/** The height of most resorts' feet, for a place with no profile. */
const BASE_M = 800;

/**
 * The region from the data alone, the same way for every resort: the extent of its runs and
 * lifts, and the way its runs climb. Without lines (they failed to load) it is the ground
 * around the resort's own point, from the valley's side.
 */
export function regionOf(
  resortId: string,
  at: Coord,
  lines: SkiLineFeature[],
): Region {
  const own = lines.filter((f) => f.properties.resortId === resortId);
  const spots = own.flatMap(spotsOf);
  if (spots.length === 0) {
    const corner = (x: number, y: number): Spot => [
      at.lng + x * AROUND.lng,
      at.lat + y * AROUND.lat,
      BASE_M,
    ];
    const around = [corner(-1, -1), corner(1, 1), corner(-1, 1), corner(1, -1)];
    return {
      resortId,
      spots: around,
      bounds: routeBounds(around.map(([lng, lat]): Pair => [lng, lat])),
      bearing: TABLE_BEARING,
    };
  }
  return {
    resortId,
    spots,
    bounds: routeBounds(spots.map(([lng, lat]): Pair => [lng, lat])),
    bearing: uphill(own) ?? TABLE_BEARING,
  };
}

/** A run or lift with the height of its ground, point by point. */
export function spotsOf({ geometry, properties }: SkiLineFeature): Spot[] {
  const line =
    geometry.type === "LineString"
      ? geometry.coordinates
      : geometry.coordinates[0];
  const low = properties.minElevationM ?? BASE_M;
  // a run has its profile; a lift only its two ends, and is drawn from the bottom up
  const heights = properties.profile?.heightsM ?? [
    low,
    properties.maxElevationM ?? low,
  ];
  return line.map(([lng, lat], i) => {
    const at = (i / Math.max(1, line.length - 1)) * (heights.length - 1);
    const [from, to] = [heights[Math.floor(at)], heights[Math.ceil(at)]];
    return [lng, lat, from + (to - from) * (at % 1)];
  });
}

/** Which way the resort climbs, degrees from north: its runs reversed, the longer count more. */
export function uphill(own: SkiLineFeature[]): number | null {
  let [east, north] = [0, 0];
  for (const { geometry, properties } of own) {
    const heights = properties.profile?.heightsM;
    const [a, b] = [geometry.coordinates[0], geometry.coordinates.at(-1)];
    if (geometry.type !== "LineString" || !heights?.length || !a || !b)
      continue;
    const [from, to] = [a, b] as [Pair, Pair];
    const up = (heights.at(-1) ?? 0) >= heights[0] ? 1 : -1;
    east += up * (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180);
    north += up * (to[1] - from[1]);
  }
  return east === 0 && north === 0
    ? null
    : (Math.atan2(east, north) * 180) / Math.PI;
}

/**
 * The region of the resort the table is on, once its lines have loaded or failed; null while
 * they load, so that the camera goes there once.
 */
export function useRegion(resort: Resort | undefined): Region | null {
  const { data, isError } = useQuery({
    ...skiLinesQuery,
    enabled: resort !== undefined,
  });
  return useMemo(
    () =>
      resort && (data || isError)
        ? regionOf(
            resort.id,
            resort.accessPoints[0].coord,
            data?.features ?? [],
          )
        : null,
    [resort, data, isError],
  );
}
