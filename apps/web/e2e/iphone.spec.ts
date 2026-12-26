import { devices, expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { framedLine } from "./ski-line-taps";
import { starBeforeGround, watchTheStar } from "./star-timing";
import { GPU, tableSeen } from "./table-state";

/**
 * The phone paths on an emulated iPhone: 390 x 844, touch, three device pixels to one, and
 * Safari's name (SPEC-e2e-ci). In CI it is a check of its own, so that a green one says which
 * width it covers. The engine is Chromium's unless the project says otherwise.
 */
const { defaultBrowserType: _, ...IPHONE } = devices["iPhone 14"];
const seen =
  (look: "full" | "flat") =>
  (
    { baseURL }: { baseURL?: string },
    use: (state: ReturnType<typeof tableSeen>) => Promise<void>,
  ) =>
    use(tableSeen(new URL(baseURL ?? "").origin, look));

test.use({ ...GPU, ...IPHONE, viewport: { width: 390, height: 844 } });
// three times three as many pixels, drawn on the CPU in CI
test.setTimeout(120_000);

const NAME = /^(Map layers|地図レイヤー)$/;
const layers = (page: Page) => page.getByRole("button", { name: NAME });
const panel = (page: Page) => page.getByRole("group", { name: NAME });
const search = (page: Page) =>
  page.getByRole("combobox", { name: "Search hotel or place" });

/** A finger that presses, moves and lifts. */
async function drag(
  page: Page,
  from: { x: number; y: number },
  dy: number,
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y === undefined ? [] : [{ x: from.x, y, id: 1 }],
    });
  await send("touchStart", from.y);
  for (let i = 1; i <= 8; i++) await send("touchMove", from.y + (dy * i) / 8);
  await send("touchEnd");
}

test("the emulation is the iPhone it says it is", async ({ page }) => {
  await page.goto("/");
  expect(
    await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      scale: devicePixelRatio,
      touch: navigator.maxTouchPoints > 0,
      iPhone: /iPhone/.test(navigator.userAgent),
    })),
  ).toEqual({ width: 390, height: 844, scale: 3, touch: true, iPhone: true });
});

