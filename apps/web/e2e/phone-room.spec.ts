import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { GPU, tableSeen } from "./table-state";

// SPEC-web-app v1.38: a phone's browser tab is short. The owner's iPhone, in Chrome with its two
// toolbars, leaves the page 390×675; the other phone specs use 390×844 or taller.
test.use({
  ...GPU,
  viewport: { width: 390, height: 675 },
  isMobile: true,
  hasTouch: true,
});
const START = "/?from=36.72,137.875&mode=walk";

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
}

const openCard = async (page: Page, id: string) => {
  // where the map puts the label is not this spec's subject
  await page.locator(`[data-resort-marker='${id}']`).dispatchEvent("click");
  await expect(page.locator("[data-map-card]")).toBeVisible();
};

const headerHeight = async (page: Page) =>
  (await page.locator("[data-trip-header]").boundingBox())?.height ?? 999;

/** The share of the page where a finger would touch the map, in percent. */
const freeMap = (page: Page) =>
  page.evaluate(() => {
    let free = 0;
    let all = 0;
    for (let y = 4; y < innerHeight; y += 8)
      for (let x = 4; x < innerWidth; x += 8) {
        all++;
        const hit = document.elementFromPoint(x, y);
        if (hit?.closest(".maplibregl-map") && !hit.closest(".maplibregl-ctrl"))
          free++;
      }
    return (free / all) * 100;
  });

const chip = (page: Page, slug: string) =>
  page.locator(`[data-category-chip=${slug}]`).filter({ visible: true });
const search = (page: Page) =>
  page.getByRole("combobox", { name: "Search hotel or place" });

test.describe("the categories away from home", () => {
  test.beforeEach(async ({ page }) => {
    // two recent searches: their list opens with the box and used to cover the chips
    await page.addInitScript(() =>
      localStorage.setItem(
        "hakuba:recent-searches",
        JSON.stringify(
          ["Hotel A", "Hotel B"].map((name, i) => ({
            id: `h${i}`,
            name,
            kind: "lodging",
            coord: { lat: 36.7, lng: 137.86 },
          })),
        ),
      ),
    );
  });

  test("they fold into the search panel, and a tap there lands", async ({
    page,
  }) => {
    await open(page, "/");
    await expect(chip(page, "onsen")).toHaveCount(1);
    await open(page, START);
    const directions = page.getByRole("button", {
      name: "Directions",
      exact: true,
    });
    await expect(directions).toBeVisible();
    // three rows were 158 px
    await expect.poll(() => headerHeight(page)).toBeLessThanOrEqual(110);
    await expect(chip(page, "onsen")).toHaveCount(0);
    const before = await directions.boundingBox();
    await search(page).tap();
    await expect(page.getByRole("option", { name: /Hotel A/ })).toBeVisible();
    expect(await directions.boundingBox()).toEqual(before);
    await chip(page, "onsen").tap();
    await expect(chip(page, "onsen")).toHaveAttribute("aria-pressed", "true");
    // closed without a pick: nothing goes on filtering out of sight
    await page.getByRole("button", { name: "Back" }).tap();
    await expect(chip(page, "onsen")).toHaveCount(0);
    await search(page).tap();
    await expect(chip(page, "onsen")).toHaveAttribute("aria-pressed", "false");
  });

  // 2026-12-26: Photon down, a chip said nothing and left no way back
  test("a chip whose search fails says so, and Back still lands", async ({
    page,
  }) => {
    await page.route("**/api/places/suggest?*", (r) =>
      r.fulfill({ status: 502, json: { error: "upstream_unavailable" } }),
    );
    await open(page, START);
    await search(page).tap();
    await chip(page, "onsen").tap();
    const says = page.getByRole("alert").filter({ hasText: /unavailable/ });
    await expect(says).toBeInViewport();
    // nothing lies over it
    expect(
      await says.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return e.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        );
      }),
    ).toBe(true);
    await page.getByRole("button", { name: "Back" }).tap();
    await expect(chip(page, "onsen")).toHaveCount(0);
    await expect(says).toHaveCount(0);
  });

  test("the keyboard reaches them", async ({ page }) => {
    await open(page, START);
    await search(page).focus();
    await page.keyboard.press("Tab");
    await expect(chip(page, "resorts")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(search(page)).toBeFocused();
    await expect(chip(page, "resorts")).toHaveAttribute("aria-pressed", "true");
  });

  test("a category picked at home is dropped when its row folds", async ({
    page,
  }) => {
    await open(page, "/");
    await chip(page, "food").tap();
    await openCard(page, "goryu");
    // the panel stays shut until someone opens it
    await expect(chip(page, "food")).toHaveCount(0);
    await search(page).tap();
    await expect(chip(page, "food")).toHaveAttribute("aria-pressed", "false");
  });

  test("Plan route drops it too: the two boxes show no chips", async ({
    page,
  }) => {
    await open(page, "/");
    await chip(page, "food").tap();
    await page.getByRole("button", { name: "Plan route" }).tap();
    await expect(page.getByRole("combobox")).toHaveCount(2);
    const asked = page.waitForRequest((r) =>
      r.url().includes("/api/places/suggest"),
    );
    await page.getByRole("combobox").first().fill("hap");
    expect(new URL((await asked).url()).searchParams.get("category")).toBe(
      null,
    );
  });

  for (const [name, url] of [
    ["a trip", `${START}&resort=happo-one`],
    ["a start", START],
  ])
    test(`${name} folds the row`, async ({ page }) => {
      await open(page, url);
      await expect(chip(page, "food")).toHaveCount(0);
    });

  test("Saved and a searched place fold it", async ({ page }) => {
    await open(page, "/");
    await page
      .getByRole("button", { name: /^Saved/ })
      .first()
      .tap();
    await expect(chip(page, "food")).toHaveCount(0);
    await open(page, "/");
    await search(page).tap();
    await page.getByRole("option", { name: /Hotel A/ }).tap();
    await expect(chip(page, "food")).toHaveCount(0);
  });

  test("a searched resort is one line and two buttons; its page has the rest", async ({
    page,
  }) => {
    await open(page, START);
    await search(page).fill("goryu");
    await page.getByRole("option", { name: /GORYU/i }).first().tap();
    const line = page.locator("[data-place-card-resort=goryu]");
    await expect(line).toBeVisible();
    // it was 347 px, more than half of the page
    await expect.poll(() => headerHeight(page)).toBeLessThanOrEqual(165);
    const strip = await page.locator("[data-map-buttons]").boundingBox();
    const sheet = await page.locator("[data-sheet]").boundingBox();
    expect((strip?.y ?? 999) + (strip?.height ?? 999)).toBeLessThanOrEqual(
      sheet?.y ?? 0,
    );
    await line.tap();
    const card = page.locator("[data-map-card]");
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Go here" }).tap();
    // the start stays the start
    await expect(page.getByRole("combobox", { name: "To" })).toHaveValue(
      /GORYU/i,
    );
    await expect(page.getByRole("combobox").first()).not.toHaveValue(/GORYU/i);
  });
});

