import { expect, test } from "@playwright/test";

for (const [width, height] of [
  [320, 740],
  [393, 852],
  [1440, 900],
]) {
  test(`plan a trip destination-first at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.getByRole("button", { name: "Plan route" }).click();
    const from = page.getByRole("combobox", { name: /^From/ });
    const to = page.getByRole("combobox", { name: "To" });
    await expect(from).toBeVisible();
    await expect(to).toBeVisible();
    await to.fill("Happo-One");
    await page
      .getByRole("option", { name: /Hakuba Happo-One Snow Resort/ })
      .first()
      .click();
    await expect(from).toHaveValue("");
    await expect(page).toHaveURL(/resort=happo-one/);
    await from.fill("Hakuba Tokyu Hotel");
    await page
      .getByRole("option", { name: /Hakuba Tokyu Hotel/ })
      .first()
      .click();
    await expect(page).toHaveURL(/from=.+resort=happo-one/);
    await to.fill("Tsugaike");
    await expect(page).toHaveURL(/resort=happo-one/);
    await to.press("Escape");
    await expect(to).toHaveValue(/Happo-One/);
  });
}

test("an Explore result stays uncommitted and Directions here keeps the start", async ({
  page,
}) => {
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  const search = page.getByRole("combobox", { name: "Search hotel or place" });
  await search.fill("Happo-One");
  await page
    .getByRole("option", { name: /Hakuba Happo-One Snow Resort/ })
    .first()
    .click();
  await expect(page).toHaveURL(/from=36.69711%2C137.85393/);
  await expect(page).not.toHaveURL(/resort=/);
  await page.getByRole("button", { name: "Directions here" }).click();
  await expect(page).toHaveURL(/from=36.69711%2C137.85393.+resort=happo-one/);
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue(
    /Happo-One/,
  );
});

test("a map click sets the requested endpoint only after the picker is armed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/");
  await page.getByRole("button", { name: "Plan route" }).click();
  await expect(page.locator("main")).toHaveAttribute(
    "data-map-loaded",
    "true",
    { timeout: 20_000 },
  );
  const map = page.locator(".maplibregl-canvas");
  await map.click({ position: { x: 180, y: 260 } });
  await expect(page.getByRole("group", { name: "Dropped pin" })).toBeVisible();
  await expect(page).not.toHaveURL(/from=|dest=/);
  await page.getByRole("button", { name: "Pick start on map" }).click();
  await map.click({ position: { x: 180, y: 260 } });
  await expect(page).toHaveURL(/from=/);
  await expect(page).not.toHaveURL(/dest=/);
  await page.getByRole("button", { name: "Pick destination on map" }).click();
  await map.click({ position: { x: 205, y: 320 } });
  await expect(page).toHaveURL(/from=.+dest=pt/);
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue(
    "Dropped pin",
  );
  await page.goBack();
  await expect(page).not.toHaveURL(/dest=/);
  await expect(page).toHaveURL(/from=/);
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("");
});

test("starting first leaves To available and swap changes both endpoint roles", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Plan route" }).click();
  const from = page.getByRole("combobox", { name: /^From/ });
  const to = page.getByRole("combobox", { name: "To" });
  await from.fill("Hakuba Tokyu Hotel");
  await page
    .getByRole("option", { name: /Hakuba Tokyu Hotel/ })
    .first()
    .click();
  await expect(from).toHaveValue("Hakuba Tokyu Hotel");
  await expect(to).toHaveValue("");
  await to.fill("Happo-One");
  await page
    .getByRole("option", { name: /Hakuba Happo-One Snow Resort/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Swap start and destination" })
    .click();
  await expect(from).toHaveValue(/Happo-One/);
  await expect(to).toHaveValue("Hakuba Tokyu Hotel");
  await page.getByRole("button", { name: "Remove destination" }).click();
  // a start and no destination: one bar and its card (SPEC-web-app v1.13 rule 4)
  await expect(to).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Search hotel or place" }),
  ).toHaveValue(/Happo-One/);
});

test("Back closes empty route setup and restores focus to Plan route", async ({
  page,
}) => {
  await page.goto("/");
  const plan = page.getByRole("button", { name: "Plan route" });
  await plan.click();
  const to = page.getByRole("combobox", { name: "To" });
  await expect(to).toBeVisible();
  await page.goBack();
  await expect(to).toHaveCount(0);
  await expect(plan).toBeFocused();
});
