import { expect, type Page, test } from "@playwright/test";
import { open } from "./fixed-day";
import { GPU, tableSeen } from "./table-state";

/** The app opens on the table alone (SPEC-hakuba-table T9), drawn by the Mac's GPU. */
test.skip(process.platform !== "darwin", "needs the Mac's graphics");
test.use({
  ...GPU,
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

const main = (page: Page) => page.locator("main");
const today = (page: Page) =>
  page.getByRole("button", { name: "Search · Today" });
const rows = (page: Page) => page.locator("[data-snow-row]");
const noPanels = async (page: Page) => {
  await expect(main(page)).toHaveAttribute("data-immersed", "true");
  await expect(page.locator("[data-sheet]")).toBeHidden();
  await expect(page.locator("[data-trip-header]")).toBeHidden();
};

for (const [name, viewport] of Object.entries({
  phone: { width: 402, height: 696 },
  desktop: { width: 1280, height: 800 },
})) {
  test.describe(name, () => {
    test.use({
      viewport,
      isMobile: name === "phone",
      hasTouch: name === "phone",
    });

    test("opens on the table, with no panel and a bare address", async ({
      page,
    }) => {
      await open(page);
      await noPanels(page);
      await expect(today(page)).toBeInViewport();
      expect(new URL(page.url()).search).toBe("");
      expect(new URL(page.url()).pathname).toBe("/");
    });

    test("the panels come when asked for: the next bus, and the resorts by depth", async ({
      page,
    }) => {
      await open(page);
      await today(page).click();
      const buses = page.locator("[data-right-now-departures]");
      await expect(buses).toBeInViewport();
      await expect(buses.locator("[data-departure-mins]")).toHaveCount(1);
      await expect(rows(page)).toHaveCount(10);
      await expect(rows(page).first()).toBeInViewport();
      await expect(rows(page).first()).toContainText("Happo-One");
      await expect(rows(page).first()).toContainText("120 cm");
      // closed since the fixture's eighth: last, whatever their depth
      await expect(rows(page).nth(7)).toContainText("Closed");
    });

    test("a resort of the list is looked at on the table, and closing it leaves the table", async ({
      page,
    }) => {
      await open(page);
      await today(page).click();
      await rows(page).first().getByRole("button").click();
      await expect(page.locator("[data-map-card]")).toBeInViewport();
      await noPanels(page);
      await expect(page).toHaveURL(/\/\?area=happo-one$/);
      await page.getByRole("button", { name: "Whole valley" }).click();
      await expect(page.locator("[data-map-card]")).toHaveCount(0);
      await noPanels(page);
      expect(new URL(page.url()).search).toBe("");
    });

    test("a resort found by search is looked at on the table too", async ({
      page,
    }) => {
      await open(page);
      await today(page).click();
      await page.getByRole("combobox").first().fill("Cortina");
      await page
        .getByRole("option", { name: /Cortina Snow Resort/ })
        .first()
        .click();
      await expect(page.locator("[data-map-card]")).toBeInViewport();
      await noPanels(page);
      await expect(page).toHaveURL(/\/\?area=cortina$/);
    });

    test("All buses opens the board from the same start", async ({ page }) => {
      await open(page);
      await today(page).click();
      await page.getByRole("button", { name: "All buses" }).click();
      await expect(page).toHaveURL(/from=36\.69568.*mode=bus/);
      await expect(page.getByRole("tab", { name: /bus/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(main(page)).not.toHaveAttribute("data-immersed");
    });

    test("a trip's link opens on its trip, not on the table", async ({
      page,
    }) => {
      await page.goto("/?from=36.694,137.869&mode=walk&resort=happo-one");
      await expect(main(page)).toHaveAttribute("data-map-view", "field");
      await expect(main(page)).not.toHaveAttribute("data-immersed");
      await expect(page).toHaveURL(/mode=walk&resort=happo-one/);
      await expect(page.locator("[data-sheet]")).toBeVisible();
    });
  });
}

test.describe("where the user is", () => {
  test.use({
    viewport: { width: 402, height: 696 },
    isMobile: true,
    hasTouch: true,
    permissions: ["geolocation"],
    geolocation: { latitude: 36.6983, longitude: 137.8619 },
  });

  test("a resort's Go here starts there, without asking again", async ({
    page,
  }) => {
    await open(page);
    await today(page).click();
    await expect(page.getByText(/from where you are/)).toBeVisible();
    await rows(page).first().getByRole("button").click();
    await page.getByRole("button", { name: "Go here" }).click();
    await expect(page.getByRole("combobox", { name: /^From/ })).toHaveValue(
      "Your location",
    );
    await expect(main(page)).not.toHaveAttribute("data-route-points", "0", {
      timeout: 15_000,
    });
    // Back is out of the trip, start and all
    await page.goBack();
    await noPanels(page);
    await expect
      .poll(() => new URL(page.url()).searchParams.get("from"))
      .toBeNull();
  });
});
