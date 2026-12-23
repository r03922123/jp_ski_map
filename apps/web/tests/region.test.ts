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

/** How far from the middle of the clear part the spots are drawn, px, by the camera's own geometry. */
function offMiddle(
  { center, zoom, bearing }: ReturnType<typeof regionView>,
  spots: [number, number, number][],
  groundM: number,
) {
  const metre = 40_075_016.686 / 360;
  const cosLat = Math.cos((36.69 * Math.PI) / 180);
  const px = (512 * 2 ** zoom) / (metre * 360 * cosLat);
  const [turn, tilt] = [(bearing * Math.PI) / 180, Math.PI / 3];
  const distance = 1.5 * phone.height;
  const seen = spots.map(([lng, lat, h]) => {
    const e = (lng - center[0]) * metre * cosLat * px;
    const n = (lat - center[1]) * metre * px;
    const up = (h - groundM) * 1.5 * px;
    const ahead = e * Math.sin(turn) + n * Math.cos(turn);
    const scale =
      distance / (distance + ahead * Math.sin(tilt) - up * Math.cos(tilt));
    return [
      (e * Math.cos(turn) - n * Math.sin(turn)) * scale,
      (ahead * Math.cos(tilt) + up * Math.sin(tilt)) * scale,
    ].map(Math.abs);
  });
  return [
    Math.max(...seen.map(([x]) => x)),
    Math.max(...seen.map(([, y]) => y)),
  ];
}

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

  // わらび平コース, 17 m, and a 73 m run: they were framed off the screen
  it.each([
    [
      [137.88508, 36.77057, 808],
      [137.88499, 36.77044, 808],
    ],
    [
      [137.82489, 36.59617, 1131],
      [137.8249, 36.59631, 1129.5],
      [137.82489, 36.59682, 1129],
    ],
  ] as [
    number,
    number,
    number,
  ][][])("centres on a very short line", (...spots) => {
    for (const bearing of [-90, 0, 60, 130, -150]) {
      const { center, zoom } = regionView({
        ...phone,
        region: { spots, bearing },
        maxZoom: 16,
      });
      expect(zoom).toBe(16);
      expect(Math.abs(center[0] - spots[0][0])).toBeLessThan(0.001);
      expect(Math.abs(center[1] - spots[0][1])).toBeLessThan(0.001);
    }
  });

  // a lift knows the heights of its two ends only, and the hill between may bulge
  it("goes by the ground the map draws, where the map can tell", () => {
    const spots: [number, number, number][] = [
      [137.82, 36.67, 800],
      [137.82, 36.69, 800],
    ];
    const lift = { ...phone, region: { spots, bearing: 0 } };
    const plain = regionView(lift);
    const bulge = regionView({
      ...lift,
      ground: ([, lat]) => (lat > 36.672 && lat < 36.688 ? 1100 : 800),
    });
    // its ends lie lower on the screen than the hill the camera turns about: it backs down to them
    expect(plain.center[1] - bulge.center[1]).toBeGreaterThan(0.002);
    // tiles still on their way: the line's own heights
    expect(regionView({ ...lift, ground: () => null }).center[1]).toBeCloseTo(
      plain.center[1],
      4,
    );
  });

  // 板平林間コース runs along a ridge at 1300 m, and its middle is seen past the ridge, over
  // ground 400 m lower: the camera turned about that, and lost the run
  it("turns about the run itself when its middle lies over a drop", () => {
    const spots: [number, number, number][] = [
      [137.8797, 36.7865, 1345],
      [137.8773, 36.7871, 1330],
      [137.8743, 36.7859, 1305],
    ];
    const { center, zoom } = regionView({
      ...phone,
      region: { spots, bearing: -43 },
      maxZoom: 16,
      ground: ([lng, lat]) =>
        spots.find(([x, y]) => x === lng && y === lat)?.[2] ?? 900,
    });
    expect(
      spots.some(
        ([x, y]) =>
          Math.abs(x - center[0]) < 1e-6 && Math.abs(y - center[1]) < 1e-6,
      ),
    ).toBe(true);
    expect(zoom).toBeGreaterThan(13);
    expect(zoom).toBeLessThanOrEqual(16);
  });

  // the frame swung between two views and ended a hundred pixels off
  it("holds a line that stands high above the ground around it", () => {
    const { width, height, padding } = phone;
    for (const rise of [0, 100, 200, 300, 400, 500, 600])
      for (const bearing of [-90, -43, 0, 40, 85, 130, 180]) {
        const spots: [number, number, number][] = [
          [137.79, 36.69, 1500 + rise],
          [137.794, 36.692, 1700 + rise],
        ];
        // level ground, the line's own ends standing over it
        const ground = ([lng, lat]: [number, number]) =>
          spots.find(
            ([x, y]) => Math.abs(x - lng) < 1e-6 && Math.abs(y - lat) < 1e-6,
          )?.[2] ?? 1500;
        const view = regionView({
          ...phone,
          region: { spots, bearing },
          maxZoom: 16,
          ground,
        });
        const [x, y] = offMiddle(
          view,
          spots,
          ground(view.center as [number, number]),
        );
        const at = `${rise} m up, facing ${bearing}`;
        expect(x, at).toBeLessThan(
          (width - padding.left - padding.right) / 2 + 3,
        );
        expect(y, at).toBeLessThan(
          (height - padding.top - padding.bottom) / 2 + 3,
        );
      }
  });

  it("goes no closer to a small resort than the ground is sharp", () => {
    const spots: [number, number, number][] = [
      [137.82, 36.67, 800],
      [137.821, 36.671, 820],
    ];
    expect(regionView({ ...phone, region: { spots, bearing: 0 } }).zoom).toBe(
      14.7,
    );
  });
});
