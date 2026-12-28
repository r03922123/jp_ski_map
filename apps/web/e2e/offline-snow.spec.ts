import { expect, type Page, test } from "@playwright/test";
import { fixDay } from "./fixed-day";

// Issue #312, R2, R7, R10, R11, U3: how old the snow on screen is, and what is there with no signal.
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const banner = (page: Page) => page.locator("[data-offline-banner]");
const list = (page: Page) => page.locator("[data-right-now-snow]");
const row = (page: Page, id: string) => page.locator(`[data-snow-row='${id}']`);

/** The home panel with the snow list in it; a phone's low sheet hides the list. */
async function home(page: Page) {
  await fixDay(page);
  // the page reads the clock once a minute (use-now.ts), as long as a whole test may take in CI.
  // After fixDay: its clock brings a setInterval of its own
  await page.addInitScript(() => {
    const every = window.setInterval;
    window.setInterval = ((
      run: TimerHandler,
      ms?: number,
      ...args: unknown[]
    ) => every(run, ms === 60_000 ? 500 : ms, ...args)) as typeof setInterval;
  });
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
  await expect(row(page, "happo-one").locator("[data-depth]")).toHaveText(
    "120",
  );
}

for (const [name, viewport] of [
  ["phone 390", PHONE],
  ["desktop 1280", DESKTOP],
] as const)
  test.describe(name, () => {
    test.use({ viewport });

    test("offline three days on, the snow says its own day and is nobody's today", async ({
      page,
      context,
    }, testInfo) => {
      await home(page);
      await expect(list(page).locator("h2")).toHaveText("Today's snow");
      const depths = await page.locator("[data-depth]").allTextContents();
      await context.setOffline(true);
      // the reports' own times (07:30 to 07:38), not when anything was fetched (08:30)
      await expect(banner(page)).toHaveText("Offline · snow as of 07:30–07:38");

      await page.clock.setFixedTime(new Date("2026-12-26T08:30:00+09:00"));
      await expect(banner(page)).toHaveText(
        "Offline · snow as of 23 Dec 07:30–07:38",
      );
      await expect(list(page).locator("h2")).toHaveText("Last reported snow");
      await expect(row(page, "happo-one")).toContainText("23 Dec 07:30");
      await expect(row(page, "happo-one")).not.toContainText("today");
      // marked, never changed
      expect(await page.locator("[data-depth]").allTextContents()).toEqual(
        depths,
      );
      // the source is whole even beside a date
      const cut = await page
        .locator("[data-row-source]")
        .evaluateAll((all) =>
          all.some((el) => el.scrollWidth > el.clientWidth),
        );
      expect(cut).toBe(false);
      const box = await banner(page).locator("span").boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= viewport.width).toBe(
        true,
      );
      expect(box?.height).toBeLessThan(28); // one line
      await page.screenshot({ path: testInfo.outputPath("three-days.png") });
    });

    test("a report over 90 minutes old is marked across its row, beside its source", async ({
      page,
    }, testInfo) => {
      await home(page);
      const happo = row(page, "happo-one");
      const stale = happo.locator("[data-stale]");
      await expect(stale).toHaveCount(0);
      await expect(happo.locator("[data-row-source]")).toHaveText(
        "hakubavalley.com",
      );
      // the time is never what gives way
      const cut = await page
        .locator("[data-snow-row] time")
        .evaluateAll((all) =>
          all.some((el) => {
            const name = el.closest("button > span")?.getBoundingClientRect();
            return !name || el.getBoundingClientRect().right > name.right + 1;
          }),
        );
      expect(cut).toBe(false);
      await page.screenshot({ path: testInfo.outputPath("fresh.png") });

      await page.clock.setFixedTime(new Date("2026-12-23T09:01:00+09:00"));
      await expect(stale).toHaveCount(3);
      await expect(
        happo.getByRole("img", { name: "Older than 90 minutes" }),
      ).toBeVisible();
      await expect(row(page, "tsugaike").locator("[data-stale]")).toHaveCount(
        0, // 07:34: 87 minutes
      );
      await page.screenshot({ path: testInfo.outputPath("stale.png") });
    });
  });

test.describe("under the service worker", () => {
  test.skip(process.env.E2E_PROD !== "1", "needs a production build");
  test.use({ serviceWorkers: "allow", viewport: PHONE });

  const controlled = async (page: Page, url: string) => {
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
      .toBe(true);
    await page.reload();
  };

  test("offline, a page never opened says so at its own address, and the map still opens", async ({
    page,
    context,
  }, testInfo) => {
    await controlled(page, "/");
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 30_000,
    });
    await context.setOffline(true);
    await page.goto("/parchment");
    await expect(page.getByRole("heading")).toHaveText(
      "This page isn't saved for offline",
    );
    expect(new URL(page.url()).pathname).toBe("/parchment");
    await page.screenshot({ path: testInfo.outputPath("not-saved.png") });
    await page.getByRole("link", { name: /Open the map/ }).click();
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 30_000,
    });
    await page.goto("/?area=happo-one");
    await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
      timeout: 30_000,
    });
  });

  test("a season of bus searches leaves 60 answers, and one shell a build", async ({
    page,
  }) => {
    await controlled(page, "/");
    const kept = await page.evaluate(async () => {
      for (let i = 0; i < 80; i++)
        await fetch(`/api/resorts?probe=${i}`).then((r) => r.text());
      await fetch("/api/resorts?probe=25").then((r) => r.text());
      await fetch("/api/resorts?probe=80").then((r) => r.text());
      await new Promise((r) => setTimeout(r, 500));
      const cache = await caches.open("hakuba-data-v2");
      const urls = (await cache.keys()).map((r) => new URL(r.url));
      return {
        varied: urls.filter((u) => u.search !== "").length,
        again: urls.some((u) => u.search === "?probe=25"),
        base: urls.some((u) => u.pathname === "/api/resorts" && !u.search),
        shells: (await caches.keys()).filter((k) => k.includes("shell")),
      };
    });
    expect(kept.varied).toBeLessThanOrEqual(60);
    expect(kept).toMatchObject({ again: true, base: true });
    expect(kept.shells).toHaveLength(1);
    expect(kept.shells[0]).not.toMatch(/v3|dev|undefined/);
  });
});
