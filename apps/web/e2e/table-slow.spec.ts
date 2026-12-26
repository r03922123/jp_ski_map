import { expect, test } from "@playwright/test";
import { tableSeen } from "./table-state";

/**
 * A phone without a usable GPU (SPEC-hakuba-table T5): this browser draws WebGL on the CPU
 * (no GPU flags here, unlike table.spec.ts), four times slower than this computer's. The 3D
 * table must give way to the flat map by itself, and not come back on the next visit.
 */
test.describe.configure({ timeout: 120_000 });
test.use({
  viewport: { width: 390, height: 844 },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, null, false)),
});

test("slow frames flatten the table, and it stays flat on the next visit", async ({
  page,
}, testInfo) => {
  const cdp = await page.context().newCDPSession(page);
  const slowdown = (rate: number) =>
    cdp.send("Emulation.setCPUThrottlingRate", { rate });
  const main = page.locator("main");
  await slowdown(4);
  await page.goto("/");
  await expect(main).toHaveAttribute("data-map-view", "table");
  await expect(main).toHaveAttribute("data-table-look", "slow", {
    timeout: 90_000,
  });
  await expect(main).toHaveAttribute("data-map-view", "field");
  await slowdown(1);
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
  await testInfo.attach("flat", {
    body: await page.screenshot({ path: testInfo.outputPath("flat.png") }),
    contentType: "image/png",
  });

  await page.reload();
  await expect(main).toHaveAttribute("data-table-look", "slow");
  await expect(main).toHaveAttribute("data-map-view", "field");

  // a resort's region is there as well, flat, with the same link and way back
  await page.locator("[data-resort-marker='happo-one']").click();
  await expect(page.locator("[data-map-card]")).toBeVisible();
  await expect(page).toHaveURL(/area=happo-one/);
  await expect(main).toHaveAttribute("data-map-view", "field");
  await page.getByRole("button", { name: "Whole valley" }).click();
  await expect(page).not.toHaveURL(/area=/);
  await expect(page.locator("[data-map-card]")).toHaveCount(0);
});

// #260: a slow moment shouldn't flatten the table for good
for (const [hours, view] of [
  [23, "field"],
  [25, "table"],
] as const)
  test(`${hours} hours after that verdict the ${view} opens`, async ({
    page,
  }) => {
    await page.addInitScript((ago) => {
      localStorage.setItem("hakuba:table-look", `slow@${Date.now() - ago}`);
      // no fly-in: this browser would be judged slow again on it
      localStorage.setItem("hakuba:table-seen", "1");
    }, hours * 3_600_000);
    await page.goto("/");
    // the server's page always says "table": wait for what only the browser adds
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
    const main = page.locator("main");
    expect(await main.getAttribute("data-table-look")).toBe(
      view === "field" ? "slow" : "auto",
    );
    expect(await main.getAttribute("data-map-view")).toBe(view);
  });
