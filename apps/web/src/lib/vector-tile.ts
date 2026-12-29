/**
 * Reads Mapbox vector tiles (the format of the map's own tiles), for a page that draws their
 * shapes itself, without MapLibre. Points are tile units, `extent` of them to a side.
 */
export type TileFeature = {
  tags: Record<string, string | number | boolean>;
  kind: "point" | "line" | "area";
  /** a line's or a ring's points; for points, one list of them */
  parts: [number, number][][];
};
export type TileLayer = { extent: number; features: TileFeature[] };

const KINDS = [null, "point", "line", "area"] as const;
const utf8 = new TextDecoder();

class Reader {
  private at = 0;
  constructor(private readonly bytes: Uint8Array) {}

  varint(): number {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (this.at >= this.bytes.length) throw new Error("a cut vector tile");
      const byte = this.bytes[this.at++];
      value += (byte & 127) * scale; // ids go past 32 bits, so no shifts
      if (byte < 128) return value;
      scale *= 128;
    }
  }

  private take(n: number): Uint8Array {
    const from = this.at;
    this.at += n;
    if (this.at > this.bytes.length) throw new Error("a cut vector tile");
    return this.bytes.subarray(from, this.at);
  }

  /** Each field's number, and its value: a number, or its bytes. */
  *fields(): Generator<[number, number | Uint8Array]> {
    while (this.at < this.bytes.length) {
      const key = this.varint();
      const wire = key & 7;
      const value =
        wire === 0
          ? this.varint()
          : this.take(wire === 2 ? this.varint() : wire === 5 ? 4 : 8);
      yield [key >>> 3, value];
    }
  }

  *numbers(): Generator<number> {
    while (this.at < this.bytes.length) yield this.varint();
  }
}

const bytes = (v: number | Uint8Array) =>
  typeof v === "number" ? new Uint8Array() : v;
const signed = (v: number) => (v % 2 ? -(v + 1) / 2 : v / 2);

function tagOf(message: Uint8Array): string | number | boolean {
  for (const [field, v] of new Reader(message).fields()) {
    if (field === 1) return utf8.decode(bytes(v));
    if (field === 2 || field === 3) {
      const b = bytes(v);
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return field === 2 ? view.getFloat32(0, true) : view.getFloat64(0, true);
    }
    if (field === 6) return signed(v as number);
    if (field === 7) return v !== 0;
    return v as number;
  }
  return "";
}

function partsOf(geometry: Uint8Array, kind: TileFeature["kind"]) {
  const parts: [number, number][][] = [];
  const n = [...new Reader(geometry).numbers()];
  let [x, y] = [0, 0];
  for (let i = 0; i < n.length; ) {
    const command = n[i] & 7;
    const times = n[i++] >> 3;
    if (command === 7) {
      const ring = parts.at(-1);
      if (ring?.length) ring.push(ring[0]);
      continue;
    }
    if (i + 2 * times > n.length) throw new Error("a cut vector tile");
    for (let k = 0; k < times; k++) {
      x += signed(n[i++]);
      y += signed(n[i++]);
      if (command === 1 && (kind !== "point" || parts.length === 0))
        parts.push([]);
      parts.at(-1)?.push([x, y]);
    }
  }
  return parts;
}

/** The layers asked for; one the tile hasn't got is missing. */
export function readTile(
  tile: Uint8Array,
  wanted: readonly string[],
): Map<string, TileLayer> {
  const layers = new Map<string, TileLayer>();
  for (const [field, body] of new Reader(tile).fields()) {
    if (field !== 3) continue;
    let name = "";
    let extent = 4096;
    const keys: string[] = [];
    const values: Uint8Array[] = [];
    const raw: Uint8Array[] = [];
    for (const [f, v] of new Reader(bytes(body)).fields()) {
      if (f === 1) name = utf8.decode(bytes(v));
      else if (f === 2) raw.push(bytes(v));
      else if (f === 3) keys.push(utf8.decode(bytes(v)));
      else if (f === 4) values.push(bytes(v));
      else if (f === 5) extent = v as number;
    }
    if (!wanted.includes(name)) continue;
    const features = raw.flatMap((message): TileFeature[] => {
      let tagged: number[] = [];
      let kind: TileFeature["kind"] | null = null;
      let geometry = new Uint8Array();
      for (const [f, v] of new Reader(message).fields()) {
        if (f === 2) tagged = [...new Reader(bytes(v)).numbers()];
        else if (f === 3) kind = KINDS[v as number] ?? null;
        else if (f === 4) geometry = Uint8Array.from(bytes(v));
      }
      if (!kind) return [];
      const tags: TileFeature["tags"] = {};
      for (let i = 0; i + 1 < tagged.length; i += 2)
        tags[keys[tagged[i]]] = tagOf(values[tagged[i + 1]]);
      return [{ tags, kind, parts: partsOf(geometry, kind) }];
    });
    layers.set(name, { extent, features });
  }
  return layers;
}