test("an open card leaves one row on top and a third of the page as map", async ({
  page,
}) => {
  await open(page, START);
  await openCard(page, "goryu");
  await expect.poll(() => headerHeight(page)).toBeLessThanOrEqual(60);
  // the map's credits fold five seconds after it loads. It was 21%, and is 38% now
  await expect(page.locator(".maplibregl-compact-show")).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect.poll(() => freeMap(page)).toBeGreaterThanOrEqual(33);
  await page
    .locator("[data-map-card]")
    .getByRole("button", { name: "Close", exact: true })
    .tap();
  await expect(
    page.getByRole("button", { name: "Directions", exact: true }),
  ).toBeVisible();
});

test("away from home the language is in the layers menu", async ({ page }) => {
  await open(page, "/");
  const ja = page
    .getByRole("button", { name: "日本語" })
    .filter({ visible: true });
  await expect(ja).toHaveCount(1);
  await open(page, START);
  await expect(ja).toHaveCount(0);
  await page.getByRole("button", { name: "Map layers" }).tap();
  await ja.tap();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
});

test("opening the search closes the layers menu", async ({ page }) => {
  await open(page, START);
  await page.getByRole("button", { name: "Map layers" }).tap();
  await expect(page.getByRole("button", { name: "Cams" })).toBeVisible();
  await search(page).tap();
  await expect(page.getByRole("button", { name: "Cams" })).toHaveCount(0);
  await expect(chip(page, "onsen")).toBeVisible();
});

test("the map buttons are one strip, clear of the labels' half of the map", async ({
  page,
}) => {
  await open(page, START);
  const strip = page.locator("[data-map-buttons]");
  const names = await strip
    .getByRole("button")
    .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));
  expect(names).toEqual([
    "Map layers",
    "3D table of the valley",
    "All ski resorts in Japan",
    "Use my location",
  ]);
  await expect(page.locator("[data-rider-badge]")).toBeHidden();
  // one column of 44 px buttons, not a row across the map
  const box = await strip.boundingBox();
  expect(box?.width).toBeLessThanOrEqual(46);
  expect(box?.height).toBeLessThanOrEqual(180);
});

test("the compass shows only while the map is turned", async ({ page }) => {
  devOnly("turns the map through window.__hakubaMap");
  await open(page, START);
  const compass = page.locator(".maplibregl-ctrl-compass");
  await expect(compass).toBeHidden();
  await page.evaluate(() =>
    (
      window as unknown as { __hakubaMap: { setBearing: (d: number) => void } }
    ).__hakubaMap.setBearing(45),
  );
  await expect(compass).toBeVisible();
  await compass.tap();
  await expect(compass).toBeHidden();
});

test("a route's ends stay clear of the strip", async ({ page }) => {
  // the start lies on the route's right end, where the strip is
  await open(page, `${START}&resort=happo-one`);
  await expect(page.locator("main:not([data-route-points='0'])")).toBeAttached({
    timeout: 30_000,
  });
  await expect(async () => {
    const strip = await page.locator("[data-map-buttons]").boundingBox();
    const start = await page.getByAltText("Starting point").boundingBox();
    if (!strip || !start) throw new Error("not laid out");
    expect(start.x + start.width).toBeLessThanOrEqual(strip.x);
  }).toPass({ timeout: 10_000 });
});

