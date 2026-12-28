import { devices, expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { fixDay, settled } from "./fixed-day";
import { survivesTheLoss } from "./lose-context";
import { GPU, tableSeen } from "./table-state";

/** The 3D table on an emulated iPhone (issue #312: U5, R12). The engine is Chromium's. */
const { defaultBrowserType: _, ...IPHONE } = devices["iPhone 14"];
test.use({
  ...GPU,
  ...IPHONE,
  viewport: { width: 390, height: 844 },
  contextOptions: { reducedMotion: "reduce" },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});
test.setTimeout(120_000);

// a walk still being fetched at the end of a test would fail the run
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test.describe("the map's graphics were lost", () => {
  // a ninth of the phone's pixels, the same layout: at 3x it took CI all of its 120 s
  test.use({ deviceScaleFactor: 1 });

  test("the table comes back whole", async ({ page }) => {
    devOnly("loses the map's graphics through window.__hakubaMap");
    await survivesTheLoss(page);
  });
});

/** The names that show, and which of them lie over one another or a button. */
const names = (page: Page) =>
  page.evaluate(() => {
    const seen = (selector: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector))
        .map((el) => ({
          name: el.dataset.resortMarker ?? el.className.slice(0, 40),
          box: el.getBoundingClientRect(),
          shows: getComputedStyle(el).visibility === "visible",
        }))
        .filter(({ box, shows }) => shows && box.width > 0 && box.height > 0);
    const labels = seen("[data-resort-marker]");
    const all = [
      ...labels,
      ...seen(
        "[data-map-controls] > *, .maplibregl-ctrl-group, [data-trip-header], [data-guide-button], [data-sheet]",
      ),
    ];
    return {
      shown: labels.length,
      over: labels.flatMap((a, i) =>
        all
          .slice(i + 1)
          .filter(
            ({ box: b }) =>
              a.box.left < b.right - 1 &&
              a.box.right > b.left + 1 &&
              a.box.top < b.bottom - 1 &&
              a.box.bottom > b.top + 1,
          )
          .map((b) => `${a.name} over ${b.name}`),
      ),
    };
  });

async function removeDestination(page: Page) {
  devOnly("waits for the map through window.__hakubaMap");
  await fixDay(page);
  await page.goto("/?from=36.69736,137.85393&mode=walk&resort=happo-one");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Remove destination" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-map-view", "table");
  await settled(page);
}

test("every resort's name can be read once the destination is removed", async ({
  page,
}) => {
  await removeDestination(page);
  await expect
    .poll(() => names(page), { timeout: 30_000 })
    .toEqual({ shown: 10, over: [] });
});

test.describe("a phone too short for ten names", () => {
  test.use({ viewport: { width: 375, height: 667 } });
  test("leaves some out rather than lay them over one another", async ({
    page,
  }) => {
    await removeDestination(page);
    await expect
      .poll(async () => (await names(page)).over, { timeout: 30_000 })
      .toEqual([]);
    expect((await names(page)).shown).toBeGreaterThanOrEqual(5);
  });
});
