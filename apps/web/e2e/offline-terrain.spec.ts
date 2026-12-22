import { expect, test } from "@playwright/test";

// Phase 2 acceptance: opened with no signal, the map still shows the mountains, and the page
// says how old its data is. The terrain is saved once the page is idle (public/sw.js).
// Against `next start` only (E2E_PROD=1): the dev server's own scripts don't start offline.
test.use({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });

const DEM = "s3.amazonaws.com/elevation-tiles-prod/terrarium";

test("offline, the saved terrain is drawn and the banner dates the data", async ({
  page,
  context,
}, testInfo) => {
  test.skip(process.env.E2E_PROD !== "1", "needs a production build");
  test.setTimeout(90_000);
  const loaded = page.locator("main[data-map-loaded='true']");
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  // the whole valley, not just the tiles this view asked for
  await expect
    .poll(
      () =>
        page.evaluate(async (dem) => {
          const saved = await (await caches.open("hakuba-tiles-v2")).keys();
          return saved.filter((r) => r.url.includes(dem)).length;
        }, DEM),
      { timeout: 40_000 },
    )
    .toBeGreaterThanOrEqual(40);
  await page.reload(); // now under the service worker, which keeps the app's own files
  await expect(loaded).toBeAttached({ timeout: 30_000 });

  await context.setOffline(true);
  const terrain: { status: number; saved: boolean }[] = [];
  page.on("response", (r) => {
    if (r.url().includes(DEM))
      terrain.push({ status: r.status(), saved: r.fromServiceWorker() });
  });
  await page.reload();
  await expect(loaded).toBeAttached({ timeout: 30_000 });
  await expect(page.locator("[data-offline-banner]")).toContainText(
    /\d{2}:\d{2}/,
  );
  await expect.poll(() => terrain.length).toBeGreaterThan(0);
  expect(terrain.filter((t) => t.status !== 200 || !t.saved)).toEqual([]);
  await testInfo.attach("offline", {
    body: await page.screenshot({ path: testInfo.outputPath("offline.png") }),
    contentType: "image/png",
  });
});
