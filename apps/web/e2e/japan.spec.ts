import { expect, type Page, test } from "@playwright/test";

// SPEC-japan-resorts. The catalogue and the lines are the API's own files; the reports and the
// forecast are fixed here, so that the test needs no snow source.
const RESORT = "niseko-united";
const AT = "2026-12-23T08:00:00+09:00";

async function open(page: Page, url = "/") {
  await page.route("**/api/japan/snow", (route) =>
    route.fulfill({
      json: {
        source: "Reported depth (Weathernews)",
        asOf: AT,
        resorts: [
          {
            resortId: RESORT,
            spots: [{ spotId: "31605", status: "mostly_open", depthCm: 180 }],
          },
        ],
      },
    }),
  );
  await page.route("**/api/japan/resorts/*/forecast", (route) =>
    route.fulfill({ status: 502, json: { error: "upstream" } }),
  );
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
}

for (const [name, use] of [
  ["desktop", { viewport: { width: 1280, height: 800 } }],
  [
    "phone",
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  ],
] as const) {
  test.describe(name, () => {
    test.use(use);

    test("search finds a resort outside the valley, and the button leads back", async ({
      page,
    }) => {
      const lines = page.waitForResponse("**/api/japan/ski-lines/JP-01");
      await open(page, "/?view=field");
      const search = page.getByRole("combobox", { name: /search/i });
      await search.fill("niseko united");
      await page
        .getByRole("option", { name: /Niseko United/ })
        .first()
        .click();

      const card = page.getByRole("group", { name: "Niseko United" });
      await expect(card).toContainText("Most runs open");
      await expect(card).toContainText("180");
      await expect(card).toContainText("Checked · Weathernews");
      await expect(card).not.toContainText("Updated · Weathernews");
      await expect(page).toHaveURL(/jp=niseko-united/);
      expect((await lines).ok()).toBe(true);
      // the map is there: it doesn't set off for a card closed within 250 ms (SHEET_SETTLE_MS)
      const back = page.getByRole("button", { name: "Back to Hakuba Valley" });
      await expect(back).toBeVisible();

      await card.getByRole("button", { name: "Close", exact: true }).click();
      await expect(page).not.toHaveURL(/jp=/);
      await back.click();
      await expect(
        page.getByRole("button", { name: "All ski resorts in Japan" }),
      ).toBeVisible();
      await expect(
        page.locator("[data-resort-marker='happo-one']"),
      ).toBeVisible();
    });

    test("its card leads to its own 3D table, and back", async ({ page }) => {
      const failed: string[] = [];
      page.on("pageerror", (e) => failed.push(String(e)));
      const ground = page.waitForResponse(`**/map/resorts/**/${RESORT}.bin`);
      await open(page, `/?jp=${RESORT}`);
      await page.getByRole("button", { name: "See it in 3D" }).click();
      expect((await ground).ok()).toBe(true);
      await expect(page).toHaveURL(/view=table/);
      const label = page.locator(`[data-resort-marker='jp:${RESORT}']`);
      await expect(label).toBeVisible({ timeout: 30_000 });
      // the ground under the camera is the resort's: some height over the block's floor
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const map = (
                window as unknown as {
                  __hakubaMap: {
                    getCenter(): { lng: number };
                    queryTerrainElevation(at: unknown): number | null;
                  };
                }
              ).__hakubaMap;
              const at = map.getCenter();
              return Math.abs(at.lng - 140.68) < 0.1
                ? (map.queryTerrainElevation(at) ?? 0)
                : 0;
            }),
          { timeout: 30_000 }, // software drawing is slow
        )
        .toBeGreaterThan(100);

      const card = page.getByRole("group", { name: "Niseko United" });
      await card.getByRole("button", { name: "Close", exact: true }).click();
      await expect(label).toContainText("180 cm");
      await page.getByRole("button", { name: "Flat map" }).click();
      await expect(page).toHaveURL(/view=field/);
      await expect(card).toBeVisible();
      expect(failed).toEqual([]);
    });

    test("its full report has the slope and what nobody publishes, and it can be saved", async ({
      page,
    }) => {
      await open(page, `/?view=field&jp=${RESORT}`);
      const card = page.getByRole("group", { name: "Niseko United" });
      await card.getByRole("button", { name: "Full report" }).click();
      await expect(card.locator("[data-lift-status]")).toBeAttached();
      await expect(
        card.getByText("Couldn't load the forecast."),
      ).toBeAttached();
      await expect(card.locator("[data-resort-stats]")).toBeAttached();
      await card.getByRole("button", { name: /^Save/ }).click();
      await page.getByRole("checkbox", { name: /Favorites/ }).check();
      await expect(page.getByText("My hotel")).toHaveCount(0);
      expect(
        await page.evaluate(() => localStorage.getItem("hakuba:saved")),
      ).toContain(`jp:${RESORT}`);
    });

    test("its 3D table says how much is open, and lights its lifts by it", async ({
      page,
    }) => {
      await page.addInitScript(() =>
        localStorage.setItem("hakuba:table-look", "full"),
      );
      const failed: string[] = [];
      page.on("pageerror", (e) => failed.push(String(e)));
      await open(page, `/?view=table&jp=${RESORT}`);
      const card = page.getByRole("group", { name: "Niseko United" });
      await card.getByRole("button", { name: "Close", exact: true }).click();
      const now = page.getByRole("region", { name: "This resort now" });
      await expect(now).toBeVisible({ timeout: 30_000 });
      await now.locator("[data-now='lifts']").click();
      const legend = page.locator("[data-projection-legend]");
      await expect(legend).toContainText("Runs open now");
      await expect(legend).toContainText("Checked · Weathernews");
      await expect(legend).not.toContainText("Updated · Weathernews");
      await expect(
        legend.getByRole("button", { name: "Shuttles" }),
      ).toHaveCount(0);
      await expect(
        page.locator(`[data-resort-marker='jp:${RESORT}']`),
      ).toContainText("Most");
      expect(failed).toEqual([]);
    });

    test("an indoor slope has no 3D table and no parchment map to open", async ({
      page,
    }) => {
      await open(page, "/?view=table&jp=sayama-ski-area"); // an old link to its table
      const card = page.getByRole("group", { name: "Sayama Ski Area" });
      await expect(card.locator("[data-no-terrain]")).toBeVisible();
      await expect(page).toHaveURL(/view=field/);
      await expect(
        card.getByRole("button", { name: "See it in 3D" }),
      ).toHaveCount(0);
      await expect(
        card.getByRole("link", { name: "Parchment map" }),
      ).toHaveCount(0);
      await page.goto("/parchment?open=1&resort=jp:sayama-ski-area");
      await expect(page.locator(".pm-sheet [data-no-terrain]")).toBeVisible();
    });

    test("a low hill stands higher on its table than it is", async ({
      page,
    }) => {
      const id = "oshamambe-choei-ski-area";
      // asked for by hand, so that a slow machine keeps the table
      await page.addInitScript(() =>
        localStorage.setItem("hakuba:table-look", "full"),
      );
      const ground = page.waitForResponse((r) =>
        r.url().endsWith(`/${id}.bin?lift=3`),
      );
      await open(page, `/?jp=${id}`);
      await page.getByRole("button", { name: "See it in 3D" }).click();
      expect((await ground).ok()).toBe(true);
      await expect(page.locator("main")).toHaveAttribute(
        "data-map-view",
        "table",
      );
      await expect(page.locator(`[data-resort-marker='jp:${id}']`)).toBeVisible(
        { timeout: 30_000 },
      );
    });

    // production, 2026-12-29: such a browser got the flat map without a word, and no slopes
    test("a browser that changes what a canvas holds has the table and the parchment too", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem("hakuba:table-look", "full");
        const proto = CanvasRenderingContext2D.prototype;
        const read = proto.getImageData;
        proto.getImageData = function (...args) {
          const image = read.apply(this, args);
          for (let i = 0; i < image.data.length; i += 4) image.data[i] ^= 1;
          return image;
        };
      });
      const shade = page.waitForResponse(`**/${RESORT}-shade.webp`);
      await open(page, `/?view=table&jp=${RESORT}`);
      expect((await shade).ok()).toBe(true); // asked for once the ground is laid
      await expect(
        page.locator(`[data-resort-marker='jp:${RESORT}']`),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("main")).toHaveAttribute(
        "data-map-view",
        "table",
      );
      await expect(page.locator("[data-no-table]")).toHaveCount(0);
      await page.goto(`/parchment?open=1&resort=jp:${RESORT}`);
      const drawn = page.locator("[data-ink-ground] path");
      await expect.poll(() => drawn.count()).toBeGreaterThan(20);
    });

    test("the card says that the table couldn't open", async ({ page }) => {
      // the suite starts from the flat map, which asks for no block
      await page.addInitScript(() =>
        localStorage.setItem("hakuba:table-look", "full"),
      );
      await page.route(`**/${RESORT}.bin`, (route) => route.abort());
      await open(page, `/?view=table&jp=${RESORT}`);
      const why = page.locator("[data-no-table='failed']");
      await expect(why).toContainText("The 3D table didn't open", {
        timeout: 30_000,
      });
      await expect(why).toBeInViewport();
      await expect(page).not.toHaveURL(/view=table/);
      await page.unroute(`**/${RESORT}.bin`);
      const ground = page.waitForResponse(`**/${RESORT}.bin`);
      await page.getByRole("button", { name: "See it in 3D" }).click();
      expect((await ground).ok()).toBe(true);
      await expect(why).toHaveCount(0);
    });

    test("its card leads to its own parchment map", async ({ page }) => {
      const failed: string[] = [];
      page.on("pageerror", (e) => failed.push(String(e)));
      await open(page, `/?jp=${RESORT}`);
      await page.getByRole("link", { name: "Parchment map" }).click();
      await page.getByRole("button", { name: "Skip reveal" }).click();
      await expect(
        page.locator(`[data-parchment-resort='jp:${RESORT}']`),
      ).toContainText("180 cm");
      // peaks and water of the map's own tiles, or word that they failed
      await expect(
        page
          .locator("[data-ink-land]")
          .or(
            page.getByText("Couldn't load the peaks, huts, water and paths."),
          ),
      ).toBeAttached({ timeout: 30_000 });
      const drawn = page.locator("[data-ink-ground] path");
      await expect.poll(() => drawn.count()).toBeGreaterThan(20);
      await expect(
        page.locator(`[data-ink-resort='${RESORT}'] [data-ink-lift]`),
      ).not.toHaveCount(0);
      const scale = async () =>
        Number(await page.locator(".pm-sheet").getAttribute("data-scale"));
      const before = await scale();
      await page.getByRole("button", { name: "Zoom in" }).click();
      await expect.poll(scale).toBeGreaterThan(before * 1.5);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      expect(failed).toEqual([]);
    });
  });
}

