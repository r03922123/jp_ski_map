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
});
