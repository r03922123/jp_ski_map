import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { GPU, tableSeen } from "./table-state";

/**
 * Out of a route, the camera goes back to the whole valley (physical tests, 2026-12-23): by
 * the Table button and by removing the destination. And Go here with no start asks for one.
 */
type DevMap = { getZoom(): number; isMoving(): boolean };
const camera = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __hakubaMap: DevMap }).__hakubaMap;
    return { zoom: map.getZoom(), moving: map.isMoving() };
  });
const loaded = (page: Page) =>
  expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
const main = (page: Page) => page.locator("main");
const TRIP = "/?from=36.69736,137.85393&mode=walk&resort=happo-one";

test.describe.configure({ timeout: 120_000 });
test.use({
  ...GPU,
  contextOptions: { reducedMotion: "reduce" },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

for (const [name, viewport] of Object.entries({
  phone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 900 },
})) {
  test.describe(name, () => {
    test.use({ viewport });

    test("Table and Remove destination both show the whole valley", async ({
      page,
    }) => {
      devOnly("reads the map's camera");
      await page.goto(TRIP);
      await loaded(page);
      const route = { timeout: 30_000 };
      // close in on the route
      await expect
        .poll(async () => (await camera(page)).zoom, route)
        .toBeGreaterThan(12.5);
      const close = page.locator("[data-view-switch]");
      await close.click();
      await expect(main(page)).toHaveAttribute("data-map-view", "table");
      await expect
        .poll(async () => (await camera(page)).zoom, route)
        .toBeLessThan(11);

      await close.click();
      await expect
        .poll(async () => (await camera(page)).zoom, route)
        .toBeGreaterThan(12.5);
      await page.getByRole("button", { name: "Remove destination" }).click();
      await expect(main(page)).toHaveAttribute("data-map-view", "table");
      await expect
        .poll(async () => (await camera(page)).zoom, route)
        .toBeLessThan(11);
    });

    // Two tests: without a GPU each load of the table takes up to 40 s of a test's two minutes
    test("Go here with nothing to start from offers the user's location", async ({
      page,
    }) => {
      await page.goto("/?area=happo-one");
      await loaded(page);
      const card = page.locator("[data-map-card]");
      await card.getByRole("button", { name: "Go here" }).click();
      const from = page.getByRole("combobox", { name: /^From/ });
      await expect(from).toHaveValue("");
      const offers = page.locator("[data-start-offers]");
      await expect(
        offers.getByRole("button", { name: "Use my location" }),
      ).toBeInViewport();
    });

    test("Go here starts from My hotel once it is set", async ({ page }) => {
      await page.goto("/?area=iwatake");
      await loaded(page);
      const card = page.locator("[data-map-card]");
      if (name === "phone")
        await card.getByRole("button", { name: "Full report" }).click();
      await card.getByRole("button", { name: "Set as My hotel" }).click();
      await page.goto("/?area=happo-one");
      await loaded(page);
      await card.getByRole("button", { name: "Go here" }).click();
      await expect(page.getByRole("combobox", { name: /^From/ })).toHaveValue(
        /^My hotel · .*Iwatake/,
      );
      await expect(page.locator("[data-start-offers]")).toHaveCount(0);
    });
  });
}
