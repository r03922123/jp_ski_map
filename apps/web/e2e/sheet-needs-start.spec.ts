import { expect, type Page, test } from "@playwright/test";

/**
 * Phones: with nothing chosen the sheet holds the home screen; the directions tabs wait
 * for a start. A destination with no start would leave only a hint, so then the sheet is
 * hidden. A start from search, a shared link or My hotel brings the directions up.
 */

const sheet = (page: Page) => page.locator("[data-sheet]");
const searchBox = (page: Page) =>
  page.getByRole("combobox", { name: "Search hotel or place" });

async function openMap(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 15_000,
  });
}

test.describe("phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("nothing chosen: the home sheet shows, without directions tabs", async ({
    page,
  }) => {
    await openMap(page, "/");
    await expect(searchBox(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "All buses" })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Walk/ })).toHaveCount(0);
  });

  test("a destination with no start hides the sheet", async ({ page }) => {
    await openMap(page, "/?mode=walk&resort=happo-one");
    await expect(sheet(page)).toBeHidden();
    // with no sheet to clear, the credits stay down in the map's corner
    const credits = await page.locator(".maplibregl-ctrl-attrib").boundingBox();
    expect((credits?.y ?? 0) + (credits?.height ?? 0)).toBeGreaterThan(
      844 - 40,
    );
  });

  test("a mode link with no start keeps its mode for when the start is set", async ({
    page,
  }) => {
    await openMap(page, "/?mode=bus");
    await expect(page.getByRole("tab", { name: /Bus/ })).toHaveCount(0);

    await searchBox(page).fill("Hakuba Tokyu");
    await page.getByRole("option", { name: /Tokyu/ }).first().tap();
    // a picked place is only selected until it is made the start (#197)
    await page.getByRole("button", { name: "Use as start" }).tap();

    await expect(sheet(page)).toBeVisible();
    await expect(page.getByRole("tab", { name: /Bus/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("a shared link with a start shows the sheet", async ({ page }) => {
    await openMap(page, "/?from=36.69711,137.85393&mode=walk");
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page)).toHaveAttribute("data-state", "collapsed");
  });

  // the stops a cleared start leaves stay listed in the sheet, with their ✕
  test("stops with no start keep the sheet", async ({ page }) => {
    await openMap(page, "/?mode=walk&stops=36.74000,137.87000");
    await expect(sheet(page)).toBeVisible();
  });

  test("Saved opens in the sheet without a start, and closing it brings home back", async ({
    page,
  }) => {
    await openMap(page, "/");
    await page.getByRole("button", { name: "Saved places" }).tap();
    await expect(page.getByRole("button", { name: "All buses" })).toHaveCount(
      0,
    );

    await page.getByRole("button", { name: "Saved places" }).tap();
    await expect(page.getByRole("button", { name: "All buses" })).toBeVisible();
  });
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  // from md up the sheet is the side card that holds the search box: it stays
  test("no start: the side card stays", async ({ page }) => {
    await openMap(page, "/");
    await expect(sheet(page)).toBeVisible();
  });
});