test("a location error leaves the strip and its menu where they were", async ({
  page,
}) => {
  // no permission is granted: the button answers with an error that stays
  await open(page, START);
  // on a slow machine the map loads before the link is read: until then the strip is at the top,
  // with no trip header over it
  const strip = page.locator("[data-map-buttons]");
  await expect(page.locator("main")).not.toHaveAttribute("data-glass");
  await expect
    .poll(async () => (await strip.boundingBox())?.y)
    .toBeGreaterThan(await headerHeight(page));
  const before = await strip.boundingBox();
  await page.getByRole("button", { name: "Use my location" }).tap();
  await expect(page.locator("[data-locate-error]")).toBeVisible();
  expect(await page.locator("[data-map-buttons]").boundingBox()).toEqual(
    before,
  );
  await page.getByRole("button", { name: "Map layers" }).tap();
  const menu = await page
    .locator("[data-map-buttons] > fieldset")
    .boundingBox();
  expect(menu?.x).toBeGreaterThanOrEqual(0);
});

test.describe("320 px", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("the layers menu opens over the sheet, down to the language", async ({
    page,
  }) => {
    await open(page, START);
    // too low for a column: the strip lies down
    const strip = await page.locator("[data-map-buttons]").boundingBox();
    expect(strip?.height).toBeLessThanOrEqual(46);
    await page.getByRole("button", { name: "Map layers" }).tap();
    await page
      .getByRole("button", { name: "日本語" })
      .filter({ visible: true })
      .tap();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  });

  for (const locale of ["en", "ja"])
    test(`the card's buttons hold their words (${locale})`, async ({
      page,
    }) => {
      await open(page, "/");
      if (locale === "ja")
        await page.getByRole("button", { name: "日本語" }).tap();
      await openCard(page, "goryu");
      const out = await page
        .locator("[data-map-card] button")
        .evaluateAll((buttons) =>
          buttons
            .filter((b) => {
              const text = document.createRange();
              text.selectNodeContents(b);
              const words = text.getBoundingClientRect();
              const box = b.getBoundingClientRect();
              const card = b
                .closest("[data-map-card]")
                ?.getBoundingClientRect();
              return (
                words.left < box.left ||
                words.right > box.right ||
                box.right > (card?.right ?? 0) - 8
              );
            })
            .map((b) => b.textContent),
        );
      expect(out).toEqual([]);
    });
});

test.describe("on the table, whose layers menu is the longest", () => {
  test.use({
    storageState: ({ baseURL }, use) =>
      use(tableSeen(new URL(baseURL ?? "").origin, "full")),
  });

  test("with a card open the language can still be reached", async ({
    page,
  }) => {
    // the table's menu is the longest: it has the projections
    await open(page, "/");
    await openCard(page, "goryu");
    await page.getByRole("button", { name: "Map layers" }).tap();
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("button", { name: "日本語" })
      .filter({ visible: true })
      .tap();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  });

  test("the longest layers menu stays on the page", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    // the table's menu has the projections; the header has the searched place (a resort itself
    // opens on the table, with no header)
    await open(page, "/");
    await page.getByRole("button", { name: "Search · Today" }).tap();
    await search(page).fill("iimori");
    await page.getByRole("option", { name: /Ski resort base/ }).tap();
    await expect(
      page.getByRole("button", { name: "Directions here" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Map layers" }).tap();
    await expect(page.getByRole("button", { name: "Sunlight" })).toBeVisible();
    const menu = await page
      .locator("[data-map-buttons] > fieldset")
      .boundingBox();
    expect((menu?.y ?? 999) + (menu?.height ?? 999)).toBeLessThanOrEqual(568);
    await page
      .getByRole("button", { name: "日本語" })
      .filter({ visible: true })
      .tap();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  });
});

// The strip has four buttons since "Japan": the language button under it was behind the sheet
for (const [width, height, top, bottom] of [
  [390, 844, 0, 0],
  [390, 844, 47, 34], // the home-screen app, under the clock
  [390, 675, 0, 0],
  [390, 664, 0, 0], // Safari with its bars
  [390, 640, 0, 0],
  [320, 568, 0, 0],
])
  test(`at home the language is whole and in reach at ${width}×${height}${top ? " under a clock" : ""}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, "/");
    await page.addStyleTag({
      content: `:root { --safe-top: ${top}px !important; --safe-bottom: ${bottom}px !important; }`,
    });
    const other = page.locator("[data-language]").getByRole("button");
    /** Each edge and the middle: what a finger would touch there is the button. */
    const inReach = () =>
      other.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
        return [
          [x, y],
          [x, r.top + 2],
          [x, r.bottom - 2],
          [r.left + 2, y],
          [r.right - 2, y],
        ].every(([px, py]) => el.contains(document.elementFromPoint(px, py)));
      });
    for (const [says, lang] of [
      ["日本語", "ja"],
      ["EN", "en"],
    ]) {
      await expect(other).toHaveText(says);
      await expect.poll(inReach).toBe(true);
      await other.tap();
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
    }
  });
