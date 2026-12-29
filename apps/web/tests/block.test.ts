import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  type Block,
  blockOf,
  boundsOf,
  cosLat,
  fromBlock,
  groundOf,
  groundTile,
  HAKUBA,
  heightsOf,
  inBlock,
  moved,
  realHeight,
  shadeUrl,
} from "@/lib/block";
import { withStops } from "@/lib/block-stage";
import index from "@/lib/resort-blocks.json";
import { BLOCK } from "@/lib/table";
import { metres } from "@/lib/table-light/heights";
import { linesOn, regionOn } from "@/lib/use-japan-table";

// SPEC-japan-resorts "In 3D"
const PACKED = "AgACAHjai/AUYWNiYmAAAAVrAMA=";
const NISEKO = blockOf("niseko-united", index["niseko-united"]);
const flat = (b: Block, m: number) => ({
  block: b,
  heights: { width: 2, height: 2, m: new Float32Array(4).fill(m) },
});

describe("a resort's block", () => {
  it("has Hakuba's proportions, and its size in metres", () => {
    expect(NISEKO.height / NISEKO.width).toBeCloseTo(
      HAKUBA.height / HAKUBA.width,
      9,
    );
    // 0.167 degrees at 42.9 N
    expect(NISEKO.scale * 25_480).toBeCloseTo(13_600, -3);
    expect(cosLat(HAKUBA)).toBeCloseTo(Math.cos((36.695 * Math.PI) / 180), 3);
  });

  it("carries what stands round Hakuba's to the same place round it", () => {
    const [west, , east, north] = boundsOf(NISEKO);
    const ring = moved(NISEKO, [
      [BLOCK.west, BLOCK.north],
      [BLOCK.east, BLOCK.north],
    ]);
    expect(ring[0][0]).toBeCloseTo(west, 9);
    expect(ring[0][1]).toBeCloseTo(north, 9);
    expect(ring[1][0]).toBeCloseTo(east, 9);
    // the dark room round every table stays
    expect(moved(NISEKO, [120, 25])).toEqual([120, 25]);
  });

  it("reads the heights a file packs, in whole metres over the floor", async () => {
    // 300 7 / 310 20, as resort_blocks.py `encode` has them (its test pins the same bytes)
    const file = Uint8Array.from(atob(PACKED), (c) => c.charCodeAt(0));
    const { width, height, m } = await heightsOf(file.buffer);
    expect([width, height]).toEqual([2, 2]);
    expect([...m]).toEqual([300, 7, 310, 20]);
    await expect(heightsOf(file.slice(0, 12).buffer)).rejects.toThrow();
  });

  it("needs no canvas, which some browsers read back changed", async () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(readFileSync("public/map/resorts/v1/niseko-united.bin")),
      ),
    );
    const { heights } = await groundOf("niseko-united");
    expect(fetch).toHaveBeenCalledWith(
      "/map/resorts/v1/niseko-united.bin",
      expect.anything(),
    );
    // Mt. Annupuri, 1,308 m
    const top = heights.m.reduce((a, b) => Math.max(a, b), 0) + NISEKO.floorM;
    expect(top).toBeGreaterThan(1250);
    expect(top).toBeLessThan(1900);
    expect(context).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("makes map tiles with its ground, cut off straight at its edge", () => {
    const z = 12;
    const n = 2 ** z;
    const [x, y] = [
      Math.floor(NISEKO.x * n),
      Math.floor((NISEKO.y + NISEKO.height / 2) * n),
    ];
    const tile = groundTile(flat(NISEKO, 640), z, x, y);
    const at = (col: number) => {
      const i = (128 * 256 + col) * 4;
      return metres(tile[i], tile[i + 1], tile[i + 2]);
    };
    const edge = Math.round((NISEKO.x * n - x) * 256);
    expect(at(edge - 2)).toBe(0);
    expect(at(edge + 2)).toBeCloseTo(640, 1);
  });

  it("leaves out the lines that run off it", () => {
    const line = (coordinates: [number, number][]) => ({
      type: "Feature" as const,
      properties: { id: "a" } as never,
      geometry: { type: "LineString" as const, coordinates },
    });
    const on = line([fromBlock(NISEKO, 0.4, 0.4), fromBlock(NISEKO, 0.5, 0.5)]);
    const off = line([
      fromBlock(NISEKO, 0.9, 0.5),
      fromBlock(NISEKO, 1.1, 0.5),
    ]);
    expect(linesOn(NISEKO, [on, off])).toEqual([on]);
  });

  it("is framed by its middle, with the heights over its floor", () => {
    const region = regionOn(
      "x",
      flat(NISEKO, 640),
      [
        [0, 0],
        [1, 1],
      ],
      [],
    );
    for (const [lng, lat, m] of region.spots) {
      expect(m).toBe(640);
      for (const v of inBlock(NISEKO, [lng, lat]))
        expect(Math.abs(v - 0.5)).toBeLessThan(0.4);
    }
  });

  it("moves an expression's stops, not its values", () => {
    expect(
      withStops(
        ["interpolate", ["linear"], ["zoom"], 8, 1, 16, 256],
        (z) => z + 1,
      ),
    ).toEqual(["interpolate", ["linear"], ["zoom"], 9, 1, 17, 256]);
  });
});

// read, not imported: the deploy builds apps/web without the repo's data/
describe("the committed files", () => {
  const ids: string[] = JSON.parse(
    readFileSync("../../data/japan_resorts.json", "utf8"),
  ).map((r: { id: string }) => r.id);

  it("are there for every resort, and for no other", () => {
    expect(Object.keys(index).sort()).toEqual([...ids].sort());
    const files = readdirSync("public/map/resorts/v1");
    expect(files.sort()).toEqual(
      ids.flatMap((id) => [`${id}.bin`, `${id}-shade.webp`]).sort(),
    );
  });

  it("have each resort on its own block", () => {
    const resorts: { id: string; coord: { lat: number; lng: number } }[] =
      JSON.parse(readFileSync("../../data/japan_resorts.json", "utf8"));
    const lost = resorts.filter(({ id, coord }) =>
      inBlock(blockOf(id, index[id as keyof typeof index]), [
        coord.lng,
        coord.lat,
      ]).some((v) => v < 0.05 || v > 0.95),
    );
    expect(lost.map((r) => r.id)).toEqual([]);
  });
});

describe("a low block, whose heights are drawn higher than they are", () => {
  const LOW = "oshamambe-choei-ski-area";
  const low = blockOf(LOW, index[LOW]);

  it("says how much, and still gives the true height for a height drawn", () => {
    expect(low.lift).toBe(3);
    expect(realHeight(low, 300)).toBe(low.floorM + 100);
    expect(shadeUrl(low)).toBe(`/map/resorts/v1/${LOW}-shade.webp?lift=3`);
  });

  it("leaves mountains, and Hakuba's own block, as they are", () => {
    expect(NISEKO.lift).toBe(1);
    expect(realHeight(NISEKO, 300)).toBe(NISEKO.floorM + 300);
    expect(shadeUrl(NISEKO)).toBe("/map/resorts/v1/niseko-united-shade.webp");
    expect(HAKUBA).toMatchObject({ id: null, scale: 1, lift: 1, floorM: 0 });
  });
});
