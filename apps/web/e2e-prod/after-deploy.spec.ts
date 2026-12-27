import { expect, test } from "@playwright/test";

// Only after-deploy.config.ts runs this file: the staged build is asked by smoke.spec.ts.
test("in Japanese, the page and a walk to a resort are Japanese", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("hakuba:locale", "ja"));
  await page.goto("/?from=36.69711,137.85393&mode=walk&resort=happo-one");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.getByText(/^所要 約 .+ · [\d.]+ k?m$/)).toBeVisible({
    timeout: 15_000,
  });
});
