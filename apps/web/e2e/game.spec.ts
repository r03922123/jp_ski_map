import { expect, test } from "@playwright/test";

// SPEC-game-theme v1.6: the overworld's look, in a real browser (v1.14: no sound).

test("the map is the overworld: the idle rider stands at the start", async ({
  page,
}) => {
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 15_000,
  });
  await expect(
    page.getByRole("img", { name: "Starting point" }),
  ).toHaveAttribute("data-pose", "idle");
  // a resort chip is a name and one number (Phase 2); its world is on the resort's page
  await expect(page.locator("[data-resort-marker] img")).toHaveCount(0);
  await page.locator("[data-resort-marker='happo-one']").click();
  const card = page.locator("[data-map-card]");
  await card.getByRole("button", { name: "Full report" }).click();
  await expect(card.locator("[data-world='5'] img")).toBeVisible();
});
