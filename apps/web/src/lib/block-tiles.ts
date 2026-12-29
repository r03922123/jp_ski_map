import { addProtocol } from "maplibre-gl";
import { groundOf, groundTile, TILE } from "@/lib/block";

/** The part of a picture's width over which it fades out at each side. */
const FADE = 0.12;
/** Half the picture's size is as fine as the flat map shows it, in a quarter of the memory. */
const SMALLER = 0.5;

/** Without it each block would lie on the street map as a card with four corners. */
async function softEdged(picture: ImageBitmap): Promise<ImageBitmap> {
  const canvas = document.createElement("canvas");
  const [w, h] = [picture.width, picture.height].map((n) =>
    Math.round(n * SMALLER),
  );
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return picture;
  ctx.drawImage(picture, 0, 0, w, h);
  picture.close();
  ctx.globalCompositeOperation = "destination-in";
  for (const [x, y] of [
    [w, 0],
    [0, h],
  ]) {
    const fade = ctx.createLinearGradient(0, 0, x, y);
    const part = x ? FADE : (FADE * w) / h;
    fade.addColorStop(0, "transparent");
    fade.addColorStop(part, "black");
    fade.addColorStop(1 - part, "black");
    fade.addColorStop(1, "transparent");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);
  }
  return createImageBitmap(canvas);
}

/**
 * The map's `ground://<resort>/{z}/{x}/{y}` tiles (block.ts `groundTiles`). Apart from the rest,
 * so that the parchment page doesn't load MapLibre.
 */
export function addGround(): void {
  addProtocol("relief", async ({ url }, { signal }) => {
    const file = await fetch(url.slice("relief://".length), { signal });
    if (!file.ok) throw new Error(`no relief: ${file.status}`);
    const picture = await createImageBitmap(await file.blob());
    return { data: await softEdged(picture) };
  });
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
