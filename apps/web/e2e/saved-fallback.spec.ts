import { expect, test } from "@playwright/test";

test("when 3D fails under Saved the next Back leaves the map", async ({
  page,
}) => {
  test.setTimeout(60000);
  const terrain = Promise.withResolvers<void>();
  await page.route("**/niseko-united.bin", async (route) => {
    await terrain.promise;
    await route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem("hakuba:table-look", "full");
    let pops = 0;
    addEventListener("popstate", () => {
      document.documentElement.dataset.pops = String(++pops);
    });
  });
  await page.goto("/robots.txt");
  await page.goto("/?view=table&jp=niseko-united", {
    waitUntil: "domcontentloaded",
  });
  await page
    .getByRole("group", { name: "Niseko United" })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page.locator("main")).toHaveAttribute("data-immersed", "true");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Saved places" }).click();
  const saved = page.getByRole("region", { name: "Saved" });
  await expect(saved).toBeVisible();
  terrain.resolve();
  await expect(page.locator("[data-no-table='failed']")).toBeVisible({
    timeout: 25000,
  });
  await expect(saved).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("data-pops", "2");
  await expect(page).toHaveURL(/view=field&jp=niseko-united/);
  await page.goBack();
  await expect(page).toHaveURL(/robots\.txt$/);
});
