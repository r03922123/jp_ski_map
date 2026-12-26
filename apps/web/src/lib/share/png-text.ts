import { Children, isValidElement, type ReactNode } from "react";

/**
 * The words on a card, also inside its file: a PNG keeps text in a chunk of its own (iTXt,
 * PNG spec 11.3.3.4). They are read off the drawing's own elements, not written a second
 * time, so the picture and its text can't say different things.
 */
const KEYWORD = "Description";

/** Every text of a tree of plain elements, one line for each element that holds text. */
export function wordsOf(node: ReactNode): string[] {
  if (typeof node === "string" || typeof node === "number") return [`${node}`];
  if (!isValidElement<{ children?: ReactNode }>(node))
    return Array.isArray(node) ? node.flatMap(wordsOf) : [];
  const parts = Children.toArray(node.props.children);
  return parts.every((p) => typeof p === "string" || typeof p === "number")
    ? [parts.join("")].filter(Boolean)
    : parts.flatMap(wordsOf);
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

const HEADER_END = 8 + 25; // the signature, then IHDR, which must be first

export function withText(
  png: Uint8Array,
  text: string,
): Uint8Array<ArrayBuffer> {
  const body = new TextEncoder().encode(
    `iTXt${KEYWORD}\0\0\0en\0${KEYWORD}\0${text}`,
  );
  const out = new Uint8Array(png.length + body.length + 8);
  const view = new DataView(out.buffer);
  out.set(png.subarray(0, HEADER_END));
  view.setUint32(HEADER_END, body.length - 4); // the type is not counted
  out.set(body, HEADER_END + 4);
  view.setUint32(HEADER_END + 4 + body.length, crc32(body));
  out.set(png.subarray(HEADER_END), HEADER_END + 8 + body.length);
  return out;
}

/** The text a card was drawn with; null for a PNG without one. */
export function readText(png: Uint8Array): string | null {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const decode = (from: number, to: number) =>
    new TextDecoder().decode(png.subarray(from, to));
  for (let at = 8; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    const end = at + 8 + length;
    if (decode(at + 4, at + 8) === "iTXt")
      return (
        decode(at + 8, end)
          .split("\0")
          .at(-1) ?? null
      );
    at = end + 4;
  }
  return null;
}
