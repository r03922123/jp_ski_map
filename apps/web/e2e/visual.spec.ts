import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { open, settled } from "./fixed-day";

/**
 * Visual baselines (Phase 2): the map from three fixed viewpoints, and the phone's screens at
 * 390 px. Snow, weather, buses and the clock are fixed, so a difference is the design's. The
 * basemap's tiles are live, so a few pixels may differ. Kept for the Mac that runs the e2e:
 * another system draws text its own way.
 */
test.skip(process.platform !== "darwin", "baselines are from macOS");
test.describe.configure({ timeout: 90_000 });
// no falling snow, no sliding sheet
test.use({ contextOptions: { reducedMotion: "reduce" } });

test.describe("the map", () => {
  test.use({ viewport: { width: 800, height: 560 } });
  for (const [name, center, zoom] of [
    ["happo-summit", [137.806, 36.6985], 13.2],
    ["goryu", [137.833, 36.6625], 13.2],
    ["village", [137.8605, 36.6985], 13.6],
  ] as const)
    test(`viewpoint: ${name}`, async ({ page }) => {
      devOnly("moves the map through window.__hakubaMap");
      await open(page);
      await page.addStyleTag({
        content:
          "body *:not(.maplibregl-map):not(.maplibregl-map *):not(:has(.maplibregl-map)){visibility:hidden!important}.maplibregl-marker,.maplibregl-control-container{display:none!important}",
      });
      await page.evaluate(
        ([center, zoom]) =>
          (
            window as unknown as {
              __hakubaMap: { jumpTo: (o: object) => void };
            }
          ).__hakubaMap.jumpTo({ center, zoom }),
        [center, zoom] as const,
      );
      await settled(page);
      await expect(page).toHaveScreenshot(`map-${name}.png`, {
        maxDiffPixelRatio: 0.005,
      });
    });
});

test.describe("390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const handle = (page: Page) => page.locator("[data-sheet] > button").first();

  test("home: peek, half and full", async ({ page }) => {
    devOnly("waits for the map through window.__hakubaMap");
    await open(page);
    await expect(page.locator("[data-departure-mins]").first()).toBeVisible();
    // the phone folds the map's credits after five seconds
    await expect(page.locator(".maplibregl-compact-show")).toHaveCount(0, {
      timeout: 10_000,
    });
    await settled(page);
    const shot = (name: string) =>
      expect(page).toHaveScreenshot(name, { maxDiffPixelRatio: 0.005 });
    await shot("home-half.png");
    await handle(page).press("ArrowDown");
    await shot("home-peek.png");
    await handle(page).press("ArrowUp");
    await handle(page).press("ArrowUp");
    await expect(page.locator("[data-ranked-resort]")).toHaveCount(10);
    await shot("home-full.png");
  });

  test("resort: half sheet and page", async ({ page }) => {
    await open(page);
    await page
      .locator("[data-resort-marker='happo-one']")
      .dispatchEvent("click");
    const card = page.locator("[data-map-card]");
    await expect(
      card.locator("[data-elevation-profile=terrain]"),
    ).toBeVisible();
    await expect(card).toHaveScreenshot("resort-half.png", {
      maxDiffPixelRatio: 0.002,
    });
    await card.getByRole("button", { name: "Full report" }).click();
    await expect(card.locator("[data-ski-day]")).toBeVisible();
    await expect(card).toHaveScreenshot("resort-page.png", {
      maxDiffPixelRatio: 0.002,
    });
  });
});
