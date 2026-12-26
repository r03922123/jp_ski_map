import { crc32, deflateSync } from "node:zlib";
import {
  devices,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { fixDay } from "./fixed-day";
import { tableSeen } from "./table-state";

/**
 * SPEC-share-cards on an emulated iPhone: 390 × 844, touch, three pixels to a point. Runs in
 * Chromium and, where it is installed, in WebKit (--project=webkit).
 *
 * CI has no snow sources (SPEC-e2e-ci), so there the day is fixed and a blank picture of the
 * card's size stands in for it. Anywhere else the server draws the real one.
 */
const { defaultBrowserType: _, ...iphone } = devices["iPhone 14"];
test.use({
  ...iphone,
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
  serviceWorkers: "block",
});

/** A blank PNG of a card's size. */
function blank(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // bits a pixel, in greys
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test.beforeEach(async ({ page }) => {
  if (!process.env.CI) return;
  await fixDay(page);
  await page.route("**/card/*?*", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: route.request().url().includes("format=story")
        ? blank(1080, 1920)
        : blank(1080, 1350),
    }),
  );
});

/** All of it on the screen, big enough for a finger, and nothing else lying over it. */
async function reachable(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing to tap");
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  const covered = await target.evaluate((el) => {
    const { left, top, width: w, height: h } = el.getBoundingClientRect();
    return [0.15, 0.5, 0.85].some(
      (at) =>
        !el.contains(document.elementFromPoint(left + w * at, top + h * at)),
    );
  });
  expect(covered).toBe(false);
}

/** The picture is whole and sharp in the sheet, in its own proportions. */
async function drawn(page: Page, shape: "feed" | "story", ratio: number) {
  const picture = page.locator(`[data-share-picture='${shape}']`);
  await expect(picture).toBeVisible({ timeout: 20_000 });
  const seen = await picture.evaluate(async (el) => {
    const img = el as HTMLImageElement;
    await img.decode();
    const { left, right, top, bottom, width, height } =
      img.getBoundingClientRect();
    return {
      natural: img.naturalWidth / img.naturalHeight,
      shown: width / height,
      pixelsPerPoint: img.naturalWidth / width,
      inside:
        left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight,
      sideways: document.documentElement.scrollWidth - innerWidth,
      dpr: devicePixelRatio,
    };
  });
  expect(seen.dpr).toBe(3);
  expect(seen.natural).toBeCloseTo(ratio, 2);
  expect(seen.shown).toBeCloseTo(ratio, 1);
  expect(seen.pixelsPerPoint).toBeGreaterThanOrEqual(3);
  expect(seen.inside).toBe(true);
  expect(seen.sideways).toBeLessThanOrEqual(0);
}

test("a resort's card: tap Share, choose a shape, hand it to the phone", async ({
  page,
}) => {
  // the emulated browser has no share sheet: this one keeps what it is handed
  await page.addInitScript(() => {
    const kept: { name: string; type: string; size: number }[] = [];
    Object.assign(window, { __shared: kept });
    Object.defineProperty(navigator, "canShare", {
      value: (d?: ShareData) => !!d?.files?.length,
    });
    Object.defineProperty(navigator, "share", {
      value: async (d: ShareData) => {
        for (const { name, type, size } of d.files ?? [])
          kept.push({ name, type, size });
      },
    });
  });
  await page.goto("/?area=happo-one");
  const open = page.locator("[data-share-card='happo-one']");
  await reachable(page, open);
  await open.tap();

  const sheet = page.getByRole("dialog", { name: "Share snow card" });
  await drawn(page, "feed", 4 / 5);
  const share = sheet.getByRole("button", { name: "Share", exact: true });
  for (const control of [
    sheet.getByRole("button", { name: "Post 4:5" }),
    sheet.getByRole("button", { name: "Story 9:16" }),
    share,
    sheet.getByRole("link", { name: "Save image" }),
    sheet.getByRole("button", { name: "Close" }),
  ])
    await reachable(page, control);
  // one line each
  expect(
    (await sheet.getByRole("link", { name: "Save image" }).boundingBox())
      ?.height,
  ).toBeLessThan(50);
  await page.screenshot({ path: test.info().outputPath("resort-feed.png") });

  // the 4:5 picture is never up as the 9:16 one, not even until the next is drawn
  await page.evaluate(() => {
    const wrong: string[] = [];
    Object.assign(window, { __wrong: wrong });
    new MutationObserver(() => {
      const img = document.querySelector<HTMLImageElement>(
        "[data-share-picture='story']",
      );
      if (img?.naturalHeight && img.naturalWidth / img.naturalHeight > 0.6)
        wrong.push(`${img.naturalWidth}×${img.naturalHeight}`);
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
    });
  });
  await sheet.getByRole("button", { name: "Story 9:16" }).tap();
  await drawn(page, "story", 9 / 16);
  expect(
    await page.evaluate(
      () => (window as unknown as { __wrong: string[] }).__wrong,
    ),
  ).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("resort-story.png") });
  await share.tap();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __shared: object[] }).__shared,
      ),
    )
    .toEqual([
      {
        name: "hakuba-happo-one-story.png",
        type: "image/png",
        size: expect.any(Number),
      },
    ]);

  // the phone's Back closes the sheet and leaves the resort's card
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(open).toBeVisible();
});

