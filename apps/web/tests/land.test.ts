import { afterEach, describe, expect, it, vi } from "vitest";
import {
  landOf,
  loadTiles,
  TILES_URL,
  tilesOf,
} from "@/components/parchment/land";
import { SHEET } from "@/components/parchment/project";
import { type Block, blockOf } from "@/lib/block";
import index from "@/lib/resort-blocks.json";
import style from "../public/map/style.json";
import { type Shape, vectorTile } from "./vector-tile-fixture";

const block = blockOf(
  "niseko-united",
  (index as Record<string, number[]>)["niseko-united"],
);
const N = 2 ** 14;
/** the tile under the block's middle, and one beside it */
const mid = {
  x: Math.floor((block.x + block.width / 2) * N),
  y: Math.floor((block.y + block.height / 2) * N),
};
const land = (shapes: Shape[], more: Shape[] = [], b: Block = block) =>
  landOf(b, [
    { ...mid, body: vectorTile(shapes) },
    { x: mid.x + 1, y: mid.y, body: vectorTile(more) },
  ]);
afterEach(() => vi.unstubAllGlobals());

describe("what lies round a resort, out of the map's tiles (SPEC-parchment-map)", () => {
  it("reads the tiles of the home page's map", () => {
    expect(style.sources.openmaptiles.url).toBe(TILES_URL);
  });

  it("needs a bounded number of tiles for every resort", () => {
    const counts = Object.entries(index as Record<string, number[]>).map(
      ([id, line]) => tilesOf(blockOf(id, line)).length,
    );
    counts.sort((a, b) => a - b);
    expect(counts[0]).toBeGreaterThan(0);
    // some 8 KB each: about 200 KB for nine resorts in ten, 750 KB for the widest
    expect(counts[Math.floor(counts.length * 0.9)]).toBeLessThanOrEqual(30);
    expect(counts.at(-1)).toBeLessThanOrEqual(110);
  });

  it("has peaks with their heights and huts, in both languages, and no restaurant or pass", () => {
    const { places } = land([
      {
        layer: "mountain_peak",
        kind: 1,
        tags: {
          name: "鏡山",
          "name:en": "Mt. Kagami",
          class: "peak",
          ele: 1308,
        },
        parts: [[[100, 200]]],
      },
      {
        layer: "mountain_peak",
        kind: 1,
        tags: { name: "峠", class: "saddle" },
        parts: [[[300, 200]]],
      },
      {
        layer: "poi",
        kind: 1,
        tags: { name: "山荘", subclass: "alpine_hut" },
        parts: [[[500, 500]]],
      },
      {
        layer: "poi",
        kind: 1,
        tags: { name: "食堂", subclass: "restaurant" },
        parts: [[[600, 500]]],
      },
    ]);
    expect(places).toMatchObject([
      { kind: "peak", ja: "鏡山", en: "Mt. Kagami", m: 1308 },
      { kind: "hut", ja: "山荘", en: "山荘" },
    ]);
    for (const p of places) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(SHEET.width);
    }
  });

  it("names a peak once that the next tile has in its margin", () => {
    const peak = (x: number): Shape => ({
      layer: "mountain_peak",
      kind: 1,
      tags: { name: "鏡山", class: "peak" },
      parts: [[[x, 200]]],
    });
    expect(land([peak(4090)], [peak(-6)]).places).toHaveLength(1);
  });

  it("draws no shore where a lake is only cut by its tile", () => {
    const box = (x0: number, x1: number): [number, number][] => [
      [x0, 100],
      [x1, 100],
      [x1, 900],
      [x0, 900],
    ];
    const lake = (x0: number, x1: number): Shape => ({
      layer: "water",
      kind: 3,
      tags: { class: "lake" },
      parts: [box(x0, x1)],
    });
    const whole = land([lake(1000, 3000)]);
    expect(whole.shore.match(/M/g)).toHaveLength(1);
    // the tiles reach 64 units over each other
    const split = land([lake(3000, 4160)], [lake(-64, 900)]);
    const xs = [...split.shore.matchAll(/[ML](-?[\d.]+) /g)].map((m) => +m[1]);
    const steps = split.shore
      .split("M")
      .slice(1)
      .flatMap((line) => {
        const p = line.split("L").map((s) => s.split(" ").map(Number));
        return p.slice(1).map((q, i) => [q[0] - p[i][0], q[1] - p[i][1]]);
      });
    const upright = steps.filter(([dx, dy]) => !dx && dy);
    expect(upright).toHaveLength(2); // its own west and east shore
    expect(xs.length).toBeGreaterThan(0);
    expect(split.water.match(/Z/g)).toHaveLength(2);
  });

  it("fills a lake over a tile's corner, or over all of it, wherever its outline starts", () => {
    const filled = (x0: number, y0: number, x1: number, y1: number) => {
      const ring: [number, number][] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
      return ring.map((_, i) => {
        const { water } = land([
          {
            layer: "water",
            kind: 3,
            tags: { class: "lake" },
            parts: [[...ring.slice(i), ...ring.slice(0, i)]],
          },
        ]);
        const p = [...water.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [
          +m[1],
          +m[2],
        ]);
        const twice = p.reduce((sum, [x, y], k) => {
          const [nx, ny] = p[(k + 1) % p.length];
          return sum + x * ny - nx * y;
        }, 0);
        return Math.abs(twice) / 2;
      });
    };
    // cut 8 units over the edge, so these two are already as large as the cut makes them
    const [tile] = filled(-8, -8, 4104, 4104);
    const [corner] = filled(-8, 2048, 2048, 4104);
    expect(corner).toBeGreaterThan(1000);
    for (const area of filled(-64, -64, 4160, 4160))
      expect(area / tile).toBeCloseTo(1, 2);
    for (const area of filled(-64, 2048, 2048, 4160))
      expect(area / corner).toBeCloseTo(1, 2);
  });

  it("refuses a tile whose shape promises more points than it has", () => {
    const tile = vectorTile([
      {
        layer: "water",
        kind: 3,
        tags: {},
        parts: [
          [
            [1, 1],
            [2, 1],
            [2, 2],
          ],
        ],
      },
    ]);
    // the line's command, two points long: 2 + 8 * 2
    const at = tile.lastIndexOf(18, tile.lastIndexOf(15));
    tile[at] = 122; // fifteen
    expect(() => landOf(block, [{ ...mid, body: tile }])).toThrow("cut");
  });

  it("keeps rivers, streams, paths and the railway apart, and leaves out ditches, steps and tunnels", () => {
    const line = (layer: string, tags: Shape["tags"]): Shape => ({
      layer,
      kind: 2,
      tags,
      parts: [
        [
          [0, 0],
          [2000, 2000],
        ],
      ],
    });
    const got = land([
      line("waterway", { class: "river", name: "尻別川" }),
      line("waterway", { class: "stream", name: "沢" }),
      line("waterway", { class: "ditch" }),
      line("transportation", { class: "path", subclass: "path" }),
      line("transportation", { class: "path", subclass: "steps" }),
      line("transportation", { class: "rail" }),
      line("transportation", { class: "rail", brunnel: "tunnel" }),
    ]);
    for (const d of [got.river, got.stream, got.paths, got.rail])
      expect(d.match(/M/g)).toHaveLength(1);
    expect(got.rivers.map((r) => r.ja)).toEqual(["尻別川"]);
  });

  it("fails as a whole when a tile is missing: a hole would look like an empty place", async () => {
    let asked = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === TILES_URL
          ? Response.json({ tiles: ["https://t/{z}/{x}/{y}.pbf"] })
          : new Response(null, { status: asked++ ? 200 : 404 }),
      ),
    );
    await expect(loadTiles(block)).rejects.toThrow("404");
  });
});