test("with all Japan in view the valley is one button, which leads back", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
  await page.getByRole("button", { name: "All ski resorts in Japan" }).click();
  await expect(page.locator("[data-resort-marker]")).toHaveCount(0);
  await page.locator("[data-valley-marker]").click();
  await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
});

test("the keyboard reaches the dots: Tab, arrows, Enter, and back from the card", async ({
  page,
}) => {
  await open(page, "/?view=field");
  await page.getByRole("button", { name: "All ski resorts in Japan" }).click();
  const list = page.locator("[data-dot-list]");
  await expect
    .poll(() => list.getByRole("menuitem").count())
    .toBeGreaterThan(300);
  // by Tab alone, from the search box on
  await page.getByRole("combobox", { name: /search/i }).focus();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (await list.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(list).toBeFocused();
  await expect(list).toBeInViewport();
  const chosen = list.locator("[role=menuitem][data-active]");
  const first = await chosen.textContent();
  await page.keyboard.press("ArrowDown");
  await expect(chosen).not.toHaveText(first ?? "");
  const name = await chosen.locator("span").first().textContent();
  await page.keyboard.press("Enter");
  const card = page.getByRole("group", { name: name ?? "", exact: true });
  const close = card.getByRole("button", { name: "Close", exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect(list).toBeFocused();
});

test("multi-area Niseko shows Some runs open and Checked · Weathernews when areas differ", async ({
  page,
}) => {
  await page.route("**/api/japan/snow", (route) =>
    route.fulfill({
      json: {
        source: "Reported depth (Weathernews)",
        asOf: AT,
        resorts: [
          {
            resortId: RESORT,
            spots: [
              { spotId: "31603", status: "partly_open", depthCm: 150 },
              { spotId: "31604", status: "open", depthCm: 210 },
              { spotId: "31605", status: "open", depthCm: 270 },
              { spotId: "31618", status: "mostly_open", depthCm: 220 },
            ],
          },
        ],
      },
    }),
  );
  await page.route("**/api/japan/resorts/*/forecast", (route) =>
    route.fulfill({ status: 502, json: { error: "upstream" } }),
  );
  await page.goto(`/?view=field&jp=${RESORT}`);
  const card = page.getByRole("group", { name: "Niseko United" });
  await expect(card.locator("[data-runs-open]")).toHaveAttribute(
    "data-runs-open",
    "partly_open",
  );
  await expect(card.locator("[data-runs-open]")).toContainText(
    "Some runs open",
  );
  await expect(card).toContainText("150–270");
  await expect(card).toContainText("Checked · Weathernews");
  await expect(card).not.toContainText("Updated · Weathernews");
});
