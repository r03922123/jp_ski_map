import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { GPU, tableSeen } from "./table-state";

/**
 * The Hakuba table (SPEC-hakuba-table): its modes, camera, projections and frame guard.
 * How it looks is in table-look.spec.ts.
 */
type DevMap = {
  getPitch(): number;
  getZoom(): number;
  getTerrain(): object | null;
  on(event: "render", done: () => void): void;
};
const cam = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
    return {
      pitch: map.getPitch(),
      zoom: map.getZoom(),
      terrain: map.getTerrain() !== null,
    };
  });
const main = (page: Page) => page.locator("main");
const open = async (page: Page, url = "/") => {
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
};
const phone = { viewport: { width: 390, height: 844 } };
const switchView = (page: Page) => page.locator("[data-view-switch]");

test.describe.configure({ timeout: 120_000 });
test.use(GPU);

test.describe("on a device that keeps up", () => {
  test.use({
    ...phone,
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full")),
  });

  test("planning is on the table, and picking a resort to go to opens the field map", async ({
    page,
  }) => {
    await open(page);
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);

    await page.locator("[data-resort-marker='happo-one']").click();
    const card = page.locator("[data-map-card]");
    await expect(card).toBeVisible();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");

    await card.getByRole("button", { name: "Go here" }).click();
    await expect(main(page)).toHaveAttribute("data-map-view", "field");
    await expect(page).toHaveURL(/resort=happo-one/);
    await expect(page).not.toHaveURL(/view=/);

    // back by hand, which the link keeps
    await switchView(page).click();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page).toHaveURL(/view=table/);
    await page.reload();
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 60_000,
    });
    // still so once the linked resort has loaded, and the map is stood up for it
    await expect(
      page.locator("[data-resort-marker='happo-one'][aria-pressed=true]"),
    ).toBeVisible();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page).toHaveURL(/view=table/);
    if (!process.env.E2E_PROD)
      await expect.poll(async () => (await cam(page)).pitch).toBeCloseTo(60, 0);
  });

  test("a shared link opens in its mode", async ({ page }) => {
    await open(page, "/?view=field");
    await expect(main(page)).toHaveAttribute("data-map-view", "field");
    await switchView(page).click();
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
    await expect(page).not.toHaveURL(/view=/);
  });

  test("a resort's card flies there, and closing it shows the valley again", async ({
    page,
  }) => {
    devOnly("reads the camera through window.__hakubaMap");
    await open(page);
    await expect.poll(async () => (await cam(page)).pitch).toBeCloseTo(60, 0);
    const valley = (await cam(page)).zoom;
    await page.locator("[data-resort-marker='happo-one']").click();
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeGreaterThan(valley + 1.5);
    await page
      .locator("[data-map-card]")
      .getByRole("button", { name: /close/i })
      .first()
      .click();
    await expect
      .poll(async () => (await cam(page)).zoom)
      .toBeCloseTo(valley, 1);
  });

  test("every label is whole: none under another or a button", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator("[data-snow-badge]").first()).toBeVisible();
    const overlaps = () =>
      page.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll(
            "[data-resort-marker], [data-map-controls] > *, .maplibregl-ctrl-group",
          ),
        ].map((el) => el.getBoundingClientRect());
        const hits: number[][] = [];
        for (let a = 0; a < boxes.length; a++)
          for (let b = a + 1; b < boxes.length; b++)
            if (
              boxes[a].left < boxes[b].right - 1 &&
              boxes[a].right > boxes[b].left + 1 &&
              boxes[a].top < boxes[b].bottom - 1 &&
              boxes[a].bottom > boxes[b].top + 1
            )
              hits.push([a, b]);
        return hits;
      });
    await expect.poll(overlaps, { timeout: 15_000 }).toEqual([]);
  });

  test("a still table is not drawn again", async ({ page }) => {
    devOnly("counts frames through window.__hakubaMap");
    await open(page);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2_000);
    const frames = await page.evaluate(async () => {
      const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
      let n = 0;
      map.on("render", () => n++);
      await new Promise((done) => setTimeout(done, 3_000));
      return n;
    });
    expect(frames).toBeLessThanOrEqual(2);
  });

  test("one projection at a time, with its source in a card", async ({
    page,
  }) => {
    await open(page);
    const pick = async (id: string) => {
      await page.getByRole("button", { name: "Map layers" }).click();
      await page.locator(`button[data-projection=${id}]`).click();
    };
    const legend = page.locator("[data-projection-legend]");
    await pick("snow");
    await expect(legend).toHaveAttribute("data-projection-legend", "snow");
    await expect(legend).toContainText(/Model estimate/);
    await expect(page.locator("[data-projected=snow]")).toHaveCount(10);
    for (const text of await page
      .locator("[data-projected=snow]")
      .allInnerTexts())
      expect(text).toMatch(/^(\d+ cm|—)$/);

    // the bus lines hide the depths, not what is projected
    const snow = page.locator("[data-projected=snow]");
    const before = await snow.allInnerTexts();
    await page.getByRole("button", { name: "Map layers" }).click();
    await page.getByRole("button", { name: "Bus lines" }).click();
    expect(await snow.allInnerTexts()).toEqual(before);
    await page.getByRole("button", { name: "Bus lines" }).click();
    await page.getByRole("button", { name: "Map layers" }).click();

    // a card stands where the legend was: no estimate is left without its name
    await page.locator("[data-resort-marker='happo-one']").click();
    await expect(page.locator("[data-map-card]")).toBeVisible();
    await expect(snow).toHaveCount(0);
    await page
      .locator("[data-map-card]")
      .getByRole("button", { name: /close/i })
      .first()
      .click();
    await expect(snow).toHaveCount(10);

    await pick("lifts");
    await expect(legend).toHaveCount(1);
    await expect(legend).toHaveAttribute("data-projection-legend", "lifts");
    for (const text of await page
      .locator("[data-projected=lifts]")
      .allInnerTexts())
      expect(text).toMatch(/^(\d+\/\d+|—)$/);

    await pick("buses");
    await expect(page.locator("canvas[data-bus-pulses]")).toBeAttached();
    await expect(legend).toContainText("not where a bus is now");

    await pick("sun");
    const sun = legend.locator("[data-sun-position]");
    await expect(sun).toBeVisible();
    // the API's own angle for that hour, rounded
    const response = await page.request.get("/api/snow/ski-days");
    const happo = (await response.json()).find(
      (d: { resortId: string }) => d.resortId === "happo-one",
    );
    const i = happo.hours.findIndex(
      (h: { sun: { altitudeDeg: number } }) => h.sun.altitudeDeg > 10,
    );
    await legend.getByRole("slider").fill(String(i));
    await expect(sun).toContainText(
      `Sun ${Math.round(happo.hours[i].sun.altitudeDeg)}° up`,
    );
    await legend.getByRole("button", { name: "Turn this layer off" }).click();
    await expect(legend).toHaveCount(0);
  });
});

