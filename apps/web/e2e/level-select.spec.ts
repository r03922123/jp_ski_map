import { expect, test } from "@playwright/test";

// SPEC-web-app v1.6: a resort is a level (world badge, stamp state), on its own page since
// Phase 2.

test.describe("level select", () => {
  test.use({
    permissions: ["geolocation"],
    geolocation: { latitude: 36.70179, longitude: 137.83683 }, // Happo-One's base
  });

  test("the resort's page shows its world, and a new stamp once earned", async ({
    page,
  }) => {
    await page.goto("/?from=36.69711,137.85393&mode=walk");
    const row = page
      .getByRole("list", { name: "Ranked resorts" })
      .getByRole("listitem")
      .filter({ hasText: "Happo-One" });
    await row
      .getByRole("button", { name: "Full report" })
      .click({ timeout: 15_000 });
    const card = page.getByRole("group", {
      name: "Hakuba Happo-One Snow Resort",
    });
    await card.getByRole("button", { name: "Full report" }).click();
    await expect(card.locator("[data-world]")).toHaveAttribute(
      "data-world",
      "5",
    );
    await expect(card).toContainText("☆ not yet");

    await card.getByRole("button", { name: "Check in" }).click();
    await page
      .getByRole("button", { name: "OK", exact: true })
      .click({ timeout: 15_000 });
    await expect(card).toContainText("★ stamped");
  });
});
