import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { open } from "./fixed-day";
import { GPU, tableSeen } from "./table-state";

/** The light over the table (SPEC-hakuba-table T6), drawn by the Mac's GPU. */
test.skip(process.platform !== "darwin", "needs the Mac's graphics");
test.use({
  ...GPU,
  viewport: { width: 1000, height: 640 },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

type DevMap = { on(name: string, then: () => void): void };
const light = (page: Page) => page.locator("canvas[data-table-light]");
const lit = (page: Page) =>
  expect(light(page)).toHaveAttribute("data-lit", "all", { timeout: 20_000 });
/** A piece of the table with neither a label nor a card on it. */
const look = (page: Page) =>
  page.screenshot({ clip: { x: 420, y: 380, width: 300, height: 160 } });

test("it moves while the terrain under it is not drawn again", async ({
  page,
}) => {
  devOnly("counts frames through window.__hakubaMap");
  await open(page);
  await lit(page);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1_500);
  const frames = page.evaluate(async () => {
    const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
    let n = 0;
    map.on("render", () => n++);
    await new Promise((done) => setTimeout(done, 3_000));
    return n;
  });
  const before = await look(page);
  await page.waitForTimeout(1_000);
  expect(before.equals(await look(page))).toBe(false);
  expect(await frames).toBeLessThanOrEqual(2);
});

test("left alone it comes to rest, and a touch wakes it", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await lit(page);
  await page.waitForTimeout(35_000);
  const resting = await look(page);
  await page.waitForTimeout(1_000);
  expect(resting.equals(await look(page))).toBe(true);
  await page.mouse.move(560, 460);
  await page.waitForTimeout(500);
  expect(resting.equals(await look(page))).toBe(false);
});

test("it leaves with the table", async ({ page }) => {
  await open(page);
  await lit(page);
  await page.getByRole("button", { name: "Flat field map" }).click();
  await expect(light(page)).toHaveCount(0);
});

test("it comes back when the system took its graphics away", async ({
  page,
}) => {
  await open(page);
  await lit(page);
  await light(page).evaluate(async (canvas) => {
    const lose = (canvas as HTMLCanvasElement)
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    lose?.loseContext();
    await new Promise((done) => setTimeout(done, 300));
    canvas.setAttribute("data-lost", "");
    lose?.restoreContext();
  });
  await expect(page.locator("canvas[data-lost]")).toHaveCount(0);
  await lit(page);
});

test("it finds the camera again after the map lost its graphics", async ({
  page,
}) => {
  devOnly("loses the map's graphics through window.__hakubaMap");
  await open(page);
  await lit(page);
  const has = await page.evaluate(async () => {
    const map = (
      window as unknown as {
        __hakubaMap: {
          getCanvas(): HTMLCanvasElement;
          getLayer(id: string): unknown;
        };
      }
    ).__hakubaMap;
    const lose = map
      .getCanvas()
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    lose?.loseContext();
    await new Promise((done) => setTimeout(done, 300));
    lose?.restoreContext();
    await new Promise((done) => setTimeout(done, 1_500));
    return map.getLayer("table-light-probe") !== undefined;
  });
  expect(has).toBe(true);
});

test.describe("reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("a still light: nothing moves, nothing follows the pointer", async ({
    page,
  }) => {
    await open(page);
    await lit(page);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1_000);
    const before = await look(page);
    await page.mouse.move(560, 460);
    await page.waitForTimeout(700);
    expect(before.equals(await look(page))).toBe(true);
  });
});
