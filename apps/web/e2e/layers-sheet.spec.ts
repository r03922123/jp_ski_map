import { expect, type Page, test } from "@playwright/test";
import { GPU, tableSeen } from "./table-state";

// SPEC-hakuba-table T11: on a phone the layers are a sheet from the bottom edge, and the
// language is on its foot. With bus lines on, the old pop-up had it below its own fold.
test.use({
  ...GPU,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

// the table is drawn on the CPU in CI
test.setTimeout(90_000);

const NAME = /^(Map layers|地図レイヤー)$/;
const layers = (page: Page) => page.getByRole("button", { name: NAME });
const panel = (page: Page) => page.getByRole("group", { name: NAME });

async function open(page: Page) {
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
  await layers(page).tap();
  await expect(panel(page)).toBeVisible();
}

/** The panel's controls that can't be seen whole, and tapped, without scrolling. */
const outOfSight = (page: Page) =>
  panel(page).evaluate((box) => {
    const out: string[] = [];
    for (const el of box.querySelectorAll("button, select")) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue; // the language already in use
      const seen = [
        [r.left + 2, r.top + 2],
        [r.right - 2, r.bottom - 2],
        [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
      ].every(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        // a corner may be rounded away: then its own row is under the point
        return (
          hit && (el.contains(hit) || hit.contains(el)) && box.contains(hit)
        );
      });
      if (!seen) out.push(el.textContent?.trim() || el.tagName);
    }
    return out;
  });

for (const [width, height] of [
  [390, 664],
  [390, 740],
  [390, 844],
  [320, 568],
])
  test(`every control is in sight at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    expect(await outOfSight(page)).toEqual([]);
    await page.getByRole("button", { name: "Bus lines" }).tap();
    await expect(page.getByLabel("Shuttle route")).toBeVisible();
    // a line chosen adds a sentence under the picker
    await page.getByLabel("Shuttle route").selectOption("e2");
    expect(await outOfSight(page)).toEqual([]);
    await page.getByRole("button", { name: "日本語" }).tap();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    expect(await outOfSight(page)).toEqual([]);
  });

test("the sheet lies on the bottom edge, clear of its own button", async ({
  page,
}) => {
  await open(page);
  const sheet = await panel(page).boundingBox();
  const button = await layers(page).boundingBox();
  expect(sheet?.x).toBe(0);
  expect(sheet?.width).toBe(390);
  expect((sheet?.y ?? 0) + (sheet?.height ?? 0)).toBeCloseTo(844, 0);
  expect((button?.y ?? 999) + (button?.height ?? 999)).toBeLessThan(
    sheet?.y ?? 0,
  );
  // the model stays in view above it
  expect(sheet?.y).toBeGreaterThanOrEqual(844 * 0.4);
  // the way back to the panels too
  await expect(
    page.getByRole("button", { name: "Search · Today" }),
  ).toBeVisible();
});

test("the number on the button is the layers that are on", async ({ page }) => {
  await open(page);
  const count = page.locator("[data-layer-count]");
  await expect(count).toHaveCount(0);
  await page.getByRole("button", { name: "Bus lines" }).tap();
  await expect(count).toHaveText("1");
  await page.getByRole("button", { name: "Cams", exact: true }).tap();
  await expect(count).toHaveText("2");
  // a switch leaves the sheet open; a projection closes it, for its legend
  await page.getByRole("button", { name: "New snow", exact: true }).tap();
  await expect(panel(page)).toHaveCount(0);
  await expect(count).toHaveText("3");
  await expect(layers(page)).toHaveAccessibleDescription("3 layers on");
});

test("Close, Escape, Back and a tap on the map all close it", async ({
  page,
}) => {
  await open(page);
  await panel(page).getByRole("button", { name: "Close" }).tap();
  await expect(panel(page)).toHaveCount(0);
  await expect(layers(page)).toBeFocused();
  await layers(page).tap();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(layers(page)).toBeFocused();
  await layers(page).tap();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await layers(page).tap();
  await expect(panel(page)).toBeVisible();
  await page.touchscreen.tap(60, 300);
  await expect(panel(page)).toHaveCount(0);
});

// a check on the live desktop site asked which of T11 is the phone's alone: only the sheet is
test.describe("a desktop window", () => {
  test.use({
    viewport: { width: 1024, height: 700 }, // small, for the table is drawn on the CPU in CI
    isMobile: false,
    hasTouch: false,
  });
  test.setTimeout(120_000);

  test("the pop-up has the groups, the foot, the count and Escape", async ({
    page,
  }) => {
    await page.goto("/");
    await layers(page).click();
    for (const name of ["On the table", "On the map", "Map look"])
      await expect(panel(page).getByText(name, { exact: true })).toBeInViewport(
        { ratio: 1 },
      );
    expect(await outOfSight(page)).toEqual([]);
    const count = page.locator("[data-layer-count]");
    await expect(count).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Bus lines" }).click();
    await expect(count).toHaveText("1");
    // Escape closes it whatever in it was clicked last
    await panel(page).getByRole("button", { name: "日本語" }).click();
    await panel(page).getByRole("button", { name: "EN" }).click();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await layers(page).click();
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
  });
});
