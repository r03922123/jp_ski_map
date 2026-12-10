import { expect, test } from "@playwright/test";

test("the home-screen app asks iOS for a translucent status bar, with no fade", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('meta[name="apple-mobile-web-app-status-bar-style"]'),
  ).toHaveAttribute("content", "black-translucent");
  await expect(page.locator("[data-status-fade]")).toHaveCount(0);
  // #197 (iOS PWA viewport) dropped theme-color: under a translucent bar the map shows
  // through, and a tint would paint over it in a Safari tab
  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(0);
});
