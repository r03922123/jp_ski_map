import { expect, type Page, test } from "@playwright/test";
import { open, settled } from "./fixed-day";
import { GPU, tableLit, tableSeen } from "./table-state";

/** The valley this hour on the table (SPEC-hakuba-table T7), drawn by the Mac's GPU. */
test.skip(process.platform !== "darwin", "needs the Mac's graphics");
test.use({
  ...GPU,
  viewport: { width: 1280, height: 800 },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

const main = (page: Page) => page.locator("main");
const drag = async (page: Page) => {
  await page.mouse.move(800, 600);
  await page.mouse.down();
  await page.mouse.move(860, 610, { steps: 6 });
  await page.mouse.up();
};
/** How bright each cell of a grid over the model is, 0 to 255. */
const grid = async (page: Page) => {
  const shot = await page.screenshot({
    clip: { x: 440, y: 180, width: 640, height: 360 },
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(32, 18);
    const g = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    g.imageSmoothingQuality = "high";
    g.drawImage(image, 0, 0, 32, 18);
    const px = g.getImageData(0, 0, 32, 18).data;
    return Array.from({ length: 32 * 18 }, (_, i) => px[i * 4 + 1]);
  }, shot.toString("base64"));
};
const apart = (a: number[], b: number[]) =>
  a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length;

test("a hand on the model folds the panels away; the button brings them back", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  const search = page.getByRole("button", { name: "Plan route" });
  await page.getByRole("button", { name: "Search · Today" }).click();
  await expect(search).toBeInViewport();
  await drag(page);
  await expect(main(page)).toHaveAttribute("data-immersed", "true");
  await expect(search).not.toBeInViewport();
  await page.getByRole("button", { name: "Search · Today" }).click();
  await expect(search).toBeInViewport();
  await expect(main(page)).not.toHaveAttribute("data-immersed");
});

test("the line has the valley's numbers, and each opens its projection", async ({
  page,
}) => {
  await open(page);
  const line = page.getByRole("region", { name: "The valley now" });
  await expect(line).toContainText("08:30");
  await expect(line).toContainText("snow");
  await expect(line.locator("[data-now=air]")).toHaveAccessibleName(
    "Summit temperatures −11…−2 °, Wind 3 m/s",
  );
  await line.locator("[data-now=air]").click();
  await expect(page.locator("[data-projection-legend]")).toContainText(
    "Weathernews",
  );
});

test("a resort picked with the panels away fills the map beside its card", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  await drag(page);
  await page.locator("[data-resort-marker='happo-one']").click();
  await expect(page.locator("[data-map-card]")).toBeVisible();
  await settled(page);
  // its base is at the foot of the picture, the runs above it
  const base = await page
    .locator("[data-resort-marker='happo-one']")
    .boundingBox();
  expect(base?.y).toBeGreaterThan(500);
  expect(base?.y).toBeLessThan(760);
});

test("the folded panel's own button can't be reached by the keyboard", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  await drag(page);
  const toggle = page.getByRole("button", { name: /side panel/ });
  await expect(toggle).toHaveCount(0);
});

test("Escape closes the card first, then brings the panels back", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  await drag(page);
  await page.locator("[data-resort-marker='happo-one']").click();
  await expect(page.locator("[data-map-card]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-map-card]")).toHaveCount(0);
  await expect(main(page)).toHaveAttribute("data-immersed", "true");
  await page.keyboard.press("Escape");
  await expect(main(page)).not.toHaveAttribute("data-immersed");
});

test("Escape closes the layers menu before it brings the panels back", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  await drag(page);
  const layers = page.getByRole("button", { name: "Map layers" });
  await layers.click();
  await expect(layers).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(layers).toHaveAttribute("aria-expanded", "false");
  await expect(layers).toBeFocused();
  await expect(main(page)).toHaveAttribute("data-immersed", "true");
  await page.keyboard.press("Escape");
  await expect(main(page)).not.toHaveAttribute("data-immersed");
});

test("the focus of a panel the wheel folds away goes to its way back", async ({
  page,
}) => {
  await open(page);
  await tableLit(page);
  await page.getByRole("button", { name: "Search · Today" }).click();
  await page.getByRole("button", { name: "Plan route" }).focus();
  await page.mouse.move(800, 600);
  await page.mouse.wheel(0, -120);
  await expect(main(page)).toHaveAttribute("data-immersed", "true");
  await expect(
    page.getByRole("button", { name: "Search · Today" }),
  ).toBeFocused();
});

test("the sun's step wakes the light only for as long as it takes", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page);
  await tableLit(page);
  await page.getByRole("button", { name: "Map layers" }).click();
  await page.getByRole("button", { name: "Sunlight" }).click();
  const hour = page.getByRole("slider");
  await hour.focus();
  const light = page.locator("[data-table-light]");
  await expect(light).toHaveAttribute("data-awake", "false", {
    timeout: 45_000,
  });
  await page.keyboard.press("ArrowRight");
  await expect(light).toHaveAttribute("data-awake", "true");
  // an hour of sun is 10 s at the very most; a hand's wake would last 30 s and more
  await expect(light).toHaveAttribute("data-awake", "false", {
    timeout: 10_000,
  });
});

test("the shadows go over the valley with the hour", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await tableLit(page);
  await page.getByRole("button", { name: "Map layers" }).click();
  await page.getByRole("button", { name: "Sunlight" }).click();
  const hour = page.getByRole("slider");
  const at = async (h: number) => {
    await hour.fill(String(h));
    await page.waitForTimeout(400);
    return grid(page);
  };
  const eight = await at(0);
  const eleven = await at(3);
  expect(apart(eight, await at(0))).toBeLessThan(1);
  expect(apart(eight, eleven)).toBeGreaterThan(4);
});

test("a cold, windy day still fits its plate on every phone", async ({
  page,
}) => {
  await open(page);
  const parts = page.locator("[data-table-now] button > span");
  await expect(parts).toHaveCount(4);
  await parts.nth(0).locator("span").first().evaluate(longest, "−18…−12");
  await parts.nth(1).locator("span").first().evaluate(longest, "12…18");
  for (const width of [320, 360, 390, 402]) {
    await page.setViewportSize({ width, height: 700 });
    const over = await parts.evaluateAll(
      (all) =>
        all.filter((el) => {
          const box = el.closest("[data-table-now]")?.getBoundingClientRect();
          const { left, right } = el.getBoundingClientRect();
          return !box || left < box.left || right > box.right;
        }).length,
    );
    expect(over, `${width} px`).toBe(0);
  }
});

function longest(el: Element, text: string) {
  el.textContent = text;
}
