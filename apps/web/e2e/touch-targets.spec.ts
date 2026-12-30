import { expect, type Page, test } from "@playwright/test";

// T75 (QA on a real iPhone): a tap on one small button landed on its neighbour. On
// touch screens every control is at least 44×44 CSS px (Apple's 44 pt; Android's 48 dp
// is ~44 CSS px at common densities). Exempt, as WCAG 2.5.8 allows: links inside
// a line of text (map attribution, the timetable link), and the map's own annotations
// (resort markers, route time labels), which are wide and spaced by the map.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

const MIN = 44;

async function tooSmall(page: Page) {
  return page.evaluate((min) => {
    const controls = document.querySelectorAll(
      'button, a[href], [role="tab"], [role="button"], summary, select, textarea, input:not([type="hidden"])',
    );
    const out: string[] = [];
    for (const el of controls) {
      if (el.closest(".maplibregl-marker, [data-touch-exempt]")) continue;
      // a link in a line of text
      if (el.tagName === "A" && getComputedStyle(el).display === "inline")
        continue;
      // a checkbox or radio is tapped through its label
      const target =
        el instanceof HTMLInputElement &&
        (el.type === "checkbox" || el.type === "radio")
          ? (el.closest("label") ?? el)
          : el;
      const r = target.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // visually hidden
      if (r.bottom < 0 || r.top > innerHeight) continue;
      if (getComputedStyle(target).visibility === "hidden") continue;
      if (r.width >= min && r.height >= min) continue;
      const name = (
        el.getAttribute("aria-label") ||
        el.textContent ||
        el.tagName
      )
        .trim()
        .slice(0, 40);
      out.push(`${name} (${Math.round(r.width)}×${Math.round(r.height)})`);
    }
    return out;
  }, MIN);
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 15_000,
  });
}

async function expandSheet(page: Page) {
  await page.getByRole("button", { name: /expand directions/i }).click();
  const sheet = page.getByRole("region", { name: "Directions" });
  await expect(sheet).toHaveAttribute("data-state", "expanded");
  await expect
    .poll(async () => (await sheet.boundingBox())?.height ?? 0)
    .toBeGreaterThan(844 * 0.7);
}

test("avatar and Cams clear the trip header as its rows change", async ({
  page,
}) => {
  test.setTimeout(60_000);
  // Geometry and interaction of the controls are independent of live map tiles.
  await page.route("**/map/style.json", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        // The app inserts terrain and weather layers before this map layer.
        layers: [{ id: "waterway_tunnel", type: "background" }],
      },
    }),
  );
  await page.route(
    "https://s3.amazonaws.com/elevation-tiles-prod/**",
    (route) => route.fulfill({ status: 404 }),
  );
  await page.route("**/api/places/suggest?*", (route) =>
    route.fulfill({
      json: [
        {
          id: "hotel-hakuba",
          name: "Hotel Hakuba",
          kind: "lodging",
          coord: { lat: 36.69711, lng: 137.85393 },
        },
      ],
    }),
  );
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const header = page.locator("[data-trip-header]");
  const search = page.getByRole("combobox", { name: "Search hotel or place" });
  const avatar = page.getByRole("img", { name: "Rider avatar" });
  const cams = page.getByRole("button", { name: "Cams" });

  async function checkControls() {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const top = document.querySelector("[data-trip-header]");
            const rider = document.querySelector("[data-rider-badge]");
            const camera = document.querySelector('[aria-label="Map layers"]');
            if (!top || !rider || !camera) return null;
            const riderBox = rider.getBoundingClientRect();
            return [
              riderBox.top - top.getBoundingClientRect().bottom,
              camera.getBoundingClientRect().top - riderBox.bottom,
            ].map(Math.round);
          }),
        { timeout: 15_000 },
      )
      .toEqual([8, 8]);
  }

  await checkControls();
  await search.fill("Hotel Hakuba");
  await page
    .getByRole("option", { name: /Hotel Hakuba/ })
    .first()
    .click();
  // a picked place is only selected until it is made the start (#197)
  await page.getByRole("button", { name: "Use as start" }).click();
  const directions = page.getByRole("button", {
    name: "Directions",
    exact: true,
  });
  await expect(directions).toBeVisible();
  await checkControls();

  await directions.click();
  await expect(header.getByRole("combobox")).toHaveCount(2);
  await checkControls();

  await expect(avatar).toHaveAttribute("src", "/monta-bear.webp");
  await expect
    .poll(() => avatar.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(256);
  await expect(page.getByRole("button", { name: "Rider avatar" })).toHaveCount(
    0,
  );
  await expect(page.locator('input[type="file"][accept*="image"]')).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Map layers" }).click();
  await cams.click();
  await expect(cams).toHaveAttribute("aria-pressed", "true");

  await page.setViewportSize({ width: 740, height: 360 });
  // a touch phone shows the compass only while the map is turned (SPEC-web-app v1.38, 5)
  await page.locator(".maplibregl-canvas").press("Shift+ArrowRight");
  const compass = page.locator(".maplibregl-ctrl-compass");
  await expect
    .poll(async () => {
      const camera = await cams.boundingBox();
      const corner = await compass.boundingBox();
      return Boolean(camera && corner && camera.x + camera.width < corner.x);
    })
    .toBe(true);
  await cams.click();
  await expect(cams).toHaveAttribute("aria-pressed", "false");
});

test("walk: the resort list, tabs and map controls are big enough", async ({
  page,
}) => {
  await open(page, "/?from=36.6985,137.8376&mode=walk");
  await expect(page.getByRole("list", { name: "Ranked resorts" })).toBeVisible({
    timeout: 15_000,
  });
  expect(await tooSmall(page)).toEqual([]);
  await expandSheet(page);
  expect(await tooSmall(page)).toEqual([]);
});

test("walk with a route: start/destination rows and Add destination", async ({
  page,
}) => {
  await open(page, "/?from=36.69400,137.86900&mode=walk&resort=happo-one");
  await expect(page.getByText(/^ETA ~/)).toBeVisible({ timeout: 15_000 });
  await expandSheet(page);
  expect(await tooSmall(page)).toEqual([]);
});

test("bus: date, time and the options", async ({ page }) => {
  await open(page, "/?from=36.69711,137.85393&mode=bus");
  await expandSheet(page);
  expect(await tooSmall(page)).toEqual([]);
});

test("the sheet handle can be grabbed above its thin bar too", async ({
  page,
}) => {
  // a start: with none the phone's sheet is hidden (SPEC-web-app v1.15)
  await open(page, "/?from=36.69711,137.85393&mode=walk");
  const sheet = await page
    .getByRole("region", { name: "Directions" })
    .boundingBox();
  if (!sheet) throw new Error("no sheet");
  const hit = await page.evaluate(
    ([x, y]) =>
      document
        .elementFromPoint(x, y)
        ?.closest("button")
        ?.getAttribute("aria-label"),
    [sheet.x + sheet.width / 2, sheet.y - 12],
  );
  expect(hit).toMatch(/expand directions/i);
});
