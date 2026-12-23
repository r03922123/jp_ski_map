import { expect, type Page, test } from "@playwright/test";

const SUGGEST = "**/api/places/suggest**";
const place = (id: string, name: string) => ({
  id,
  kind: "resort",
  name,
  nameJa: null,
  coord: { lat: 36.7, lng: 137.84 },
  detail: "Ski resort",
  match: null,
  source: "index",
  category: "resorts",
});
const inJapanese = (page: Page) =>
  page.addInitScript(() => localStorage.setItem("hakuba:locale", "ja"));

test.describe("390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the valley's relief shows until the map's tiles arrive, then goes", async ({
    page,
  }) => {
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route("https://tiles.openfreemap.org/**", async (route) => {
      await held;
      await route.continue();
    });
    const relief = page.waitForResponse(/terrain-placeholder\.webp/);
    await page.goto("/");
    expect((await relief).ok()).toBe(true);
    const canvas = page.locator("canvas.maplibregl-canvas");
    await expect(canvas).toHaveCSS("opacity", "0");
    release();
    await expect(canvas).toHaveCSS("opacity", "1", { timeout: 20_000 });
  });

  test("new text drops the old results at once", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route(SUGGEST, async (route) => {
      const q = new URL(route.request().url()).searchParams.get("q");
      if (q === "cortina") await held;
      await route.fulfill({
        json: [place(q ?? "", q === "cortina" ? "Cortina" : "Happo-One")],
      });
    });
    await page.goto("/");
    const box = page.getByRole("combobox").first();
    await box.fill("happo");
    await expect(page.getByRole("option", { name: /Happo-One/ })).toBeVisible();
    await box.fill("cortina");
    await expect(page.getByText("Searching…")).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);
    release();
    await expect(page.getByRole("option", { name: /Cortina/ })).toBeVisible();
  });

  test("Japanese: result types and the leave-after date", async ({ page }) => {
    await inJapanese(page);
    await page.route(SUGGEST, (route) =>
      route.fulfill({ json: [place("happo-one", "Happo-One")] }),
    );
    await page.goto("/?from=36.69711,137.85393&mode=bus");
    await expect(
      page.getByText(/^20\d\d\/\d\d\/\d\d\([日月火水木金土]\) \d\d:\d\d$/),
    ).toBeVisible({ timeout: 15_000 });
    await page.goto("/");
    await page.getByRole("combobox").first().fill("happo");
    await expect(page.getByRole("option")).toContainText("スキー場");
    await expect(page.getByRole("option")).not.toContainText("Ski resort");
  });

  test("/connect gives no tool count before the list is in", async ({
    page,
  }) => {
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route("**/connect/tools", async (route) => {
      await held;
      await route.fulfill({
        json: { tools: [{ name: "a", description: "" }] },
      });
    });
    await page.goto("/connect");
    await expect(page.getByText(/access to read-only tools/)).toBeVisible();
    release();
    await expect(page.getByText(/access to 1 read-only tools/)).toBeVisible();
  });
});
