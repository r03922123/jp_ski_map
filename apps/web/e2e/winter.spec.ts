import { expect, type Locator, test } from "@playwright/test";

async function openLayers(layers: Locator) {
  // on a slow machine the first click can come before the page listens
  await expect(async () => {
    if ((await layers.getAttribute("aria-expanded")) !== "true")
      await layers.click();
    await expect(layers).toHaveAttribute("aria-expanded", "true", {
      timeout: 1000,
    });
  }).toPass({ timeout: 20_000 });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`winter map at ${viewport.width}`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.locator("[data-map-loaded=true]")).toBeAttached({
      timeout: 60000,
    });
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
    const layers = page.getByRole("button", { name: "Map layers" });
    await expect(layers).toBeVisible();
    await page.screenshot({ path: info.outputPath("explore.png") });
    await layers.click();
    await page.getByRole("button", { name: "Bus lines" }).click();
    await layers.click();
    await expect(page.locator("[data-snow-badge]").first()).toBeHidden();
    await page.screenshot({ path: info.outputPath("bus.png") });
  });
}

test("rental, meeting link, independent trip and return", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  await page.getByRole("button", { name: "Explore Hakuba" }).click();
  await page.getByRole("button", { name: "Rentals", exact: true }).click();
  await expect(page.getByText("Woody Rentals", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("guide.png") });
  await page.getByRole("button", { name: "Meet at Rhythm Happo" }).click();
  await page.getByLabel("Meet at (JST)").fill("2030-02-13T10:00");
  const link = await page.getByLabel("Public meeting link").inputValue();
  expect(link).not.toContain("from=");
  await page.close();
  const guest = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  await guest.goto(link);
  await expect(guest.getByText("2030-02-13 · 10:00 JST")).toBeVisible();
  await guest.screenshot({ path: info.outputPath("meet.png") });
  await guest.getByRole("button", { name: "Plan my route" }).click();
  const start = guest.getByRole("combobox", { name: /From/ });
  await expect(start).toHaveValue("");
  await start.fill("Hotel Hakuba");
  await guest
    .getByRole("option", { name: /Hotel Hakuba/ })
    .first()
    .click();
  await expect(guest.getByText(/^ETA ~/).first()).toBeVisible({
    timeout: 60000,
  });
  await guest.getByRole("tab", { name: /Bus/ }).click();
  await guest.getByRole("button", { name: "Plan return" }).click();
  await expect(start).toHaveValue("Rhythm Happo");
  await guest.close();
});

test("short phone layers, shopping and onward bus", async ({ page }, info) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 320, height: 667 });
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  const layers = page.getByRole("button", { name: "Map layers" });
  await openLayers(layers);
  const panel = page.getByRole("group", { name: "Map layers" });
  const rect = await panel.boundingBox();
  expect(rect?.x).toBeGreaterThanOrEqual(0);
  expect((rect?.x ?? 0) + (rect?.width ?? 0)).toBeLessThanOrEqual(320);
  await layers.click();
  await page.getByRole("button", { name: "Explore Hakuba" }).click();
  for (const [category, name] of [
    ["Food", "Pizza House Luis"],
    ["Onsen", "Happo-no-Yu"],
    ["Passport", "resorts visited"],
    ["Shops", "Delicia Hakuba"],
  ]) {
    // inside the guide: the search card behind it has category chips too
    await page
      .getByRole("dialog")
      .getByRole("button", { name: category, exact: true })
      .click();
    await expect(page.getByText(name).first()).toBeVisible();
  }
  await page.getByLabel("Time at the stop").selectOption("20");
  const onward = page
    .getByRole("article")
    .filter({ hasText: "Delicia" })
    .getByRole("button", { name: /Check buses/ });
  await expect(onward).toBeVisible({ timeout: 15000 });
  await page.screenshot({ path: info.outputPath("shops.png") });
  await onward.click();
  await expect(page.getByRole("combobox", { name: /From/ })).toHaveValue(
    "Delicia Hakuba",
  );
  await expect(page.getByLabel("Leave after")).not.toHaveValue("");
});

test("view a village place on the map without changing the trip", async ({
  page,
}) => {
  await page.goto("/?from=36.69711,137.85393&mode=walk");
  await page.getByRole("button", { name: "Explore Hakuba" }).click();
  await page
    .getByRole("button", { name: "Show Rhythm Happo on map" })
    .click({ timeout: 4500 });
  await expect(page.locator("[data-map-card]")).toContainText("Rhythm Happo");
  await expect(page).toHaveURL(/from=36.69711/);
});

test("isolate a shuttle and switch terrain without losing the route", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const layers = page.getByRole("button", { name: "Map layers" });
  await openLayers(layers);
  await page.getByRole("button", { name: "Bus lines" }).click();
  const picker = page.getByLabel("Shuttle route");
  await expect(picker).toBeVisible({ timeout: 6000 });
  await picker.selectOption("e2");
  await page.getByRole("button", { name: "Sport", exact: true }).click();
  await expect(picker).toHaveValue("e2");
  await layers.click();
  await expect(page.locator("main")).toHaveAttribute("data-theme", "Sport");
  await expect(page.locator("[data-map-loaded=true]")).toBeAttached({
    timeout: 30000,
  });
  await expect(page.getByText("E2", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("line.png") });
});
