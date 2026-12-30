/** Writes the vector tiles that lib/vector-tile.ts reads: no test asks a live map. */
export type Shape = {
  layer: string;
  /** 1 points, 2 lines, 3 areas */
  kind: 1 | 2 | 3;
  tags: Record<string, string | number>;
  parts: [number, number][][];
};

const varint = (n: number): number[] =>
  n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))];
const bytes = (field: number, body: number[]) => [
  ...varint(field * 8 + 2),
  ...varint(body.length),
  ...body,
];
const text = (field: number, s: string) =>
  bytes(field, [...new TextEncoder().encode(s)]);
const zigzag = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n);

function geometry({ kind, parts }: Shape): number[] {
  let [x, y] = [0, 0];
  const out: number[] = [];
  for (const part of parts) {
    part.forEach(([px, py], i) => {
      if (i === 0) out.push(1 + 8);
      if (i === 1) out.push(2 + 8 * (part.length - 1));
      out.push(zigzag(px - x), zigzag(py - y));
      [x, y] = [px, py];
    });
    if (kind === 3) out.push(7 + 8);
  }
  return out.flatMap(varint);
}

export function vectorTile(shapes: Shape[]): Uint8Array {
  const layers = Map.groupBy(shapes, (s) => s.layer);
  return Uint8Array.from(
    [...layers].flatMap(([name, own]) => {
      const pairs = own.flatMap((s) => Object.entries(s.tags));
      let n = 0;
      const features = own.flatMap((s) => {
        const tags = Object.keys(s.tags).flatMap(() => [n, n++]);
        return bytes(2, [
          ...bytes(2, tags.flatMap(varint)),
          ...varint(3 * 8),
          s.kind,
          ...bytes(4, geometry(s)),
        ]);
      });
      return bytes(3, [
        ...text(1, name),
        ...features,
        ...pairs.flatMap(([k]) => text(3, k)),
        ...pairs.flatMap(([, v]) =>
          bytes(
            4,
            typeof v === "string"
              ? text(1, v)
              : [...varint(4 * 8), ...varint(v)],
          ),
        ),
        ...varint(5 * 8),
        ...varint(4096),
      ]);
    }),
  );
}
