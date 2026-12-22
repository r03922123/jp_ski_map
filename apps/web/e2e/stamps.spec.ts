import { expect, type Page, test } from "@playwright/test";

// SPEC-progression v1.6: stamps come only from being at a resort.
const HAPPO_BASE = { latitude: 36.70179, longitude: 137.83683 };
const HOTEL = { latitude: 36.69711, longitude: 137.85393 }; // ~1.6 km away
const TRIP = "/?from=36.69711,137.85393&mode=walk";

async function checkInAtHappo(page: Page) {
  const row = page.getByRole("listitem").filter({ hasText: "Happo-One" });
  await row.getByRole("button", { name: "Full report" }).click();
  const card = page.getByRole("group", {
    name: "Hakuba Happo-One Snow Resort",
  });
  await card.getByRole("button", { name: "Full report" }).click();
  await card.getByRole("button", { name: "Check in" }).click();
  return card;
}

test.describe("check in at the base", () => {
  test.use({ permissions: ["geolocation"], geolocation: HAPPO_BASE });

  test("earns the stamp once, then logs today's visit only once", async ({
    page,
  }) => {
    await page.goto(TRIP);
    const card = await checkInAtHappo(page);
    await expect(page.getByText("Stamp earned!")).toBeVisible({
      timeout: 15_000,
    });
    // said once (T78): the card's own status says it checked in, the toast says the rest
    await expect(page.getByText("Stamp earned!")).toHaveCount(1);
    await expect(card.getByRole("status")).toHaveText("Checked in");
    await expect(
      page.getByRole("status").filter({ hasText: "World 5" }),
    ).toContainText("Hakuba Happo-One Snow Resort");
    // Escape dismisses it, like the app's other pop-ups (T78)
    await page.keyboard.press("Escape");
    await expect(page.getByText("Stamp earned!")).toHaveCount(0);

    // nothing about the position is stored: just the resort and the day
    const stored = await page.evaluate(() =>
      localStorage.getItem("hakuba:rider"),
    );
    expect(stored).toContain('"happo-one"');
    expect(stored).not.toMatch(/36\.\d{3}|137\.\d{3}/);

    await page.reload();
    const again = await checkInAtHappo(page);
    await expect(again.getByText("Already checked in today")).toBeVisible({
      timeout: 15_000,
    });
  });
});

test.describe("check in from the hotel", () => {
  test.use({ permissions: ["geolocation"], geolocation: HOTEL });

  test("too far: says how far, and stamps nothing", async ({ page }) => {
    await page.goto(TRIP);
    const card = await checkInAtHappo(page);
    await expect(
      card.getByText(/You're 1\.\d km from Hakuba Happo-One/),
    ).toBeVisible({
      timeout: 15_000,
    });
    const rider = await page.evaluate(() =>
      localStorage.getItem("hakuba:rider"),
    );
    expect(JSON.parse(rider ?? "{}").stamps ?? {}).toEqual({});
  });
});

test.describe("a trip that ends at the base", () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    permissions: ["geolocation"],
    geolocation: { latitude: 36.70052, longitude: 137.84132 }, // a few hundred m from both Happo-One entrances
  });

  test("navigating there and arriving earns the stamp", async ({
    page,
    context,
  }) => {
    await page.goto("/?from=36.70052,137.84132&mode=walk&resort=happo-one");
    await page
      .getByRole("button", { name: "Start navigation" })
      .click({ timeout: 20_000 });
    await expect(page.locator("[data-nav-phase]")).toHaveAttribute(
      "data-nav-phase",
      "following",
      {
        timeout: 15_000,
      },
    );
    // arrive where the route really ends (the walk ranking's nearest entrance, Nakiyama)
    const res = await page.request.get(
      "/api/routes?mode=walk&from=36.70052,137.84132&to=36.69824,137.83881",
    );
    const line: [number, number][] = (await res.json()).primary.geometry
      .coordinates;
    // walk it: halfway, then the end (the navigator follows progress along the route)
    for (const [lng, lat] of [
      line[Math.floor(line.length / 2)],
      line[line.length - 1],
    ]) {
      await context.setGeolocation({ latitude: lat, longitude: lng });
      await page.waitForTimeout(1500);
    }
    await expect(page.locator("[data-nav-phase]")).toHaveAttribute(
      "data-nav-phase",
      "arrived",
      {
        timeout: 15_000,
      },
    );
    await expect(page.getByText("Stamp earned!").first()).toBeVisible();

    // the rider's stats count the navigated trip, by mode
    const stats = await page.evaluate(
      () => JSON.parse(localStorage.getItem("hakuba:rider") ?? "{}").stats,
    );
    expect(stats.trips).toBe(1);
    expect(stats.km.walk).toBeGreaterThan(0.3);
    expect(stats.km.bus).toBe(0);
  });
});

test.describe("a preview from far away", () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    permissions: ["geolocation"],
    geolocation: { latitude: 35.68, longitude: 139.76 }, // Tokyo
  });

  test("plays to the resort but earns nothing: no stamp, no trip, no km", async ({
    page,
  }) => {
    test.setTimeout(240_000); // the preview really walks the ~400 m (about 90 s)
    await page.goto("/?from=36.70052,137.84132&mode=walk&resort=happo-one");
    await page
      .getByRole("button", { name: "Preview route" })
      .click({ timeout: 20_000 });
    await expect(page.locator("[data-nav-phase]")).toHaveAttribute(
      "data-nav-phase",
      "arrived",
      {
        timeout: 150_000, // the preview walks the ~400 m at 5 m/s
      },
    );
    await page.waitForTimeout(1000);
    await expect(page.getByText("Stamp earned!")).toHaveCount(0);
    const rider = JSON.parse(
      (await page.evaluate(() => localStorage.getItem("hakuba:rider"))) ?? "{}",
    );
    expect(rider.stamps ?? {}).toEqual({});
    expect(rider.stats?.trips ?? 0).toBe(0);
    await page.getByRole("button", { name: "Exit navigation" }).click();
    const after = JSON.parse(
      (await page.evaluate(() => localStorage.getItem("hakuba:rider"))) ?? "{}",
    );
    expect(after.stats?.km.walk ?? 0).toBe(0);
  });
});
