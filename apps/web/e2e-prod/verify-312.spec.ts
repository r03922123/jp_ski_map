import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("668706e1ddfeed35af8957ee79ca9340f7c7deae");
});

test.use({ serviceWorkers: "allow" });
for (const lang of ["en", "ja"])
  test(`offline pack · ${lang}`, async ({ page, context }) => {
    test.setTimeout(90000);
    const ja = lang === "ja";
    await page.addInitScript(
      (l) => localStorage.setItem("hakuba:locale", l),
      lang,
    );
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({
      timeout: 30000,
    });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({timeout:30000});
    await page
      .getByRole("button", { name: ja ? "地図レイヤー" : "Map layers" })
      .click();
    await page.locator('a[href="/offline"]').click();
    const button = page.getByRole("button", {
      name: ja ? "もう一度保存" : "Save again",
    });
    await expect(page.locator("main")).toContainText(
      ja ? "機内モード" : "airplane mode",
    );
    await expect(button).toBeEnabled({ timeout: 20000 });
    await button.click();
    await expect(page.locator("[data-pack-state=done]")).toBeAttached({
      timeout: 50000,
    });
    await expect(page.locator("[data-pack-file]")).toHaveCount(9);
    await expect(page.locator("[data-pack-size]")).toContainText("MB");
    await expect(page.locator('[data-pack-file$=".pmtiles"] time')).toHaveCount(
      2,
    );
    console.log(lang,await page.locator("[data-pack-size]").innerText(),await page.locator("[data-pack-file] time").count(),await page.locator("[data-pack-state]").innerText());
    await context.setOffline(true);
    await expect(button).toBeDisabled();
    await page.reload();
    await expect(page.locator("[data-pack-state=ready]")).toBeAttached({timeout:15000});
    await expect(page.locator("[data-pack-size]")).toContainText("MB");
    await page.locator('header a[href="/"]').click();
    await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({timeout:20000});
    await expect(page.locator("[data-offline-banner]")).toBeVisible();
    await context.setOffline(false);
  });
