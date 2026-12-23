import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { open, settled } from "./fixed-day";
import { GPU, tableLit, tableSeen } from "./table-state";

/**
 * How the table looks (SPEC-hakuba-table T5): three fixed views without panels, and the
 * phone's screen at 390 px, bare and under each projection. Drawn by the Mac's GPU, on the
 * fixed day of visual.spec.ts; the base map's tiles are live, so a few pixels may differ.
 */
test.skip(process.platform !== "darwin", "baselines are from macOS");
test.describe.configure({ timeout: 90_000 });
test.use({
  ...GPU,
  contextOptions: { reducedMotion: "reduce" },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

/** The usual 0.2 a pixel lets a dark room change unseen. */
const CLOSE = { maxDiffPixelRatio: 0.01, threshold: 0.08 };

type DevMap = { jumpTo(to: object): void };

test.describe("three views", () => {
  test.use({ viewport: { width: 1000, height: 640 } });
  for (const [name, to] of Object.entries({
    valley: { center: [137.85, 36.7], zoom: 10.35, pitch: 60, bearing: -74 },
    happo: { center: [137.81, 36.7], zoom: 12.6, pitch: 60, bearing: -70 },
    corner: { center: [137.96, 36.57], zoom: 11.4, pitch: 60, bearing: -40 },
  }))
    test(name, async ({ page }) => {
      devOnly("moves the map through window.__hakubaMap");
      await open(page);
      await tableLit(page);
      await page.addStyleTag({
        content:
          "body *:not(.maplibregl-map):not(.maplibregl-map *):not(:has(.maplibregl-map)){visibility:hidden!important}.maplibregl-marker,.maplibregl-control-container{display:none!important}",
      });
      await page.evaluate(
        (view) =>
          (window as unknown as { __hakubaMap: DevMap }).__hakubaMap.jumpTo(
            view,
          ),
        to,
      );
      await settled(page);
      await expect(page).toHaveScreenshot(`table-${name}.png`, {
        ...CLOSE,
      });
    });
});

test.describe("390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const ready = async (page: Page) => {
    await open(page);
    await tableLit(page);
    await expect(page.locator("[data-departure-mins]").first()).toBeVisible();
    // the phone folds the map's credits after five seconds
    await expect(page.locator(".maplibregl-compact-show")).toHaveCount(0, {
      timeout: 10_000,
    });
    await settled(page);
  };
  const shot = (page: Page, name: string) =>
    expect(page).toHaveScreenshot(`table-390-${name}.png`, {
      ...CLOSE,
    });

  test("a resort's region", async ({ page }) => {
    devOnly("waits for the map through window.__hakubaMap");
    await ready(page);
    await page.locator("[data-resort-marker='happo-one']").click();
    await expect(page.locator("[data-region-back]")).toBeVisible();
    await expect(page.locator("[data-map-card]")).toBeVisible();
    await page.waitForTimeout(500);
    await settled(page);
    await shot(page, "region");
  });

  test("home and each projection", async ({ page }) => {
    devOnly("waits for the map through window.__hakubaMap");
    await ready(page);
    await shot(page, "home");
    for (const id of ["snow", "lifts", "buses", "sun"]) {
      await page.getByRole("button", { name: "Map layers" }).click();
      await page.locator(`button[data-projection=${id}]`).click();
      await expect(
        page.locator(`[data-projection-legend=${id}]`),
      ).toBeVisible();
      await page.waitForTimeout(1_200); // the sheet, the camera and the fade
      await settled(page);
      await shot(page, id);
    }
    // ten hours on the sun is well down: no slope may look lit by it
    await page.getByRole("slider").fill("10");
    await page.waitForTimeout(500);
    await settled(page);
    await shot(page, "night");
  });
});
