import { describe, expect, it } from "vitest";
import { BLOCK, tooSlow } from "@/lib/table";
import {
  castShadows,
  type Heights,
  heightAt,
  inBlock,
  invert,
  metres,
  multiply,
  pick,
  readsTrue,
} from "@/lib/table-light/heights";
import { pacer } from "@/lib/table-light/pace";

const grid = (
  width: number,
  height: number,
  at: (x: number, y: number) => number,
): Heights => ({
  width,
  height,
  m: Float32Array.from({ length: width * height }, (_, i) =>
    at(i % width, Math.floor(i / width)),
  ),
});

describe("pace", () => {
  const levels = (frames: number[]) => {
    const got: number[] = [];
    const pace = pacer((level) => got.push(level));
    for (const ms of frames) pace(ms);
    return got;
  };
  const frames = (n: number, ms: number) => new Array(n).fill(ms);

  it("keeps all of it at 60 and at 30 frames a second", () => {
    expect(levels([...frames(200, 17), ...frames(200, 34)])).toEqual([]);
  });

  it("forgives a page that loads, or a tab that comes back", () => {
    expect(levels([900, 17, 17, 17, 17, 17, 17, 60_000, 17])).toEqual([]);
  });

  it("gives way twice, and no more", () => {
    expect(levels(frames(60, 60))).toEqual([1, 2]);
  });

  it.each([
    60, 100, 200, 400,
  ])("is gone before the guard judges, at %i ms", (ms) => {
    const out = [...Array(30).keys()].find(
      (n) => levels(frames(n, ms)).length === 2,
    );
    // the guard starts anew at the first step, so only the frames since count
    const first = [...Array(30).keys()].find(
      (n) => levels(frames(n, ms)).length,
    );
    expect(tooSlow(frames((out ?? 99) - (first ?? 0) - 1, ms))).toBeNull();
  });
});

describe("heights", () => {
  it("reads metres from a Terrarium pixel", () => {
    expect(metres(128, 0, 0)).toBe(0);
    expect(metres(131, 78, 128)).toBe(846.5);
  });

  it("notices a browser that adds noise, which spares even patches", () => {
    let held = new Uint8ClampedArray();
    const canvas = (noise: boolean) => ({
      createImageData: (w: number, h: number) =>
        ({ data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
      putImageData: (image: ImageData) => {
        held = image.data.slice();
      },
      getImageData: () => {
        const even = held.every((c, i) => c === held[i % 4]);
        if (noise && !even) held[400] ^= 1;
        return { data: held } as unknown as ImageData;
      },
    });
    expect(readsTrue(canvas(false) as never)).toBe(true);
    expect(readsTrue(canvas(true) as never)).toBe(false);
  });

  it("places the block's corners at 0 and 1", () => {
    expect(inBlock(BLOCK.west, BLOCK.north)).toEqual([0, 0]);
    const [u, v] = inBlock(BLOCK.east, BLOCK.south);
    expect(u).toBeCloseTo(1, 9);
    expect(v).toBeCloseTo(1, 9);
  });

  it("smooths between pixels and stops at the edges", () => {
    const h = grid(2, 1, (x) => x * 100);
    expect(heightAt(h, 0.5, 0.5)).toBe(50);
    expect(heightAt(h, 0, 0.5)).toBe(0);
    expect(heightAt(h, 2, 0.5)).toBe(100);
  });
});

describe("shadows", () => {
  // a wall 1,000 m high across the middle, 100 m a pixel, light from the west
  const wall = grid(40, 4, (x) => (x === 20 ? 1000 : 0));
  const light = { east: -1, north: 0, rise: 1 };
  const { width, open } = castShadows(wall, light, [4000, 400]);
  const at = (x: number) => open[width + x / 2];

  it("falls behind the wall as far as the light's height says", () => {
    expect(at(24)).toBe(0); // 400 m behind it
    expect(at(28)).toBe(0);
    expect(at(36)).toBe(255); // 1,600 m: past the 1,000 m shadow
  });

  it("leaves the side of the light open", () => {
    expect(at(10)).toBe(255);
  });
});

describe("the camera's matrix", () => {
  const some = [2, 0, 0, 0, 0, 3, 0, 0, 1, 0, 4, 1, 5, 6, 7, 1];

  it("is undone by its inverse", () => {
    const back = multiply(some, invert(some) ?? []);
    for (let i = 0; i < 16; i++)
      expect(back[i]).toBeCloseTo(i % 5 === 0 ? 1 : 0, 9);
  });

  it("has none when it is flat", () => {
    expect(invert(new Array(16).fill(0))).toBeNull();
  });

  // straight down: u and v across the screen, the summits nearest
  const down = [2, 0, 0, 0, 0, -2, 0, 0, 0, 0, -1 / 5000, 0, -1, 1, 0, 1];
  const inverse = invert(down) ?? [];

  it("finds the place under a finger", () => {
    const h = grid(8, 8, () => 1000);
    const [u, v] = pick(inverse, h, 0.5, 0.5) ?? [];
    expect(u).toBeCloseTo(0.75, 6);
    expect(v).toBeCloseTo(0.25, 6);
  });

  it("finds nothing on a ray that points up", () => {
    const up = invert(
      multiply(down, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]),
    );
    expect(
      pick(
        up ?? [],
        grid(8, 8, () => 1000),
        0,
        0,
      ),
    ).toBeNull();
  });

  it("finds nothing beside the block", () => {
    expect(
      pick(
        inverse,
        grid(8, 8, () => 1000),
        1.5,
        0,
      ),
    ).toBeNull();
  });
});
