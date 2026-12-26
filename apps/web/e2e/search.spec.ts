import { expect, test } from "@playwright/test";

// The local index via the API (started by playwright.config); Photon only as fallback.
test("search a hotel by name sets the origin and shows lodging pins", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 15_000,
  });

  const search = page.getByRole("combobox", { name: /search/i });
  await search.fill("Hotel Hakuba");
  await page
    .getByRole("option", { name: /Hotel Hakuba/ })
    .first()
    .click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use as start" }).click();

  await expect(page.getByRole("img", { name: "Starting point" })).toBeVisible();
  await expect(page).toHaveURL(/from=36\.697\d*%2C137\.853/);

  // flying to the hotel zooms to 14, where lodging pins load from the snapshot
  await expect(page.locator("main")).not.toHaveAttribute(
    "data-lodging-pins",
    "0",
    { timeout: 10_000 },
  );
});

test("pasting a Google Maps link sets the origin without a text search", async ({
  page,
}) => {
  await page.goto("/");
  const link =
    "https://www.google.com/maps/place/Phoenix+Hotel/@36.70,137.84,17z/data=!3d36.70150!4d137.84410";

  await page.getByRole("combobox", { name: /search/i }).fill(link);
  await page.getByRole("option", { name: /phoenix hotel/i }).click();
  await page.getByRole("button", { name: "Use as start" }).click();

  await expect(page).toHaveURL(/from=36\.70150%2C137\.84410/);
});

// SPEC-place-search v1.3: copy a hotel from Booking.com, paste it here.
test("pasting a Booking.com hotel link or name finds the hotel", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByRole("combobox", { name: /search/i });

  await search.fill(
    "https://www.booking.com/hotel/jp/hakuba-tokyu.en-gb.html?aid=1",
  );
  await page
    .getByRole("option", { name: /Hakuba Tokyu Hotel/ })
    .first()
    .click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use as start" }).click();
  await expect(page).toHaveURL(/from=36\.70[56]\d*%2C137\.839/);

  // a katakana-only hotel, found by its English name
  await search.fill("Hotel Grace Hakuba");
  await expect(page.getByRole("option").first()).toContainText(
    "ホテルグレース白馬",
    { timeout: 15_000 },
  );
});

// CI's slow machine, 2026-12-26: the header took the focus a frame after "Use as start", and
// the box of whoever was typing by then went back to the old name
test("typing the next place right after a start is set keeps the text", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByRole("combobox", { name: /search/i });
  await search.fill("Hotel Hakuba");
  await page
    .getByRole("option", { name: /Hotel Hakuba/ })
    .first()
    .click({ timeout: 15_000 });
  const start = page.getByRole("button", { name: "Use as start" });
  await expect(start).toBeVisible();
  // a device whose next frame comes a second later
  await page.evaluate(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) =>
      frame(() => window.setTimeout(() => run(performance.now()), 1_000));
  });
  await start.click();
  await search.fill("Hakuba Tokyu");
  await page.waitForTimeout(2_000);
  await expect(search).toHaveValue("Hakuba Tokyu");
  await expect(
    page.getByRole("option", { name: /Tokyu/ }).first(),
  ).toBeVisible();
});
