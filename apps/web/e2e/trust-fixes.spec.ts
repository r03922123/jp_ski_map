import { expect, type Page, test } from "@playwright/test";

// SPEC-web-app v1.45: what the feature test of 2026-12-28 found, where only a browser shows it.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

const FLAT = "/?from=36.69711,137.85393&mode=walk&resort=happo-one";

test("without WebGL 2 the page says why there is no map, and search still works", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return kind.startsWith("webgl")
        ? null
        : Reflect.apply(real, this, [kind, ...rest]);
    } as typeof real;
  });
  await page.goto("/");
  await expect(page.locator("[data-no-graphics]")).toContainText(
    "This browser can't draw the map.",
    { timeout: 30_000 },
  );
  await expect(page.getByText("Loading the mountains…")).toHaveCount(0);
});

const panel = (page: Page) => page.getByRole("group", { name: "Map layers" });

test("the flat map's layers have a switch for the hotels", async ({ page }) => {
  await page.goto(FLAT);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Map layers" }).tap();
  const hotels = panel(page).getByRole("button", { name: "Hotels" });
  await expect(hotels).toHaveAttribute("aria-pressed", "true");
  await hotels.tap();
  await expect(hotels).toHaveAttribute("aria-pressed", "false");
});

test("a line chosen under the parchment brings the map back into view", async ({
  page,
}) => {
  // no glide: on its way past, the map is in full view for a moment
  await page.emulateMedia({ reducedMotion: "reduce" });
  // CI has no snow: with this notice, the section round the map is taller than the screen
  await page.route("**/api/snow/resorts", (route) =>
    route.fulfill({ status: 502, json: {} }),
  );
  await page.goto("/parchment?open=1");
  await expect(page.locator(".pm-map > [role='alert']")).toBeVisible({
    timeout: 20_000,
  });
  const v2 = page.locator("[data-parchment-route='v2']");
  await v2.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await v2.tap();
  await expect(v2).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() =>
      page.locator(".pm-figure").evaluate((map) => {
        const { top, bottom } = map.getBoundingClientRect();
        return top >= -1 && bottom <= window.innerHeight + 1;
      }),
    )
    .toBe(true);
});
