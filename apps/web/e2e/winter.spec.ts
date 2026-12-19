import { expect, test } from "@playwright/test";

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`winter map at ${viewport.width}`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.locator("[data-map-loaded=true]")).toBeAttached({
      timeout: 60000,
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

test("rental, meeting link, independent trip and return", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  await page.getByRole("button", { name: "Explore Hakuba" }).click();
  await page.getByRole("button", { name: "Rentals", exact: true }).click();
  await expect(page.getByText("Woody Rentals", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("guide.png") });
  await page.getByRole("button", { name: "Meet at Rhythm Happo" }).click();
  await page.getByLabel("Meet at (JST)").fill("2030-02-13T10:00");
  const link = await page.getByLabel("Public meeting link").inputValue();
  expect(link).not.toContain("from=");
  await page.close();
  const guest = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  await guest.goto(link);
  await expect(guest.getByText("2030-02-13 · 10:00 JST")).toBeVisible();
  await guest.screenshot({ path: info.outputPath("meet.png") });
  await guest.getByRole("button", { name: "Plan my route" }).click();
  const start = guest.getByRole("combobox", { name: /From/ });
  await expect(start).toHaveValue("");
  await start.fill("Hotel Hakuba");
  await guest
    .getByRole("option", { name: /Hotel Hakuba/ })
    .first()
    .click();
  await expect(guest.getByText(/^ETA ~/).first()).toBeVisible({
    timeout: 60000,
  });
  await guest.getByRole("tab", { name: /Bus/ }).click();
  await guest.getByRole("button", { name: "Plan return" }).click();
  await expect(start).toHaveValue("Rhythm Happo");
  await guest.close();
});
