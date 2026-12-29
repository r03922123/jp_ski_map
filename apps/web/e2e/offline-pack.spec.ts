import { expect, test } from "@playwright/test";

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
    await context.setOffline(true);
    await expect(button).toBeDisabled();
  });
