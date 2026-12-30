import { expect, type Locator, type Page, test } from "@playwright/test";

// SPEC-web-app v1.53: a resort's and a hotel's card lead to Google Maps. Google itself is never
// opened here: only where the links point, and that a thumb can reach them. The hotel pin on the
// map is in journeys/setting-the-start.spec.ts.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
}

/** Both links: where they go, on the screen, and 44 px high. */
async function leadsTo(row: Locator, lat: number, lng: number) {
  const links = row.getByRole("link");
  await expect(links).toHaveCount(2);
  const urls = await links.evaluateAll((all) =>
    all.map((a) => new URL((a as HTMLAnchorElement).href)),
  );
  expect(urls.map((u) => u.origin + u.pathname)).toEqual([
    "https://www.google.com/maps/search/",
    "https://www.google.com/maps/dir/",
  ]);
  const said = [
    urls[0].searchParams.get("query")?.replace("restaurants near ", ""),
    urls[1].searchParams.get("destination"),
  ];
  for (const at of said) {
    const [y, x] = (at ?? "").split(",").map(Number);
    expect(y).toBeCloseTo(lat, 2);
    expect(x).toBeCloseTo(lng, 2);
  }
  for (const link of await links.all()) {
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport({ ratio: 1 });
    expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(43);
  }
}

test("a searched hotel's card has both links; as the start it keeps to two rows", async ({
  page,
}) => {
  await open(page, "/");
  // not "Hotel Hakuba": the first match for that is the bus stop at its door, which has no links
  await page.getByRole("combobox", { name: /search/i }).fill("Berg-land");
  await page
    .getByRole("option", { name: /Hotel Hakuba Berg-land/ })
    .first()
    .tap({ timeout: 15_000 });
  const row = page.locator("[data-google-maps]");
  await leadsTo(row, 36.7015, 137.846);
  await page.screenshot({ path: test.info().outputPath("hotel-card.png") });
  await page.getByRole("button", { name: "Use as start" }).tap();
  await expect(page.getByRole("group", { name: "From here" })).toBeVisible();
  await expect(row).toBeHidden();
});

test("a resort's full report has both links; its half sheet stays short", async ({
  page,
}) => {
  await open(page, "/");
  // where the map puts the label is not this spec's subject
  await page.locator("[data-resort-marker='goryu']").dispatchEvent("click");
  const card = page.locator("[data-map-card]");
  const row = card.locator("[data-google-maps]");
  const report = card.getByRole("button", { name: "Full report" });
  await expect(report).toBeVisible();
  await expect(row).toBeHidden();
  await report.tap();
  await leadsTo(row, 36.66, 137.84);
  await page.screenshot({ path: test.info().outputPath("resort-card.png") });
});
