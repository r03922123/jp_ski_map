import { expect, test } from "@playwright/test";

// Needs the API (started by playwright.config) and Valhalla (docker compose) running.
test("click map → Start here → choose resort → walk route with ETA", async ({
  page,
}) => {
  await page.goto("/");
  const main = page.locator("main[data-map-loaded='true']");
  await expect(main).toBeAttached({ timeout: 15_000 });

  // Hakuba village, a little south-east of the initial centre (away from resort markers)
  const canvas = page.locator("canvas.maplibregl-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("map canvas has no size");
  await page.mouse.click(
    box.x + box.width / 2 + 40,
    box.y + box.height / 2 + 40,
  );
  // a click drops a pin; its card's Start here sets the start (BC-A1)
  await page
    .getByRole("group", { name: "Dropped pin" })
    .getByRole("button", { name: "Start here" })
    .click();
  await expect(page.getByRole("img", { name: "Starting point" })).toBeVisible();

  // Walk mode lists ranked resorts (map markers share the name, so scope to the list)
  await page
    .getByRole("list", { name: "Ranked resorts" })
    .getByRole("button", { name: /Happo-One/ })
    .click({ timeout: 15_000 });
  await expect(page.getByText(/^ETA ~ \d+/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(main).not.toHaveAttribute("data-route-points", "0");
});

// Hotel Hakuba → Happo-One: Valhalla offers two walking alternates here (recorded 2026-11-25).
const WITH_ALTERNATE = "/?from=36.69711,137.85393&mode=walk&resort=happo-one";

test("walk route is fitted, labelled, and alternates can be chosen", async ({
  page,
}) => {
  await page.goto(WITH_ALTERNATE);
  const main = page.locator("main[data-map-loaded='true']");
  await expect(main).toBeAttached({ timeout: 15_000 });
  await expect(main).toHaveAttribute("data-route-layers", /primary,alternate/, {
    timeout: 15_000,
  });

  const selected = page.locator("[data-route-label='active']");
  const alternate = page.locator("[data-route-label='alternate']").first();
  await expect(selected).toHaveText(/\d+ min/);
  await expect(alternate).toHaveText(/\d+ min/);
  await expect(page.getByRole("img", { name: "Destination" })).toBeVisible();

  // the map is fitted to the whole route: both ends are on screen
  const start = await page
    .getByRole("img", { name: "Starting point" })
    .boundingBox();
  const end = await page
    .getByRole("img", { name: "Destination" })
    .boundingBox();
  const viewport = page.viewportSize();
  if (!start || !end || !viewport) throw new Error("markers not laid out");
  for (const box of [start, end]) {
    expect(box.x).toBeGreaterThan(0);
    expect(box.y).toBeGreaterThan(0);
    expect(box.x + box.width).toBeLessThan(viewport.width);
    expect(box.y + box.height).toBeLessThan(viewport.height);
  }

  const before = await selected.textContent();
  await alternate.click();
  // routes keep their order; the chosen one becomes primary
  await expect(main).toHaveAttribute(
    "data-route-layers",
    /^alternate,.*primary/,
  );
  await expect(selected).not.toHaveText(before ?? "");
});

// 2026-12-28 on production: Happo to Goryu read "1 h 5 min · 5.5 km" (to its first entrance),
// then "58 min · 4.9 km" (to the nearest); behind a filter it stayed on the first
for (const filter of ["", "&maxWalk=15"]) {
  test(`one walk shows one time and distance, from its first figure on${filter && ", behind a filter too"}`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const seen = new Set<string>();
      Object.assign(window, { answersSeen: seen });
      new MutationObserver(() => {
        const text = document.querySelector("[data-sheet-answer]")?.textContent;
        if (text) seen.add(text.trim());
      }).observe(document, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    // whichever names the nearest entrance answers late, as the ranking did
    await page.route(/\/api\/(matrix|rank)/, async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto(
      `/?from=36.69824,137.83881&mode=walk&resort=goryu${filter}`,
    );
    const answer = page.locator("[data-sheet-answer]");
    await expect(answer).toContainText(/km/, { timeout: 30_000 });
    await page.waitForLoadState("networkidle");

    const shown = (await answer.textContent())?.trim();
    const seen = await page.evaluate(() => [
      ...(window as unknown as { answersSeen: Set<string> }).answersSeen,
    ]);
    expect(seen).toEqual([shown]);
    const time = shown?.match(/\d+ (?:h \d+ )?min/)?.[0] ?? "no time";
    await expect(page.getByRole("tab", { name: /Walk/ })).toContainText(time);
    await expect(
      page.locator('[data-route-label="active"]').first(),
    ).toContainText(time);
    // the nearest entrance is Iimori's, 4.9 km; Escal Plaza is 5.5 km
    expect(shown).toContain("4.9 km");
  });
}
