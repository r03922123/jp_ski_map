import { expect, test } from "@playwright/test";

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`winter map at ${viewport.width}`, async ({ page }, info) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.locator("[data-map-loaded=true]")).toBeAttached({
      timeout: 20000,
    });
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
    const layers = page.getByRole("button", { name: "Map layers" });
    await expect(layers).toBeVisible();
    await page.screenshot({ path: info.outputPath("explore.png") });
    await layers.click();
    await page.getByRole("button", { name: "Bus lines" }).click();
    await layers.click();
    await expect(page.locator("[data-snow-badge]").first()).toBeHidden();
    await page.screenshot({ path: info.outputPath("bus.png") });
  });
}
