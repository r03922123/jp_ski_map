import { devices, expect, test } from "@playwright/test";
import { fixDay } from "./fixed-day";
import { at, labels, scale, sheet } from "./parchment";

// SPEC-parchment-map on an emulated iPhone, 390 × 844 with touch. A check of its own in CI.
const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
test.use({ ...iphone, viewport: { width: 390, height: 844 } });

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await fixDay(page);
});

test("the whole valley: every lift, the three lakes, and ink only for a report", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  await expect(page.locator("[data-ink-ground] path").first()).toBeAttached();
  await expect(page.locator("[data-ink-lift]")).toHaveCount(92);
  for (const lake of ["Lake Aoki", "Lake Nakatsuna", "Lake Kizaki"])
    await expect(
      page.locator(".pm-name").filter({ hasText: lake }),
    ).toBeVisible();
  const ink = (id: string) => page.locator(`[data-ink-resort='${id}']`);
  await expect(ink("happo-one")).toHaveAttribute("data-snow-ink", "1.00");
  await expect(ink("jigatake")).toHaveAttribute("data-snow-ink", "none");
  await page.locator("[data-go-level='area']").tap();
  await at(page, "area");
  await expect(page.locator("[data-way='link']").first()).toBeAttached();
  await expect(page.locator("[data-ink-station]")).toHaveCount(2 * 92);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("a tap on a resort brings it above its card, and the valley is one tap away", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  const first = await scale(page);
  await labels(page).and(page.locator("[data-parchment-resort='goryu']")).tap();
  await at(page, "resort");
  expect(await scale(page)).toBeGreaterThan(first * 3);
  const card = await page.locator("[data-ink-card='goryu']").boundingBox();
  // the resort's lifts are in the part of the map the card leaves free
  const lifts = await page
    .locator("[data-ink-resort='goryu'] [data-ink-lift]")
    .evaluateAll((all) => all.map((g) => g.getBoundingClientRect().toJSON()));
  expect(lifts.length).toBe(11);
  for (const b of lifts) {
    expect(b.top).toBeGreaterThanOrEqual(0);
    expect(b.bottom).toBeLessThanOrEqual((card?.y ?? 0) + 2);
    expect(b.left).toBeGreaterThanOrEqual(0);
    expect(b.right).toBeLessThanOrEqual(390);
  }
  await page.getByRole("button", { name: "Close" }).tap();
  await expect(page.locator("[data-ink-card]")).toHaveCount(0);
  await at(page, "resort"); // still there, now to look at
  await page.locator("[data-go-level='valley']").tap();
  await at(page, "valley");
  expect(errors).toEqual([]);
});

test("two fingers zoom the map, not the page", async ({ page }) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  const first = await scale(page);
  const box = await sheet(page).boundingBox();
  if (!box) throw new Error("no sheet");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", d: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd"
          ? []
          : [
              { x: x - d, y, id: 1 },
              { x: x + d, y, id: 2 },
            ],
    });
  await touch("touchStart", 30);
  for (let d = 40; d <= 120; d += 10) await touch("touchMove", d);
  await touch("touchEnd", 0);
  await expect.poll(() => scale(page)).toBeGreaterThan(first * 2.5);
  expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
});
