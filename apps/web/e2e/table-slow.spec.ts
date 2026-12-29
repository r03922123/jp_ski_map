import { expect, type Page, test } from "@playwright/test";
import { tableSeen } from "./table-state";

/**
 * A phone without a usable GPU (SPEC-hakuba-table T5): this browser draws WebGL on the CPU
 * (no GPU flags here, unlike table.spec.ts), four times slower than this computer's. The 3D
 * table must give way to the flat map by itself, and not come back on the next visit.
 */
test.describe.configure({ timeout: 120_000 });
test.use({
  viewport: { width: 390, height: 844 },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, null, false)),
});

/** Where a search asks from, once the camera is at rest. */
async function searchOrigin(page: Page) {
  let near = "";
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname === "/api/places/suggest")
      near = url.searchParams.get("near") ?? "";
  });
  await page.getByRole("combobox", { name: /search/i }).fill("ホテル");
  await expect.poll(() => near, { timeout: 20_000 }).not.toBe("");
  // asked again when the map's middle changes: the last one counts
  await page.waitForTimeout(2_500);
  const [lat, lng] = near.split(",").map(Number);
  return { lat, lng };
}

// production, 2026-12-29: the flat map kept the room the table leaves for its panels, so "ホテル"
// was asked from 9 km south of the village on a phone and 11 km west of it on a laptop
const fromTheVillage = async (page: Page) => {
  const { lat, lng } = await searchOrigin(page);
  expect(lat).toBeCloseTo(36.7, 2);
  expect(lng).toBeCloseTo(137.86, 2);
};

test("slow frames flatten the table, and it stays flat on the next visit", async ({
  page,
}, testInfo) => {
  const cdp = await page.context().newCDPSession(page);
  const slowdown = (rate: number) =>
    cdp.send("Emulation.setCPUThrottlingRate", { rate });
  const main = page.locator("main");
  await slowdown(4);
  await page.goto("/");
  await expect(main).toHaveAttribute("data-map-view", "table");
  await expect(main).toHaveAttribute("data-table-look", "slow", {
    timeout: 90_000,
  });
  await expect(main).toHaveAttribute("data-map-view", "field");
  await slowdown(1);
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
  await testInfo.attach("flat", {
    body: await page.screenshot({ path: testInfo.outputPath("flat.png") }),
    contentType: "image/png",
  });
  await fromTheVillage(page);

  await page.reload();
  await expect(main).toHaveAttribute("data-table-look", "slow");
  await expect(main).toHaveAttribute("data-map-view", "field");

  // a resort's region is there as well, flat, with the same link and way back
  await page.locator("[data-resort-marker='happo-one']").click();
  await expect(page.locator("[data-map-card]")).toBeVisible();
  await expect(page).toHaveURL(/area=happo-one/);
  await expect(main).toHaveAttribute("data-map-view", "field");
  await page.getByRole("button", { name: "Whole valley" }).click();
  await expect(page).not.toHaveURL(/area=/);
  await expect(page.locator("[data-map-card]")).toHaveCount(0);
});

test.describe("a laptop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test("slow frames lay the whole valley flat, and a search starts in the village", async ({
    page,
  }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto("/");
    const main = page.locator("main");
    await expect(main).toHaveAttribute("data-table-look", "slow", {
      timeout: 90_000,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
    await fromTheVillage(page);
  });
});

// the server's page always says "table", so a device that has the flat map leaves it on every
// load: asking for the valley then took the view from a link to a start or a resort
test("a map that opens flat is not moved to the valley", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hakuba:table-look", "flat");
    localStorage.setItem("hakuba:table-seen", "1");
    // from the moment the map is there, before anything can ask it to move
    let map: { on(type: "movestart", listener: () => void): void };
    Object.defineProperty(window, "__hakubaMap", {
      configurable: true,
      get: () => map,
      set: (made: typeof map) => {
        map = made;
        const moves = { count: 0 };
        Object.assign(window, { __moves: moves });
        map.on("movestart", () => moves.count++);
      },
    });
  });
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
  await page.waitForTimeout(3_000); // longer than any camera move
  const moves = await page.evaluate(
    () => (window as unknown as { __moves: { count: number } }).__moves.count,
  );
  expect(moves).toBe(0);
});

// #260: a slow moment shouldn't flatten the table for good
for (const [hours, view] of [
  [23, "field"],
  [25, "table"],
] as const)
  test(`${hours} hours after that verdict the ${view} opens`, async ({
    page,
  }) => {
    await page.addInitScript((ago) => {
      localStorage.setItem("hakuba:table-look", `slow@${Date.now() - ago}`);
      // no fly-in: this browser would be judged slow again on it
      localStorage.setItem("hakuba:table-seen", "1");
    }, hours * 3_600_000);
    await page.goto("/");
    // the server's page always says "table": wait for what only the browser adds
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
    const main = page.locator("main");
    expect(await main.getAttribute("data-table-look")).toBe(
      view === "field" ? "slow" : "auto",
    );
    expect(await main.getAttribute("data-map-view")).toBe(view);
  });
