import { expect, type Page, test } from "@playwright/test";
import { fixDay } from "./fixed-day";
import { tableSeen } from "./table-state";

/** Physical test, 2026-12-26: what a cold load shows, and what the window's edges cut. */
const state = (look: "flat" | "full") => ({
  storageState: (
    { baseURL }: { baseURL?: string },
    use: (s: ReturnType<typeof tableSeen>) => Promise<void>,
  ) => use(tableSeen(new URL(baseURL ?? "").origin, look)),
});
const labels = (page: Page) =>
  page.locator("[data-resort-marker]").evaluateAll((all) =>
    all.map((e) => ({
      shown: getComputedStyle(e).visibility === "visible",
      text: e.textContent ?? "",
    })),
  );

test.describe("a cold load of the table", () => {
  test.use(state("full"));

  test("no label before the terrain it stands on, nor before its number", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await fixDay(page);
    let terrain = () => {};
    let snow = () => {};
    const terrainHeld = new Promise<void>((go) => {
      terrain = go;
    });
    const snowHeld = new Promise<void>((go) => {
      snow = go;
    });
    await page.route(/hakuba-dem-.*pmtiles/, async (r) => {
      await terrainHeld;
      await r.fallback();
    });
    await page.route("**/api/snow/resorts", async (r) => {
      await snowHeld;
      await r.fallback();
    });
    await page.addInitScript(() => {
      const star = {
        id: "stop-jr-hakuba",
        name: "JR Hakuba Station",
        kind: "stop",
        coord: { lat: 36.6982, lng: 137.8617 },
        lists: ["favorites"],
        savedAt: "2026-12-26T00:00:00Z",
      };
      const list = { id: "favorites", name: "Favorites", icon: "heart" };
      localStorage.setItem(
        "hakuba:saved",
        JSON.stringify({
          version: 1,
          lists: [{ ...list, hidden: false, builtIn: true }],
          places: [star],
        }),
      );
    });
    await page.goto("/");
    await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
    // the dark stage says what it waits for
    await expect(page.getByText("Loading the mountains…")).toBeVisible();
    // the numbers on their way are bars, not dashes
    await expect(
      page.locator("[data-now='snow'] [data-waiting-value]"),
    ).toBeVisible();
    await page.waitForTimeout(2_000);
    expect((await labels(page)).filter((l) => l.shown)).toEqual([]);
    // nor a saved place's star, which stood on the loading text
    const star = page.locator("[data-saved-marker]");
    await expect(star).toHaveCount(1);
    await expect(star).toBeHidden();

    // the numbers alone don't bring the labels
    snow();
    await expect(page.locator("[data-waiting-value]")).toHaveCount(0);
    expect((await labels(page)).filter((l) => l.shown)).toEqual([]);

    terrain();
    await expect
      .poll(async () => (await labels(page)).filter((l) => l.shown).length, {
        timeout: 60_000,
      })
      .toBe(10);
    await expect(page.getByText("Loading the mountains…")).toHaveCount(0);
    await expect(star).toBeVisible();
    // jigatake has no depth in this day: its dash says so
    for (const { text } of await labels(page))
      expect(text).toMatch(/\d+ cm$|—$/);
  });
});

test.describe("the flat map", () => {
  test.use(state("flat"));

  for (const [width, height] of [
    [1920, 1000],
    [1440, 900],
    [1280, 720],
  ])
    test(`every label stands over the credits, which are whole (${width} x ${height})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await fixDay(page);
      await page.goto("/");
      await expect(page.locator("main[data-map-tiles='true']")).toBeAttached({
        timeout: 20_000,
      });
      await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
      const credits = page.locator(".maplibregl-ctrl-attrib");
      await expect(credits).toBeVisible();
      const end = await credits.evaluate((e) => {
        const text = document.createRange();
        text.selectNodeContents(e);
        return {
          top: e.getBoundingClientRect().top,
          bottom: text.getBoundingClientRect().bottom,
        };
      });
      expect(end.bottom).toBeLessThanOrEqual(height);
      for (const box of await page
        .locator("[data-resort-marker]")
        .evaluateAll((all) =>
          all.map((e) => {
            const { top, bottom } = e.getBoundingClientRect();
            return { top, bottom };
          }),
        )) {
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(end.top);
      }
    });
});

for (const look of ["flat", "full"] as const)
  test.describe(`the layers menu (${look})`, () => {
    test.use(state(look));

    for (const [name, viewport] of Object.entries({
      desktop: { width: 1920, height: 1000 },
      laptop: { width: 1280, height: 720 },
      phone: { width: 390, height: 844 },
    }))
      for (const locale of ["en", "ja"] as const)
        test(`leaves the language in sight, its own words whole (${name}, ${locale})`, async ({
          page,
        }) => {
          test.setTimeout(90_000);
          await page.setViewportSize(viewport);
          await fixDay(page);
          await page.addInitScript(
            (l) => localStorage.setItem("hakuba:locale", l),
            locale,
          );
          await page.goto("/");
          const button = page.locator("[data-map-buttons] > button").first();
          await expect(button).toBeVisible({ timeout: 20_000 });
          // pressed from the page: a slow machine's 3D frame holds a real press up
          await expect(async () => {
            if ((await button.getAttribute("aria-expanded")) !== "true")
              await button.evaluate((b: HTMLElement) => b.click());
            await expect(button).toHaveAttribute("aria-expanded", "true");
          }).toPass({ timeout: 30_000 });
          const seen = await page.evaluate(() => {
            const shown = (e: HTMLElement) => e.offsetWidth > 0;
            const menu = document.querySelector(
              "[data-map-buttons] > fieldset",
            ) as HTMLElement;
            const languages = [
              ...document.querySelectorAll<HTMLElement>(
                "[data-map-controls] [data-lang-toggle] button",
              ),
            ].filter(shown);
            return {
              languages: languages.map((e) => {
                const r = e.getBoundingClientRect();
                // its corners are its own, not another element's
                return [
                  [r.left + 6, r.top + r.height / 2],
                  [r.right - 6, r.top + r.height / 2],
                ].every(([x, y]) => {
                  const hit = document.elementFromPoint(x, y);
                  return hit !== null && e.contains(hit);
                });
              }),
              squeezed: [...menu.querySelectorAll("button")]
                .filter(shown)
                .filter(
                  (e) => e.scrollWidth > e.clientWidth || e.offsetHeight > 44,
                )
                .map((e) => e.textContent),
            };
          });
          // on a phone the toggle is the other language alone
          expect(seen.languages).toEqual(
            name === "phone" ? [true] : [true, true],
          );
          expect(seen.squeezed).toEqual([]);
        });
  });
