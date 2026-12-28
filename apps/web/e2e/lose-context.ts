import { expect, type Page, test } from "@playwright/test";
import { open, settled } from "./fixed-day";

/**
 * The system takes the map's graphics away and gives them back (issue #312, U5), as
 * WEBGL_lose_context plays it. A real GPU's reset is not covered.
 */
type DevMap = {
  getCanvas(): HTMLCanvasElement;
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  getBearing(): number;
  getPitch(): number;
  jumpTo(to: object): void;
};
type DevWindow = { __hakubaMap: DevMap; __lostMap?: DevMap };

const camera = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as DevWindow).__hakubaMap;
    const { lng, lat } = map.getCenter();
    return [lng, lat, map.getZoom(), map.getBearing(), map.getPitch()];
  });

export async function loseContext(page: Page) {
  await page.evaluate(async () => {
    const w = window as unknown as DevWindow;
    w.__lostMap = w.__hakubaMap;
    const lose = w.__hakubaMap
      .getCanvas()
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    if (!lose) throw new Error("no WEBGL_lose_context");
    const lost = new Promise((done) =>
      w.__hakubaMap
        .getCanvas()
        .addEventListener("webglcontextlost", done, { once: true }),
    );
    lose.loseContext();
    await lost; // a restore before it is an error, and none comes
    await new Promise((done) => setTimeout(done, 300));
    lose.restoreContext();
  });
}

export async function newMap(page: Page) {
  // a new map says so once it has loaded; without a GPU a picture taken meanwhile holds it up
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const w = window as unknown as DevWindow;
          return w.__hakubaMap !== w.__lostMap;
        }),
      { timeout: 60_000, intervals: [1_000] },
    )
    .toBe(true);
}

/** How far two pictures are apart: the mean over all pixels and colours, 0 to 255. */
const apart = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async ([a, b]) => {
      const pixels = async (png: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      };
      const [p, q] = [await pixels(a), await pixels(b)];
      let sum = 0;
      for (let i = 0; i < p.length; i++) sum += Math.abs(p[i] - q[i]);
      return sum / p.length;
    },
    [a.toString("base64"), b.toString("base64")],
  );

/** The table is the same picture from the same place after it. */
export async function survivesTheLoss(page: Page) {
  test.setTimeout(240_000); // two maps, each drawn on the CPU in CI
  await open(page);
  // the map can load flat and take the table's view a second or two later: that move, coming
  // after the picture below, would read as a camera that was lost
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          (window as unknown as DevWindow).__hakubaMap.getPitch(),
        ),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  // the ground alone: the light has a way back of its own, and the credits fold after 5 s
  await page.addStyleTag({
    content:
      "[data-table-light], .maplibregl-marker, .maplibregl-control-container, main > :not(.maplibregl-map, :has(.maplibregl-map)) { visibility: hidden !important }",
  });
  // where a hand left it, not where the page opens
  await page.evaluate(() => {
    const map = (window as unknown as DevWindow).__hakubaMap;
    map.jumpTo({ zoom: map.getZoom() + 0.4, bearing: map.getBearing() + 12 });
  });
  await settled(page);
  const [stood, before] = [await camera(page), await page.screenshot()];

  await loseContext(page);
  await newMap(page);
  await settled(page);
  const after = await page.screenshot();
  for (const [i, value] of (await camera(page)).entries())
    expect(value).toBeCloseTo(stood[i], 2);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("hakuba:context-losses") ?? "null"),
    ),
  ).toMatchObject({ lost: 1, restored: 1, lastOnTable: true });
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);

  // off the map first: drawn on the CPU, it left the comparison no time in CI
  await page.goto("about:blank");
  // 0 to 3 for the same ground, 56 to 68 for the smeared one it used to be
  expect(await apart(page, before, after)).toBeLessThan(8);
}
