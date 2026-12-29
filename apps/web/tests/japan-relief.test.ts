import { describe, expect, it } from "vitest";
import { blockOf } from "@/lib/block";
import { blocksIn, RELIEF_ZOOM } from "@/lib/japan-relief";
import index from "@/lib/resort-blocks.json";

const blocks = Object.entries(index as Record<string, number[]>).map(
  ([id, line]) => blockOf(id, line),
);
const view = (lat: number, lng: number, zoom = 12, d = 0.05) => ({
  bbox: { south: lat - d, north: lat + d, west: lng - d, east: lng + d },
  zoom,
});
const ids = (v: ReturnType<typeof view> | null) =>
  blocksIn(blocks, v).map((b) => b.id);

describe("relief on the flat map outside the valley (SPEC-japan-resorts)", () => {
  it("shades the blocks in view, the nearest first", () => {
    const got = ids(view(42.86, 140.68));
    expect(got).toContain("niseko-united");
    expect(got).not.toContain("gala-yuzawa-snow-resort");
  });

  it("asks for nothing from far off, or before the map says where it is", () => {
    expect(ids(view(42.86, 140.68, RELIEF_ZOOM - 0.1))).toEqual([]);
    expect(ids(null)).toEqual([]);
  });

  it("leaves Hakuba's own ground alone, and a phone's memory", () => {
    expect(ids(view(36.7, 137.85))).toEqual([]);
    expect(ids(view(37, 138.8, 11, 3)).length).toBeLessThanOrEqual(20);
  });
});
