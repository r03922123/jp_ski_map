import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("9c081934269f2804461b4d751f2d9191cea66c71");
});
for (const locale of ["en", "ja"]) {
  const ja = locale === "ja";
  test.describe(locale, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(lang => localStorage.setItem("hakuba:locale", lang), locale);
    });
    test("opening and farewell", async ({ page }) => {
      await page.goto("/parchment");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      const words = page.locator(".pm-oath");
      await expect(words).toHaveCount(1);
      await expect(words).toHaveText(ja ? "霜とインクにかけて、新雪のありかを示せ。" : "By frost and by ink: show me fresh powder.");
      await expect(words).toBeVisible();
      await page.getByRole("button", {name: ja ? "演出をスキップ" : "Skip reveal"}).click();
      await at(page, "valley");
      await page.getByRole("button", {name: ja ? "地図をたたむ" : "Fold the map"}).click();
      await expect(words).toHaveText(ja ? "次の雪が降るまで、地図はおやすみです。" : "Folded away until the next snowfall.");
      await expect(words).toBeVisible();
    });
  });
}
