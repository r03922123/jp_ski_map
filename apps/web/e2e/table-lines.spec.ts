import { expect, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { atRest, drawn, framedLine } from "./ski-line-taps";
import { GPU, tableSeen } from "./table-state";

/**
 * Picking a run or lift close up on the table (SPEC-ski-runs v1.6), on the part of an iPhone
 * that Safari leaves a page: the lower the map, the closer its lines lie together.
 */
test.use({
  ...GPU,
  viewport: { width: 402, height: 714 },
  hasTouch: true,
  isMobile: true,
  contextOptions: { reducedMotion: "reduce" },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

// each lies under another run or lift, whose card a tap on it used to open
for (const [resort, name] of [
  ["happo-one", "国際第１ペア"],
  ["happo-one", "国際第3ペア(B線)"],
  ["tsugaike", "丸山第一クワッドリフト"],
  ["norikura", "アルプス第8ペアリフト"],
])
  test(`a tap on ${name} opens it or offers it, and its card leaves it in view`, async ({
    page,
  }) => {
    devOnly("reads the map through window.__hakubaMap");
    test.setTimeout(120_000);
    await page.goto(`/?area=${resort}`);
    await expect(page.locator("[data-map-card]")).toBeVisible();
    const points = await framedLine(page, name);
    const middle = points[Math.floor(points.length / 2)];
    await page.touchscreen.tap(middle.x, middle.y);

    const card = page.getByRole("group", { name });
    const offer = page
      .getByRole("group", { name: "Which one?" })
      .getByRole("button", { name });
    await expect(card.or(offer)).toBeVisible();
    if (await offer.isVisible()) await offer.click();
    await expect(card).toBeVisible();

    // the camera waits for the card to settle, then moves
    await page.waitForTimeout(700);
    await atRest(page);
    const top = (await card.boundingBox())?.y ?? 0;
    const framed = await drawn(page, name);
    const [xs, ys] = [framed.map((p) => p.x), framed.map((p) => p.y)];
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(402);
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(Math.max(...ys)).toBeLessThan(top);
  });
