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
      await open(page);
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
