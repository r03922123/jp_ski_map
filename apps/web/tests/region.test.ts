import { describe, expect, it } from "vitest";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { regionOf } from "@/lib/region";
import { regionView } from "@/lib/table";

const line = (
  kind: "run" | "lift",
  resortId: string,
  coordinates: [number, number][],
  heightsM: number[],
) =>
  ({
    type: "Feature",
    properties: {
      id: `${kind}${coordinates[0]}`,
      kind,
      resortId,
      profile: { heightsM, resolutionM: 10 },
    },
    geometry: { type: "LineString", coordinates },
  }) as unknown as SkiLineFeature;
const lift = (
  resortId: string,
  coordinates: [number, number][],
  minElevationM: number,
  maxElevationM: number,
): SkiLineFeature => {
  const f = line("lift", resortId, coordinates, []);
  return {
    ...f,
    properties: {
      ...f.properties,
      minElevationM,
      maxElevationM,
      profile: null,
    },
  };
};
const AT = { lat: 36.7, lng: 137.85 };
const LINES = [
  // two runs down to the east, one of them drawn from its foot; a lift has no profile
  line(
    "run",
    "a",
    [
      [137.82, 36.7],
      [137.85, 36.7],
    ],
    [1500, 800],
  ),
  line(
    "run",
    "a",
    [
      [137.84, 36.71],
      [137.82, 36.71],
    ],
    [900, 1500],
  ),
  lift(
    "a",
    [
      [137.84, 36.69],
      [137.82, 36.7],
    ],
    850,
    1500,
  ),
  line(
    "run",
    "b",
    [
      [137.9, 36.8],
      [137.91, 36.81],
    ],
    [900, 800],
  ),
];
const phone = {
  width: 390,
  height: 844,
  padding: { top: 118, right: 60, bottom: 400, left: 16 },
};

describe("a resort's region", () => {
  it("is the extent of its own lines, seen facing uphill", () => {
    const region = regionOf("a", AT, LINES);
    expect(region.bounds).toEqual([
      [137.82, 36.69],
      [137.85, 36.71],
    ]);
    expect(region.bearing).toBeCloseTo(-90, 0);
    expect(region.spots).toHaveLength(6);
    // the lift's top stands at its top, so the camera leaves room for it
    expect(region.spots.at(-1)).toEqual([137.82, 36.7, 1500]);
  });

  it("without lines is the ground around the resort", () => {
    const { bounds, bearing } = regionOf("a", AT, []);
    expect(bounds[0][0]).toBeLessThan(AT.lng);
    expect(bounds[1][1]).toBeGreaterThan(AT.lat);
    expect(bearing).toBe(-74);
  });

  it("fills more of the map with more room, always tilted and finite", () => {
    const region = regionOf("a", AT, LINES);
    const small = regionView({ ...phone, region });
    const large = regionView({
      ...phone,
      padding: { ...phone.padding, bottom: 170, right: 16 },
      region,
    });
    expect(small.pitch).toBe(60);
    expect(small.bearing).toBeCloseTo(-90, 0);
    expect(large.zoom).toBeGreaterThan(small.zoom);
    expect(small.zoom).toBeGreaterThan(11.5);
    for (const v of [...small.center, small.zoom])
      expect(Number.isFinite(v)).toBe(true);
  });
});
