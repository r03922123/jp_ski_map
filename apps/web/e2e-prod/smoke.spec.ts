import { expect, test } from "@playwright/test";
import { readText } from "../src/lib/share/png-text";

const HOTEL_HAKUBA = "/?from=36.69711,137.85393";
const ETA = /^ETA ~ .+ · [\d.]+ k?m$/; // "ETA ~ 1 h 36 min · 8.2 km"

// A protected preview needs Vercel's bypass header. Only on the deployment's own origin:
// extraHTTPHeaders would also send the secret to the map tile host.
test.beforeEach(async ({ page, baseURL }) => {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (!secret || !baseURL) return;
  await page.route(`${new URL(baseURL).origin}/**`, (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        "x-vercel-protection-bypass": secret,
        "x-vercel-set-bypass-cookie": "true",
      },
    }),
  );
});

test("security headers are sent and search engines are kept out", async ({
  page,
}) => {
  const robots = await page.goto("/robots.txt");
  expect(robots?.ok()).toBe(true);
  expect(await robots?.text()).toMatch(/User-Agent: \*\s+Disallow: \//);

  const response = await page.goto("/");
  const headers = response?.headers() ?? {};
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["permissions-policy"]).toBe(
    "geolocation=(self), camera=(), microphone=()",
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
});

test("place search finds a hotel and sets the origin", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: /search/i }).fill("Hotel Hakuba");
  await page
    .getByRole("option", { name: /Hotel Hakuba/ })
    .first()
    .click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use as start" }).click();
  await expect(page).toHaveURL(/from=36\.697\d*%2C137\.853/);
});

// zero cafés next to a resort is a broken search, however politely it is said (2026-12-26)
test("coffee near a resort finds cafés, and only cafés", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("combobox", { name: /search/i })
    .fill("coffee near Happo");
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible({ timeout: 15_000 });
  for (const row of await options.allTextContents())
    expect(row).toMatch(/Café|Coffee shop/);
  expect(await options.count()).toBeGreaterThanOrEqual(3);
});

// The live site ranks with Meilisearch, which CI does not have: #268 was green on CI's own ranking
// while "ホテル" here still began 1.9 km away (2026-12-26)
test("ホテル with the whole valley in view starts in the village", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("hakuba:table-look", "flat"),
  );
  // asked again with the origin once the map has a view
  const answer = page.waitForResponse(
    (r) => {
      const url = new URL(r.url());
      return (
        url.pathname === "/api/places/suggest" &&
        url.searchParams.get("q") === "ホテル" &&
        url.searchParams.get("near") === "36.7,137.86"
      );
    },
    { timeout: 25_000 },
  );
  await page.goto("/");
  await page.getByRole("combobox", { name: /search/i }).fill("ホテル");
  await answer;
  await expect(page.getByRole("option").first()).toContainText(
    /Hotel Hakuba|ホテル白馬/,
    { timeout: 15_000 },
  );
  // the hotel, not the bus stop at its door
  await expect(page.getByRole("option").first()).not.toContainText("Bus stop");
});

test("bus mode shows a departure and its journey", async ({ page }) => {
  await page.goto(`${HOTEL_HAKUBA}&mode=bus`);
  // 20 January: mid-season, and inside the picker's today..+1 year range
  const year = new Date().getFullYear();
  const jan20 = new Date() < new Date(`${year}-01-20`) ? year : year + 1;
  await page.getByLabel("Leave after").fill(`${jan20}-01-20T08:00`);

  const departure = page.getByText(/\d\d:\d\d → \d\d:\d\d/).first();
  await expect(departure).toBeVisible({ timeout: 15_000 });
  await departure.click();
  await expect(page.getByRole("list", { name: "Journey" })).toContainText(
    /Board \d\d:\d\d/,
  );
});

test("walk mode routes to a ranked resort with time and distance", async ({
  page,
}) => {
  await page.goto(`${HOTEL_HAKUBA}&mode=walk`);
  await page
    .getByRole("list", { name: "Ranked resorts" })
    .getByRole("button", { name: /Tsugaike/ })
    .click({ timeout: 20_000 });
  await expect(page.getByText(ETA)).toBeVisible({ timeout: 15_000 });
});

test("walk mode routes to a resort from the link with time and distance", async ({
  page,
}) => {
  await page.goto(`${HOTEL_HAKUBA}&mode=walk&resort=happo-one`);
  await expect(page.getByText(ETA)).toBeVisible({ timeout: 15_000 });
});

test("a share card is drawn, with its terrain, font and words", async ({
  page,
}) => {
  const res = await page.goto("/card/happo-one?format=story");
  expect(res?.status()).toBe(200);
  expect(res?.headers()["content-type"]).toBe("image/png");
  const png = (await res?.body()) ?? Buffer.alloc(0);
  // without its terrain picture a card is a tenth of this
  expect(png.length).toBeGreaterThan(1_000_000);
  expect(readText(png)?.split("\n")).toEqual(
    expect.arrayContaining(["Happo-One", "New snow today", "Lifts open"]),
  );
});

test("a resort's link unfurls to its card", async ({ page }) => {
  await page.goto("/?area=happo-one");
  const image = page.locator('meta[property="og:image"]');
  await expect(image).toHaveAttribute(
    "content",
    /\/card\/happo-one\?format=og/,
  );
  // the address is production's: read the same path from this deploy
  const { pathname, search } = new URL(
    (await image.getAttribute("content")) ?? "",
  );
  const res = await page.goto(`${pathname}${search}`);
  expect(res?.status()).toBe(200);
  expect(readText((await res?.body()) ?? Buffer.alloc(0))).toContain(
    "Happo-One",
  );
});
