import type { Bbox } from "@/lib/api";
import { type Block, boundsOf } from "@/lib/block";

/** From here the slopes are shaded; before it a block is a few pixels. */
export const RELIEF_ZOOM = 11;
/** Each is a picture of a megabyte or less in the graphics memory of a phone. */
const MOST_BLOCKS = 20;
/** Hakuba's own shading (style.json `shade-far`): a block inside it would lie there twice. */
const HAKUBA_SHADE = [137.3731, 36.386, 138.3397, 36.9498] as const;

/** The blocks whose slopes a view shades, the nearest to its middle first. */
export function blocksIn(
  blocks: Iterable<Block>,
  view: { bbox: Bbox; zoom: number } | null,
): Block[] {
  if (!view || view.zoom < RELIEF_ZOOM) return [];
  const { south, west, north, east } = view.bbox;
  const [lng, lat] = [(west + east) / 2, (south + north) / 2];
  const [hw, hs, he, hn] = HAKUBA_SHADE;
  return [...blocks]
    .flatMap((block) => {
      const [w, s, e, n] = boundsOf(block);
      const seen = s < north && n > south && w < east && e > west;
      const shaded = w > hw && s > hs && e < he && n < hn;
      return seen && !shaded
        ? [{ block, far: Math.hypot((w + e) / 2 - lng, (s + n) / 2 - lat) }]
        : [];
    })
    .sort((a, b) => a.far - b.far)
    .slice(0, MOST_BLOCKS)
    .map(({ block }) => block);
}
