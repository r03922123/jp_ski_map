import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { findTile, loadTile, readArchive, tileId } from "@/lib/pmtiles";

vi.mock("maplibre-gl", () => ({ addProtocol: vi.fn() }));

// the file the app serves, so the page's reader and the pipeline's writer are checked together
const file = readFileSync("public/map/hakuba-dem-v1.pmtiles");
const slice = (from: number, to: number) =>
  file.buffer.slice(file.byteOffset + from, file.byteOffset + to);
const asked: string[] = [];

/** A server that answers byte ranges, or one that ignores them. */
const serve = (ranges = true) =>
  vi.fn(async (_: string, init: RequestInit) => {
    const range = (init.headers as Record<string, string>).Range;
    asked.push(range);
    const [from, last] = range.slice(6).split("-").map(Number);
    return ranges
      ? new Response(slice(from, last + 1) as ArrayBuffer, { status: 206 })
      : new Response(slice(0, file.length) as ArrayBuffer);
  });
const text = (b: ArrayBuffer, from: number, to: number) =>
  String.fromCharCode(...new Uint8Array(b).slice(from, to));

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal("fetch", serve());
});

it("numbers tiles as the format says", () => {
  expect([
    tileId(0, 0, 0),
    tileId(1, 0, 0),
    tileId(1, 0, 1),
    tileId(1, 1, 1),
    tileId(1, 1, 0),
    tileId(2, 0, 0),
  ]).toEqual([0, 1, 2, 3, 4, 5]);
});

it("finds every tile of the block in the served file, and none outside", () => {
  const { entries } = readArchive(slice(0, 16_384) as ArrayBuffer);
  for (let x = 3614; x <= 3617; x++)
    for (let y = 1596; y <= 1600; y++)
      expect(findTile(entries, tileId(12, x, y))).not.toBeNull();
  expect(findTile(entries, tileId(12, 0, 0))).toBeNull();
});

it.each([true, false])("reads one tile (byte ranges: %s)", async (ranges) => {
  vi.stubGlobal("fetch", serve(ranges));
  const url = `pmtiles:///a-${ranges}.pmtiles/12/3615/1598`;
  const tile = await loadTile(url);
  expect(text(tile, 0, 4)).toBe("RIFF");
  expect(text(tile, 8, 12)).toBe("WEBP");
  // the header once, then only the tiles
  await loadTile(url);
  expect(asked.filter((r) => r === "bytes=0-16383")).toHaveLength(1);
  expect(asked).toHaveLength(3);
});

it("asks for the header again after a failure", async () => {
  const url = "pmtiles:///b.pmtiles/12/3615/1598";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 503 })),
  );
  await expect(loadTile(url)).rejects.toThrow("503");
  vi.stubGlobal("fetch", serve());
  expect((await loadTile(url)).byteLength).toBeGreaterThan(100);
});

it("asks again when only a part of the range came", async () => {
  const whole = serve();
  const fetched = vi.fn(async (url: string, init: RequestInit) => {
    const r = await whole(url, init);
    const short = asked.length === 2; // the first try at the tile
    return short
      ? new Response((await r.arrayBuffer()).slice(-3005), { status: 206 })
      : r;
  });
  vi.stubGlobal("fetch", fetched);
  const tile = await loadTile("pmtiles:///c.pmtiles/12/3615/1598");
  expect(text(tile, 0, 4)).toBe("RIFF");
  expect(fetched.mock.calls.at(-1)?.[1].cache).toBe("reload");
});
