import { addProtocol } from "maplibre-gl";
import { groundOf, groundTile, TILE } from "@/lib/block";

/**
 * The map's `ground://<resort>/{z}/{x}/{y}` tiles (block.ts `groundTiles`). Apart from the rest,
 * so that the parchment page doesn't load MapLibre.
 */
export function addGround(): void {
  addProtocol("ground", async ({ url }) => {
    const [, id, z, x, y] =
      /^ground:\/\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url) ?? [];
    if (!id) throw new Error(`not a ground address: ${url}`);
    const pixels = groundTile(await groundOf(id), +z, +x, +y);
    return {
      data: await createImageBitmap(new ImageData(pixels, TILE, TILE), {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none",
      }),
    };
  });
}
