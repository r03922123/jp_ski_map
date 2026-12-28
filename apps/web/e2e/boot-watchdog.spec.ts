import { expect, type Page, test } from "@playwright/test";

/**
 * Issue #312, R1: a script that doesn't arrive left the page on "Loading the mountains…" for
 * ever, as React never started. The watchdog in the HTML (src/lib/boot-watchdog.ts) reloads
 * once, then shows a button.
 */
const CHUNKS = "**/_next/static/**/*.js*";
const screen = (page: Page) => page.locator("[data-boot-failed]");
const started = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__hakubaStarted === true), {
      timeout: 45_000,
    })
    .toBe(true);

/** Every load of the page itself, so a loop of reloads shows. */
function countLoads(page: Page) {
  const loads = { n: 0 };
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.n++;
  });
  return loads;
}

/** The scripts React needs to start: the ones the HTML itself names. */
async function bootChunks(page: Page, path = "/") {
  const html = await (await page.request.get(path)).text();
  const all = [...html.matchAll(/<script src="([^"]+)"([^>]*)>/g)]
    .filter(([, , rest]) => !/nomodule/i.test(rest))
    .map(([, src]) => src);
  expect(all.length).toBeGreaterThan(2);
  return all;
}
const isAt = (path: string) => (url: URL) =>
  url.pathname + url.search === path || url.pathname === path;

for (const [name, viewport] of Object.entries({
  desktop: { width: 1280, height: 720 },
  "phone 390": { width: 390, height: 844 },
}))
  test.describe(`a script that fails (${name})`, () => {
    test.use({ viewport });
    test.setTimeout(120_000);

    test("refused once: the page reloads itself and starts", async ({
      page,
    }) => {
      const loads = countLoads(page);
      // a burst of 403s, as seen on production (R16)
      await page.route(CHUNKS, (r) =>
        loads.n > 1 ? r.fallback() : r.fulfill({ status: 403 }),
      );
      await page.goto("/", { waitUntil: "commit" });
      await expect.poll(() => loads.n, { timeout: 20_000 }).toBe(2);
      await started(page);
      await expect(screen(page)).toHaveCount(0);
      expect(loads.n).toBe(2);
      // the next failure in this tab gets its own reload
      await expect
        .poll(() =>
          page.evaluate(() => sessionStorage.getItem("hakuba:boot-reloaded")),
        )
        .toBeNull();
    });

    for (const how of ["403", "network error"] as const)
      test(`refused every time (${how}): one reload, then a button that works`, async ({
        page,
      }) => {
        const loads = countLoads(page);
        const chunk = isAt((await bootChunks(page)).at(-1) ?? "");
        await page.route(chunk, (r) =>
          how === "403" ? r.fulfill({ status: 403 }) : r.abort(),
        );
        await page.goto("/", { waitUntil: "commit" });
        await expect(screen(page)).toBeVisible({ timeout: 30_000 });
        await expect(screen(page)).toContainText("The map didn’t load");
        await expect(screen(page)).toContainText("地図を読み込めませんでした");
        const button = page.getByRole("button", {
          name: "Reload · 再読み込み",
        });
        await expect(button).toBeInViewport({ ratio: 1 });
        await page.waitForTimeout(5_000);
        expect(loads.n).toBe(2);

        // still refused: the button brings the screen back, not a loop
        await button.click();
        await expect.poll(() => loads.n).toBe(3);
        await expect(screen(page)).toBeVisible({ timeout: 30_000 });
        await page.waitForTimeout(3_000);
        expect(loads.n).toBe(3);

        await page.unroute(chunk);
        await button.click();
        await started(page);
        await expect(screen(page)).toHaveCount(0);
        expect(loads.n).toBe(4);
      });

    test("the map's own script refused: Try again fetches it anew", async ({
      page,
    }) => {
      const loads = countLoads(page);
      const boot = await bootChunks(page);
      let refuse = true;
      // React runs without these, so error.tsx speaks and the watchdog stays out of it
      await page.route(CHUNKS, (r) => {
        const { pathname, search } = new URL(r.request().url());
        return refuse && !boot.some((c) => c === pathname + search)
          ? r.fulfill({ status: 403 })
          : r.fallback();
      });
      await page.goto("/", { waitUntil: "commit" });
      const again = page.getByRole("button", { name: "Try again" });
      await expect(again).toBeVisible({ timeout: 45_000 });
      await page.waitForTimeout(3_000);
      expect(loads.n).toBe(1);
      await expect(screen(page)).toHaveCount(0);
      refuse = false;
      await again.click();
      await expect(page.locator(".maplibregl-canvas")).toBeAttached({
        timeout: 45_000,
      });
      expect(loads.n).toBe(2);
    });
  });

test("a script that never answers: a minute's patience, and a late start still counts", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const loads = countLoads(page);
  let answer = () => {};
  const held = new Promise<void>((go) => {
    answer = go;
  });
  const boot = await bootChunks(page);
  const chunk = boot.at(-1) ?? "";
  await page.route(isAt(chunk), async (r) => {
    await held;
    await r.fallback().catch(() => {}); // the first page's request went with it
  });
  // counted out here: the clock held below takes the page's own timings with it
  let arrived = new Set<string>();
  page.on("request", (r) => {
    if (r.isNavigationRequest()) arrived = new Set();
  });
  page.on("requestfinished", (r) => {
    const { pathname, search } = new URL(r.url());
    arrived.add(pathname + search);
  });
  const othersIn = () =>
    expect
      .poll(() => boot.filter((c) => !arrived.has(c)), { timeout: 20_000 })
      .toEqual([chunk]);
  await page.clock.install();
  await page.goto("/", { waitUntil: "commit" });
  await othersIn();
  await page.clock.runFor(50_000);
  expect(loads.n).toBe(1);
  await expect(screen(page)).toHaveCount(0);
  await page.clock.runFor(15_000);
  await expect.poll(() => loads.n).toBe(2);

  await othersIn();
  await page.clock.runFor(65_000);
  await expect(screen(page)).toBeVisible();
  answer();
  await started(page);
  await page.clock.runFor(2_000);
  await expect(screen(page)).toHaveCount(0);
  expect(loads.n).toBe(2);
});

test("no memory of the reload (storage blocked): the button at once, no loop", async ({
  page,
}) => {
  const loads = countLoads(page);
  await page.addInitScript(() =>
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    }),
  );
  await page.route(CHUNKS, (r) => r.fulfill({ status: 403 }));
  await page.goto("/", { waitUntil: "commit" });
  await expect(screen(page)).toBeVisible({ timeout: 20_000 });
  expect(loads.n).toBe(1);
});

for (const path of ["/parchment", "/privacy"])
  test(`${path} is left as it was`, async ({ page }) => {
    const loads = countLoads(page);
    await page.route(CHUNKS, (r) => r.fulfill({ status: 403 }));
    await page.goto(path, { waitUntil: "commit" });
    await page.waitForTimeout(4_000);
    expect(loads.n).toBe(1);
    await expect(screen(page)).toHaveCount(0);
  });