test.describe("the flat map", () => {
  test.use({ storageState: seen("flat") });

  test("the layers sheet opens, stays under a drag, and closes", async ({
    page,
  }) => {
    await page.goto("/");
    await layers(page).tap();
    const sheet = panel(page);
    await expect(sheet).toBeVisible();
    // the page starts in the table's dark style, whose border makes the sheet 2 px taller
    await expect(page.locator("main[data-glass]")).toHaveCount(0, {
      timeout: 30_000,
    });
    const box = async () => {
      const b = await sheet.boundingBox();
      return b && { x: b.x, y: b.y, width: b.width, height: b.height };
    };
    const at = await box();
    if (!at) throw new Error("no sheet");
    expect(at.x).toBe(0);
    expect(at.width).toBe(390);
    expect(at.y + at.height).toBeCloseTo(844, 0);
    // it has no handle: a drag over it moves neither the sheet nor the map behind it
    const url = page.url();
    const from = { x: 195, y: at.y + 14 };
    await drag(page, from, 150);
    await drag(page, from, -150);
    await expect(sheet).toBeVisible();
    expect(await box()).toEqual(at);
    expect(page.url()).toBe(url);

    await sheet.getByRole("button", { name: "Close" }).tap();
    await expect(sheet).toHaveCount(0);
    // a tap on the map above it closes it too
    await layers(page).tap();
    await expect(sheet).toBeVisible();
    const bare = await page.evaluate(() => {
      for (let y = 120; y < innerHeight; y += 10)
        for (let x = 20; x < innerWidth; x += 10)
          if (document.elementFromPoint(x, y)?.matches(".maplibregl-canvas"))
            return { x, y };
      return null;
    });
    if (!bare) throw new Error("no map in sight above the sheet");
    await page.touchscreen.tap(bare.x, bare.y);
    await expect(sheet).toHaveCount(0);
  });

  test("the language is in sight, closed or open, in both languages", async ({
    page,
  }) => {
    /** The language buttons a finger can reach: whole, on the screen, under nothing. */
    const reachable = () =>
      page
        .getByRole("button", { name: /^(EN|English|日本語)$/ })
        .evaluateAll((all) =>
          all.flatMap((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
              r.x + r.width / 2,
              r.y + r.height / 2,
            );
            const whole =
              r.width >= 24 &&
              r.x >= 0 &&
              r.right <= innerWidth &&
              r.bottom <= innerHeight;
            return whole && hit && el.contains(hit) ? [el.textContent] : [];
          }),
        );
    const inSight = () =>
      expect
        .poll(async () => (await reachable()).length, { timeout: 30_000 })
        .toBeGreaterThan(0);
    await page.goto("/");
    await inSight();
    await layers(page).tap();
    await expect(panel(page)).toBeVisible();
    await inSight();
    await panel(page).getByRole("button", { name: "日本語" }).tap();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await inSight();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await inSight();
  });

  test("a search that fails says so, and Back works", async ({ page }) => {
    await page.route("**/api/places/suggest?*", (r) =>
      r.fulfill({ status: 502, json: { error: "upstream_unavailable" } }),
    );
    await page.goto("/");
    await search(page).tap();
    await search(page).fill("coffee near Happo");
    const says = page.getByRole("alert").filter({ hasText: /unavailable/ });
    await expect(says).toBeInViewport({ ratio: 1 });
    // with nothing lying over it
    await expect
      .poll(() =>
        says.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return e.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          );
        }),
      )
      .toBe(true);
    await page.getByRole("button", { name: "Back" }).tap();
    await expect(says).toHaveCount(0);
    await expect(search(page)).not.toBeFocused();
  });

  test("the search box shows the whole query", async ({ page }) => {
    await page.route("**/api/places/suggest?*", (r) => r.fulfill({ json: [] }));
    await page.goto("/");
    await search(page).tap();
    await search(page).pressSequentially("coffee near Happo");
    const box = await search(page).evaluate((e: HTMLInputElement) => ({
      cut: e.scrollWidth - e.clientWidth,
      from: e.scrollLeft,
    }));
    expect(box.cut).toBeLessThanOrEqual(0);
    expect(box.from).toBe(0);
  });
});

test.describe("the table", () => {
  test.use({ storageState: seen("full") });

  test("a saved star comes with the ground, on a load and a reload", async ({
    page,
  }) => {
    await watchTheStar(page);
    for (const load of [() => page.goto("/"), () => page.reload()]) {
      await load();
      await expect(page.locator("main[data-map-tiles='true']")).toBeAttached({
        timeout: 30_000,
      });
      await expect(page.locator(".maplibregl-canvas")).toHaveCSS(
        "opacity",
        "1",
        { timeout: 40_000 },
      );
      await expect(page.locator("[data-saved-marker]")).toBeVisible();
      expect(await starBeforeGround(page)).toEqual([]);
    }
  });

  for (const [what, name] of [
    ["lift", "国際第１ペア"],
    ["run", "パノラマコース"],
  ])
    test(`a tap on a ${what} opens it or offers it`, async ({ page }) => {
      devOnly("reads the map through window.__hakubaMap");
      await page.goto("/?area=happo-one");
      const points = await framedLine(page, name);
      const middle = points[Math.floor(points.length / 2)];
      await page.touchscreen.tap(middle.x, middle.y);
      const card = page.getByRole("group", { name });
      const offer = page
        .getByRole("group", { name: "Which one?" })
        .getByRole("button", { name })
        .first();
      await expect(card.or(offer).first()).toBeVisible({ timeout: 20_000 });
      if (await offer.isVisible()) await offer.tap();
      await expect(card).toBeVisible();
    });
});
