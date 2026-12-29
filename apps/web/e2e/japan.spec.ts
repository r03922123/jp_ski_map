import { expect, type Page, test } from "@playwright/test";

// SPEC-japan-resorts. The catalogue and the lines are the API's own files; the reports and the
// forecast are fixed here, so that the test needs no snow source.
const RESORT = "niseko-united";
const AT = "2026-12-23T08:00:00+09:00";

async function open(page: Page, url = "/") {
  await page.route("**/api/japan/snow", (route) =>
    route.fulfill({
      json: {
        source: "Reported depth (Weathernews)",
        asOf: AT,
        resorts: [
          {
            resortId: RESORT,
            spots: [{ spotId: "31605", status: "mostly_open", depthCm: 180 }],
          },
        ],
      },
    }),
  );
  await page.route("**/api/japan/resorts/*/forecast", (route) =>
    route.fulfill({ status: 502, json: { error: "upstream" } }),
  );
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
}

for (const [name, use] of [
  ["desktop", { viewport: { width: 1280, height: 800 } }],
  [
    "phone",
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  ],
] as const) {
  test.describe(name, () => {
    test.use(use);

    test("search finds a resort outside the valley, and the button leads back", async ({
      page,
    }) => {
      const lines = page.waitForResponse("**/api/japan/ski-lines/JP-01");
      await open(page, "/?view=field");
      const search = page.getByRole("combobox", { name: /search/i });
      await search.fill("niseko united");
      await page
        .getByRole("option", { name: /Niseko United/ })
        .first()
        .click();

      const card = page.getByRole("group", { name: "Niseko United" });
      await expect(card).toContainText("Most runs open");
      await expect(card).toContainText("180");
      await expect(page).toHaveURL(/jp=niseko-united/);
      expect((await lines).ok()).toBe(true);

      await card.getByRole("button", { name: "Close", exact: true }).click();
      await expect(page).not.toHaveURL(/jp=/);
      await page.getByRole("button", { name: "Back to Hakuba Valley" }).click();
      await expect(
        page.getByRole("button", { name: "All ski resorts in Japan" }),
      ).toBeVisible();
      await expect(
        page.locator("[data-resort-marker='happo-one']"),
      ).toBeVisible();
    });

    test("its card leads to its own 3D table, and back", async ({ page }) => {
      const failed: string[] = [];
      page.on("pageerror", (e) => failed.push(String(e)));
      const ground = page.waitForResponse(`**/map/resorts/**/${RESORT}.webp`);
      await open(page, `/?jp=${RESORT}`);
      await page.getByRole("button", { name: "See it in 3D" }).click();
      expect((await ground).ok()).toBe(true);
      await expect(page).toHaveURL(/view=table/);
      const label = page.locator(`[data-resort-marker='jp:${RESORT}']`);
      await expect(label).toBeVisible({ timeout: 30_000 });
      // the ground under the camera is the resort's: some height over the block's floor
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const map = (
                window as unknown as {
                  __hakubaMap: {
                    getCenter(): { lng: number };
                    queryTerrainElevation(at: unknown): number | null;
                  };
                }
              ).__hakubaMap;
              const at = map.getCenter();
              return Math.abs(at.lng - 140.68) < 0.1
                ? (map.queryTerrainElevation(at) ?? 0)
                : 0;
            }),
          { timeout: 30_000 }, // software drawing is slow
        )
        .toBeGreaterThan(100);

      const card = page.getByRole("group", { name: "Niseko United" });
      await card.getByRole("button", { name: "Close", exact: true }).click();
      await expect(label).toContainText("180 cm");
      await page.getByRole("button", { name: "Flat map" }).click();
      await expect(page).toHaveURL(/view=field/);
      await expect(card).toBeVisible();
      expect(failed).toEqual([]);
    });

    test("its card leads to its own parchment map", async ({ page }) => {
      const failed: string[] = [];
      page.on("pageerror", (e) => failed.push(String(e)));
      await open(page, `/?jp=${RESORT}`);
      await page.getByRole("link", { name: "Parchment map" }).click();
      await page.getByRole("button", { name: "Skip reveal" }).click();
      await expect(
        page.locator(`[data-parchment-resort='jp:${RESORT}']`),
      ).toContainText("180 cm");
      const drawn = page.locator("[data-ink-ground] path");
      await expect.poll(() => drawn.count()).toBeGreaterThan(20);
      await expect(
        page.locator(`[data-ink-resort='${RESORT}'] [data-ink-lift]`),
      ).not.toHaveCount(0);
      const scale = async () =>
        Number(await page.locator(".pm-sheet").getAttribute("data-scale"));
      const before = await scale();
      await page.getByRole("button", { name: "Zoom in" }).click();
      await expect.poll(scale).toBeGreaterThan(before * 1.5);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      expect(failed).toEqual([]);
    });
  });
}

test("with all Japan in view the valley is one button, which leads back", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
  await page.getByRole("button", { name: "All ski resorts in Japan" }).click();
  await expect(page.locator("[data-resort-marker]")).toHaveCount(0);
  await page.locator("[data-valley-marker]").click();
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
});
