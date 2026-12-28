import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("d88cda9e47eefa4a703d2b5626b8b5b29aee4c7c");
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
      await expect(words).toHaveText(ja ? "シュプールは消えた。秘密は山だけが知っている。" : "Tracks covered. The mountain keeps our secret.");
      await expect(words).toBeVisible();
    });
    test("tiers and shuttle", async ({ page }) => {
      await page.goto("/parchment?open=1");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator(".pm-sheet")).toHaveCount(1);
      await at(page, "valley");
      await expect(page.locator("[data-ink-lift]")).toHaveCount(92);
      await page.locator("[data-go-level=area]").click();
      await at(page, "area");
      await page.locator("[data-parchment-resort=goryu]").click();
      await at(page, "resort");
      await page.locator("[data-go-level=valley]").click();
      await at(page, "valley");
      await page.locator("[data-parchment-route=v2]").click();
      await expect(page.locator("[data-line-stops] li").first()).toBeVisible();
      await expect(page.locator("[data-footprints=v2]")).toBeAttached();
    });
    test("changes", async ({page}) => {
      expect((await page.goto("/changelog"))?.status()).toBe(200);
      await expect(page.getByText(ja ? "更新履歴" : "Changelog", {exact:true}).first()).toBeVisible();
      console.log((await page.locator("main").innerText()).slice(0,150));
    });
    test("map controls", async ({page}) => {
      await page.goto("/");
      await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({timeout:30000});
      const layers = page.getByRole("button", {name:ja ? "地図レイヤー" : "Map layers"});
      await layers.click();
      await expect(page.getByRole("link", {name:ja ? "更新履歴" : "Changelog"})).toBeVisible();
      console.log((await page.locator("main").innerText()).slice(-1200));
      console.log(await page.locator(".maplibregl-ctrl button").evaluateAll(els=>els.map(el=>el.getAttribute("aria-label"))));
    });
    test("today", async ({page}) => {
      expect((await page.goto("/today"))?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang",locale);
      await expect(page.locator("main")).toBeVisible();
      console.log((await page.locator("main").innerText()).slice(0,1300));
    });
  });
}