test.describe("a device nobody has judged yet", () => {
  test.use({
    ...phone,
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, null, false)),
  });

  test("keeps the table when its frames are quick", async ({ page }) => {
    devOnly("reads the camera through window.__hakubaMap");
    await open(page);
    // the entry, a flight to a resort and the way back: three moves the guard times
    await expect.poll(async () => (await cam(page)).pitch).toBeCloseTo(60, 0);
    await page.locator("[data-resort-marker='happo-one']").click();
    await expect.poll(async () => (await cam(page)).zoom).toBeGreaterThan(11);
    await page
      .locator("[data-map-card]")
      .getByRole("button", { name: /close/i })
      .first()
      .click();
    await expect.poll(async () => (await cam(page)).zoom).toBeLessThan(10);
    await expect(main(page)).toHaveAttribute("data-table-look", "auto");
    await expect(main(page)).toHaveAttribute("data-map-view", "table");
  });
});

test.describe("on a computer", () => {
  test.use({
    viewport: { width: 1280, height: 800 },
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full")),
  });

  test("the panel is a small card on the table, all of it a click away", async ({
    page,
  }) => {
    await open(page);
    const panel = page.locator("[data-sheet]");
    const height = async () => (await panel.boundingBox())?.height ?? 0;
    await expect.poll(height).toBeLessThan(260);
    await expect(page.locator("[data-departure-mins]").first()).toBeVisible();
    await page.getByRole("button", { name: "Show all of today" }).click();
    await expect.poll(height).toBeGreaterThan(500);
    await page.getByRole("button", { name: "Show less" }).click();
    await expect.poll(height).toBeLessThan(260);
    // the field map has the whole panel
    await switchView(page).click();
    await expect.poll(height).toBeGreaterThan(500);
  });
});

test.describe("the first visit", () => {
  test.use({
    ...phone,
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full", false)),
  });

  test("comes down from above to the valley once, not again on a return", async ({
    page,
  }) => {
    devOnly("reads the camera through window.__hakubaMap");
    const pitchAtLoad = () =>
      page.evaluate(() =>
        (window as unknown as { __hakubaMap: DevMap }).__hakubaMap.getPitch(),
      );
    await open(page);
    expect(await pitchAtLoad()).toBeLessThan(55);
    await expect.poll(pitchAtLoad).toBeCloseTo(60, 0);
    await page.reload();
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 60_000,
    });
    expect(await pitchAtLoad()).toBeCloseTo(60, 0);
  });

  test.describe("with reduced motion", () => {
    test.use({ contextOptions: { reducedMotion: "reduce" } });
    test("starts on the valley itself", async ({ page }) => {
      devOnly("reads the camera through window.__hakubaMap");
      await open(page);
      expect((await cam(page)).pitch).toBeCloseTo(60, 0);
    });
  });
});