test.describe("the bare table", () => {
  test.use({
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full")),
  });

  test("the valley's Share is beside Search, and a tap outside closes its sheet", async ({
    page,
  }) => {
    // the table's look, not its mountains: drawn on the CPU they hold the page for 20 s
    await page.route(/tiles\.openfreemap\.org|\/map\/.*pmtiles/, (r) =>
      r.abort(),
    );
    await page.goto("/");
    const open = page.locator("[data-share-card='valley']");
    await reachable(page, open);
    await reachable(page, page.locator("[data-panels-back]"));
    await page.screenshot({ path: test.info().outputPath("table.png") });
    await open.tap();
    await drawn(page, "feed", 4 / 5);
    await page.screenshot({ path: test.info().outputPath("valley-feed.png") });
    await page.touchscreen.tap(195, 12);
    await expect(
      page.getByRole("dialog", { name: "Share snow card" }),
    ).toBeHidden();
    await expect(open).toBeVisible();
  });

  test("Share covers none of the map's own buttons, on any phone", async ({
    page,
  }) => {
    await page.route(/tiles\.openfreemap\.org|\/map\/.*pmtiles/, (r) =>
      r.abort(),
    );
    for (const locale of ["en", "ja"]) {
      await page.addInitScript(
        (l) => localStorage.setItem("hakuba:locale", l),
        locale,
      );
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("[data-share-card='valley']")).toBeVisible();
      // below 640 px of height the map's buttons are a row, level with Share
      for (const [width, height] of [
        [320, 568],
        [360, 640],
        [375, 553],
        [390, 664],
        [430, 600],
        [667, 375],
      ]) {
        await page.setViewportSize({ width, height });
        await expect
          .poll(
            () =>
              page.evaluate(() => {
                const share = document.querySelector(
                  "[data-share-card='valley']",
                );
                const others = document.querySelectorAll(
                  "[data-map-buttons] > button, [data-panels-back]",
                );
                /** What lies on top at a button's middle and both its ends. */
                const onTop = (el: Element) => {
                  const r = el.getBoundingClientRect();
                  return [r.left + 4, (r.left + r.right) / 2, r.right - 4].map(
                    (x) => document.elementFromPoint(x, (r.top + r.bottom) / 2),
                  );
                };
                return {
                  others: others.length,
                  underShare: [...others]
                    .filter((el) => onTop(el).some((e) => share?.contains(e)))
                    .map((el) => el.getAttribute("aria-label")),
                  shareWhole:
                    !!share && onTop(share).every((e) => share.contains(e)),
                };
              }),
            {
              message: `${locale} ${width}×${height}`,
              timeout: 20_000, // a resize redraws the table, on the CPU here
            },
          )
          .toEqual({ others: 4, underShare: [], shareWhole: true });
      }
    }
  });
});
