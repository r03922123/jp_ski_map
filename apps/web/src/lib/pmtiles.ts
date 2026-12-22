import { addProtocol } from "maplibre-gl";

/**
 * Reads our own PMTiles files (pipeline/src/hakuba_pipeline/terrain.py): version 3, one
 * uncompressed directory, WebP tiles. Only the parts a view needs are fetched; public/sw.js
 * answers the same requests from the saved file offline.
 * Format: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
 */
type Entry = { id: number; offset: number; length: number };
type Archive = { dataAt: number; entries: Entry[] };

const HEADER_BYTES = 127;
/** The format keeps the header and the first directory inside this. */
const FIRST_READ = 16_384;

/** A tile's place on the Hilbert curve, after all tiles of the lower zooms. */
export function tileId(z: number, x: number, y: number): number {
  let id = (4 ** z - 1) / 3;
  let [tx, ty] = [x, y];
  for (let s = 2 ** z / 2; s >= 1; s /= 2) {
    const rx = (tx & s) > 0 ? 1 : 0;
    const ry = (ty & s) > 0 ? 1 : 0;
    id += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx) {
        tx = s - 1 - (tx & (s - 1));
        ty = s - 1 - (ty & (s - 1));
      }
      [tx, ty] = [ty, tx];
    }
  }
  return id;
}

export function readArchive(head: ArrayBuffer): Archive {
  const view = new DataView(head);
  const magic = String.fromCharCode(...new Uint8Array(head, 0, 7));
  if (magic !== "PMTiles" || view.getUint8(7) !== 3)
    throw new Error("not a PMTiles 3 file");
  const u64 = (at: number) => Number(view.getBigUint64(at, true));
  if (view.getUint8(97) !== 1) throw new Error("compressed directory");
  const bytes = new Uint8Array(head, u64(8), u64(16));
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let shift = 1; ; shift *= 128) {
      const b = bytes[at++];
      value += (b & 127) * shift;
      if (b < 128) return value;
    }
  };
  const count = varint();
  const column = () => Array.from({ length: count }, varint);
  const [deltas, , lengths, offsets] = [column(), column(), column(), column()];
  const entries: Entry[] = [];
  let id = 0;
  for (let i = 0; i < count; i++) {
    id += deltas[i];
    const before = entries[i - 1];
    entries.push({
      id,
      length: lengths[i],
      // 0: right behind the one before
      offset:
        offsets[i] === 0 && before
          ? before.offset + before.length
          : offsets[i] - 1,
    });
  }
  return { dataAt: u64(56), entries };
}

export function findTile(entries: Entry[], id: number): Entry | null {
  let [lo, hi] = [0, entries.length - 1];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].id === id) return entries[mid];
    if (entries[mid].id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

async function part(
  url: string,
  start: number,
  length: number,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const read = async (cache?: RequestCache) => {
    const r = await fetch(url, {
      headers: { Range: `bytes=${start}-${start + length - 1}` },
      signal,
      ...(cache && { cache }),
    });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const body = await r.arrayBuffer();
    // a server that ignores Range sends the whole file
    if (r.status !== 206) return body.slice(start, start + length);
    const total = Number(r.headers.get("Content-Range")?.split("/")[1]);
    const due = total ? Math.min(length, total - start) : length;
    return body.byteLength === due ? body : null;
  };
  // seen in Chrome: a 206 with only the end of the range, which no image decodes from
  const body = (await read()) ?? (await read("reload"));
  if (!body) throw new Error(`${url}: part of ${start}+${length} only`);
  return body;
}

const archives = new Map<string, Promise<Archive>>();

function archive(url: string): Promise<Archive> {
  let found = archives.get(url);
  if (!found) {
    found = part(url, 0, FIRST_READ).then(readArchive);
    // a failure is not kept: the next tile asks again
    found.catch(() => archives.delete(url));
    archives.set(url, found);
  }
  return found;
}

/** `pmtiles://<path of the file>/{z}/{x}/{y}` in a style's tile addresses. */
export async function loadTile(
  address: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const [, url, z, x, y] =
    /^pmtiles:\/\/(.+)\/(\d+)\/(\d+)\/(\d+)$/.exec(address) ?? [];
  if (!url) throw new Error(`not a PMTiles address: ${address}`);
  const { dataAt, entries } = await archive(url);
  const tile = findTile(entries, tileId(Number(z), Number(x), Number(y)));
  // as a server would say it: MapLibre then draws the tile above, and logs nothing
  if (!tile)
    throw Object.assign(new Error(`no tile ${z}/${x}/${y} in ${url}`), {
      status: 404,
    });
  return part(url, dataAt + tile.offset, tile.length, signal);
}

export function addPmtiles(): void {
  addProtocol("pmtiles", async ({ url }, { signal }) => ({
    data: await loadTile(url, signal),
  }));
}
