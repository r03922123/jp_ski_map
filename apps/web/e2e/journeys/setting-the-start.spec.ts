import {
  type Browser,
  type CDPSession,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { devOnly } from "../dev-only";
import { reportFrames, watchFrames } from "../frame-gaps";

// Journey group S, SETTING THE START: "where am I staying / where do I leave from".
// Goals, not screens: every way a skier can set, change, clear, reload and share the start,
// on four devices and under bad conditions. Good behaviour comes from SPEC-web-app (v1.4,
// v1.7), SPEC-place-search, SPEC-saved-places and Google Maps (docs/ux/behaviour-cards.md).
// A test that fails today because of a real bug is wrapped in test.fail() with
// `// known: <id>`, so the suite is green now and flips red when the bug is fixed.
// Finding ids: S* (this journey run), review ids from docs/ux/2026-11-03-ux-review.md.

type Device = {
  name: string;
  touch: boolean;
  use: {
    viewport: { width: number; height: number };
    isMobile?: boolean;
    hasTouch?: boolean;
  };
};

const DEVICES: Device[] = [
  {
    name: "phone 393",
    touch: true,
    use: {
      viewport: { width: 393, height: 852 },
      isMobile: true,
      hasTouch: true,
    },
  },
  {
    name: "small phone 360",
    touch: true,
    use: {
      viewport: { width: 360, height: 740 },
      isMobile: true,
      hasTouch: true,
    },
  },
  {
    name: "laptop 1440",
    touch: false,
    use: { viewport: { width: 1440, height: 900 } },
  },
  {
    name: "laptop 1280",
    touch: false,
    use: { viewport: { width: 1280, height: 720 } },
  },
];
const PHONE = DEVICES[0];
const SMALL = DEVICES[1];
const LAPTOP = DEVICES[2];
const LAPTOP_SMALL = DEVICES[3];

const HOTEL = { name: "Hotel Hakuba", from: /^36\.6971\d*,137\.8539\d*$/ };
const TOKYU = {
  name: "Hakuba Tokyu Hotel",
  from: /^36\.70[56]\d*,137\.839\d*$/,
};

// ---------- helpers ----------

const fromParam = (page: Page) => new URL(page.url()).searchParams.get("from");
const searchBox = (page: Page) =>
  page.getByRole("combobox", { name: "Search hotel or place" });
/** The To box (SPEC-web-app v1.8): the destination is its value, not row text. */
const toBox = (page: Page) =>
  page.getByRole("combobox", { name: "To", exact: true });

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
}

/** A tap on touch devices, a click with the mouse. */
async function press(dev: Device, target: Locator) {
  if (dev.touch) await target.tap();
  else await target.click();
}

/** Type in the start box and pick the first suggestion matching `option`. */
async function searchAndPick(
  dev: Device,
  page: Page,
  text: string,
  option: RegExp,
) {
  await searchBox(page).fill(text);
  const inDirections = await page
    .getByRole("combobox", { name: "To" })
    .isVisible();
  await press(dev, page.getByRole("option", { name: option }).first());
  if (!inDirections) {
    await press(dev, page.getByRole("button", { name: "Use as start" }));
  }
}

async function collapseSheet(page: Page) {
  const handle = page.getByRole("button", { name: "Collapse directions" });
  if (await handle.isVisible()) await handle.tap();
  await expect(
    page.getByRole("button", { name: "Expand directions" }),
  ).toBeVisible();
}

/** A point on bare map (canvas, no marker/panel, no lodging pin or route under it). */
async function bareMapPoint(page: Page, region: { x: number[]; y: number[] }) {
  let found: { x: number; y: number } | null = null;
  await expect(async () => {
    found = await page.evaluate((r) => {
      const map = (window as unknown as { __hakubaMap?: any }).__hakubaMap;
      for (const y of r.y)
        for (const x of r.x) {
          const hit = document.elementFromPoint(x, y);
          if (!hit?.classList.contains("maplibregl-canvas")) continue;
          if (map) {
            const rect = map.getCanvas().getBoundingClientRect();
            const px = x - rect.left;
            const py = y - rect.top;
            const near = map
              .queryRenderedFeatures([
                [px - 10, py - 10],
                [px + 10, py + 10],
              ])
              .filter((f: { layer: { id: string } }) =>
                /lodging|route|stop|saved|ski/.test(f.layer.id),
              );
            if (near.length) continue;
          }
          return { x, y };
        }
      return null;
    }, region);
    expect(found, "bare map point").not.toBeNull();
  }).toPass({ timeout: 15_000 });
  return found as unknown as { x: number; y: number };
}

async function touch(
  cdp: CDPSession,
  at: { x: number; y: number },
  holdMs: number,
) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: Math.round(at.x), y: Math.round(at.y), id: 1 }],
  });
  await new Promise((r) => setTimeout(r, holdMs)); // the gesture itself, not a state wait
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

/** Zoom in over the village so hotel pins load, then find one clear of the sheet/panel. */
async function hotelPin(page: Page, region: { minX: number; maxY: number }) {
  devOnly("finds a hotel pin with the dev map handle");
  await page.evaluate(() =>
    (window as unknown as { __hakubaMap: any }).__hakubaMap.jumpTo({
      center: [137.853, 36.6985],
      zoom: 15.5,
    }),
  );
  await expect(page.locator("main")).not.toHaveAttribute(
    "data-lodging-pins",
    "0",
    {
      timeout: 20_000,
    },
  );
  let pin: { x: number; y: number; name: string } | null = null;
  await expect(async () => {
    pin = await page.evaluate((r) => {
      const map = (window as unknown as { __hakubaMap: any }).__hakubaMap;
      const rect = map.getCanvas().getBoundingClientRect();
      for (const f of map.queryRenderedFeatures({ layers: ["lodging-pins"] })) {
        const p = map.project(f.geometry.coordinates);
        const x = rect.left + p.x;
        const y = rect.top + p.y;
        if (x < r.minX || y > r.maxY || y < 90 || x > window.innerWidth - 60)
          continue;
        if (
          !document
            .elementFromPoint(x, y)
            ?.classList.contains("maplibregl-canvas")
        )
          continue;
        return { x, y, name: f.properties.name as string };
      }
      return null;
    }, region);
    expect(pin, "a hotel pin on screen").not.toBeNull();
  }).toPass({ timeout: 15_000 });
  return pin as unknown as { x: number; y: number; name: string };
}

const pinCard = (page: Page) =>
  page
    .locator("fieldset")
    .filter({ has: page.getByRole("button", { name: "Start here" }) });

async function freshContext(browser: Browser, dev: Device, baseURL: string) {
  return browser.newContext({
    ...dev.use,
    baseURL,
    ignoreHTTPSErrors: true,
    timezoneId: "Asia/Tokyo",
  });
}

// ---------- per-device journeys ----------

for (const dev of DEVICES) {
  test.describe(`${dev.name}`, () => {
    test.use(dev.use);

    test("set the start by typing a hotel, then change it by typing another", async ({
      page,
    }) => {
      await open(page, "/?mode=walk&resort=happo-one");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
      await expect(searchBox(page)).toHaveValue(HOTEL.name);
      await expect(
        page.getByRole("img", { name: "Starting point" }),
      ).toBeAttached();

      // change: the old start is replaced cleanly, the destination survives
      await searchAndPick(dev, page, "Hakuba Tokyu", /Tokyu/);
      await expect.poll(() => fromParam(page)).toMatch(TOKYU.from);
      await expect(searchBox(page)).toHaveValue(TOKYU.name);
      await expect(toBox(page)).toHaveValue(/Happo-One/);
      await expect(
        page.getByRole("img", { name: "Starting point" }),
      ).toHaveCount(1);
    });

    test("typed input: gibberish, very long, Japanese, and a pasted Maps link", async ({
      page,
    }) => {
      await open(page, "/?mode=walk");
      const box = searchBox(page);
      // A successful empty search is distinct from an unavailable provider.
      await page.route("**/api/places/suggest**", (route) =>
        new URL(route.request().url()).searchParams.get("q") === "xqzzvplk"
          ? route.fulfill({ json: [] })
          : route.fallback(),
      );
      await box.fill("xqzzvplk");
      await expect(page.getByRole("listbox")).toContainText(
        dev.touch
          ? "No matches. Paste an address, Google Maps link, or long-press the map."
          : "No matches. Paste an address, Google Maps link, or tap the map.",
      );
      await box.fill("hakuba ".repeat(45));
      await expect(page.getByRole("listbox")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await box.fill("白馬");
      await expect(page.getByRole("option").first()).toContainText("白馬");
      await box.fill("ホテル");
      await expect(
        page.getByRole("option", { name: /ホテル白馬/ }).first(),
      ).toBeVisible();

      await box.fill(
        "https://www.google.com/maps/place/Hotel+Hakuba/@36.6971,137.8539,17z",
      );
      // the link's own row (detail "Other"), not the previous query's rows kept on screen
      await press(
        dev,
        page.getByRole("option", { name: /Hotel Hakuba\s*Other/ }),
      );
      await press(dev, page.getByRole("button", { name: "Use as start" }));
      await expect.poll(() => fromParam(page)).toBe("36.69710,137.85390");
      await expect(box).toHaveValue("Hotel Hakuba");
    });

    test("clear the start (box ✕), set a new one, clear it again: the destination stays", async ({
      page,
    }) => {
      await open(page, "/?mode=walk&resort=happo-one");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);

      await press(
        dev,
        page.getByRole("button", { name: "Clear starting point" }),
      );
      await expect.poll(() => fromParam(page)).toBeNull();
      expect(new URL(page.url()).searchParams.get("resort")).toBe("happo-one");
      await expect(toBox(page)).toHaveValue(/Happo-One/);
      await expect(searchBox(page)).toHaveValue("");
      // phones hide the sheet with no start (SPEC-web-app v1.15); laptops keep the hint
      if ((page.viewportSize()?.width ?? 0) < 768)
        await expect(page.locator("[data-sheet]")).toBeHidden();
      else
        await expect(
          page.getByText(/to set\s+your starting point/),
        ).toBeVisible();

      await searchAndPick(dev, page, "Hakuba Tokyu", /Tokyu/);
      await expect.poll(() => fromParam(page)).toMatch(TOKYU.from);
      await expect(toBox(page)).toHaveValue(/Happo-One/);

      await press(
        dev,
        page.getByRole("button", { name: "Clear starting point" }),
      );
      await expect.poll(() => fromParam(page)).toBeNull();
      await expect(toBox(page)).toHaveValue(/Happo-One/);
      await expect(searchBox(page)).toHaveValue("");
    });

    test("star a place, then Start from here (Saved) replaces the start", async ({
      page,
    }) => {
      // no destination yet: the start's place card has the Save star
      await open(page, "/?mode=walk");
      await searchAndPick(dev, page, "Hakuba Tokyu", /Tokyu/);
      await press(
        dev,
        page.getByRole("button", { name: /^Save Hakuba Tokyu/ }),
      );
      await page.getByRole("checkbox", { name: /Starred/ }).check();
      await press(dev, page.getByRole("button", { name: "Done" }));
      await expect
        .poll(() => page.evaluate(() => history.state?.overlay === true))
        .toBe(false);

      await open(page, "/?mode=walk&resort=happo-one");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);

      await press(dev, page.getByRole("button", { name: "Saved places" }));
      await press(dev, page.getByRole("button", { name: /Starred/ }));
      await press(
        dev,
        page.getByRole("button", { name: "Start from here" }).first(),
      );
      await expect.poll(() => fromParam(page)).toMatch(TOKYU.from);
      await expect(searchBox(page)).toHaveValue(TOKYU.name);
      await expect(toBox(page)).toHaveValue(/Happo-One/);
    });

    test("Back after changing the start returns to the previous start", async ({
      page,
    }) => {
      // known: B — changing the start is no Back step (SPEC-web-app v1.32), so Back leaves the app
      test.fail();
      await open(page, "/?mode=walk");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
      await searchAndPick(dev, page, "Hakuba Tokyu", /Tokyu/);
      await expect.poll(() => fromParam(page)).toMatch(TOKYU.from);
      await page.goBack().catch(() => null);
      await expect(page).toHaveURL(/from=36\.6971/, { timeout: 5_000 });
    });

    test("a shared link opens with the start's name, not 'Dropped pin'", async ({
      page,
      browser,
      baseURL,
    }) => {
      await open(page, "/?mode=walk&resort=happo-one");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
      const link = page.url();
      const other = await freshContext(browser, dev, baseURL as string);
      const friend = await other.newPage();
      await open(friend, link);
      // in the panel, which slides in first
      await expect(searchBox(friend)).toHaveValue(HOTEL.name, {
        timeout: 15_000,
      });
      await other.close();
    });
  });
}

// ---------- touch only ----------

for (const dev of [PHONE, SMALL]) {
  test.describe(`${dev.name} touch`, () => {
    test.use(dev.use);

    test("tap a hotel pin: its card is named; Start here makes it the start", async ({
      page,
    }) => {
      await open(page, "/?mode=walk&from=36.6985,137.8376");
      const pin = await hotelPin(page, {
        minX: 0,
        maxY: dev.use.viewport.height * 0.55,
      });
      const cdp = await page.context().newCDPSession(page);
      await touch(cdp, pin, 60);
      const card = pinCard(page);
      await expect(card.getByRole("heading")).toHaveText(pin.name);
      // v1.53: a hotel's card leads to Google Maps
      await expect(
        card.getByRole("link", { name: /^Nearby restaurants/ }),
      ).toBeInViewport({ ratio: 1 });
      await expect(
        card.getByRole("link", { name: /^Directions/ }),
      ).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: test.info().outputPath("hotel-pin-card.png"),
      });
      await card.getByRole("button", { name: "Start here" }).tap();
      await expect(card).toHaveCount(0);
      await expect(searchBox(page)).toHaveValue(pin.name);
    });

    test("long-press → Start here: the box stops showing the old hotel's name", async ({
      page,
    }) => {
      // fixed: S1 — Start here sets the box to the new start ("Dropped pin" if unnamed)
      await open(page, "/?mode=walk&resort=happo-one");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
      await collapseSheet(page);
      const cdp = await page.context().newCDPSession(page);
      const at = await bareMapPoint(page, {
        x: [200, 120, 280, 80, 320],
        y: [130, 160, 190, 220, 250, 280],
      });
      // a plain tap first: it must not edit the trip (v1.7)
      await touch(cdp, at, 60);
      await expect(pinCard(page)).toHaveCount(0);
      expect(fromParam(page)).toMatch(HOTEL.from);
      await touch(cdp, at, 700);
      await expect(pinCard(page)).toBeVisible();
      await pinCard(page).getByRole("button", { name: "Start here" }).tap();
      await expect.poll(() => fromParam(page)).not.toMatch(HOTEL.from);
      await expect(searchBox(page)).toHaveValue("Dropped pin");
      await expect(toBox(page)).toHaveValue(/Happo-One/);
      await expect(searchBox(page)).not.toHaveValue(HOTEL.name, {
        timeout: 5_000,
      });
    });

    test("after picking a suggestion, the start is visible above the sheet", async ({
      page,
    }) => {
      // fixed: F (v1.9) — the search lives in the top card and focusing it no longer grows
      // the sheet, so the start shows (was: the sheet stayed ~80 % tall after a choice)
      await open(page, "/?mode=walk&resort=happo-one");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
      const sheet = page.getByRole("region", { name: "Directions" });
      await expect(async () => {
        const marker = await page
          .getByRole("img", { name: "Starting point" })
          .boundingBox();
        const top = (await sheet.boundingBox())?.y ?? 0;
        expect(marker, "start marker drawn").not.toBeNull();
        expect(marker!.y + marker!.height).toBeLessThan(top);
      }).toPass({ timeout: 6_000 });
    });
  });
}

test.describe(`${PHONE.name} touch: long-press on a hotel pin`, () => {
  test.use(PHONE.use);
  test("a long-press on a hotel pin names the card after the hotel", async ({
    page,
  }) => {
    // fixed: S4 — a long-press on a hotel pin uses the hotel's spot and name
    await open(page, "/?mode=walk&from=36.6985,137.8376");
    const pin = await hotelPin(page, { minX: 0, maxY: 450 });
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, pin, 700);
    await expect(pinCard(page)).toBeVisible();
    await expect(pinCard(page).getByRole("heading")).toHaveText(pin.name, {
      timeout: 3_000,
    });
  });
  test("Go here on a hotel pin's card puts the hotel's name in To", async ({
    page,
  }) => {
    // T81 (SPEC-web-app v1.8): a free destination keeps its name, not "Chosen place"
    await open(page, "/?mode=walk&from=36.6985,137.8376");
    const pin = await hotelPin(page, { minX: 0, maxY: 450 });
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, pin, 700);
    await expect(pinCard(page).getByRole("heading")).toHaveText(pin.name);
    await pinCard(page).getByRole("button", { name: "Go here" }).tap();
    await expect(page).toHaveURL(/dest=pt%3A/);
    await expect(toBox(page)).toHaveValue(pin.name, { timeout: 3_000 });
  });
});

test.describe(`${PHONE.name} touch: pin card near the edge`, () => {
  test.use(PHONE.use);
  test("a pin card dropped near the right edge is fully on screen", async ({
    page,
  }) => {
    // fixed: S6 — the card has no fixed anchor; MapLibre keeps it inside the map
    await open(page, "/?mode=walk&from=36.6985,137.8376");
    const cdp = await page.context().newCDPSession(page);
    // the card is ~223 px wide and centred on the finger: x > 282 pushes it off a 393 screen
    const at = await bareMapPoint(page, {
      x: [360, 350, 370, 340],
      y: [300, 320, 280, 340, 260, 360],
    });
    await touch(cdp, at, 700);
    const card = pinCard(page);
    await expect(card).toBeVisible();
    await expect(card).toBeInViewport({ ratio: 1, timeout: 3_000 });
  });
});

// ---------- mouse only ----------

for (const dev of [LAPTOP, LAPTOP_SMALL]) {
  test.describe(`${dev.name} mouse`, () => {
    test.use(dev.use);

    test("a map click's Start here moves the start and updates the search box", async ({
      page,
    }) => {
      // fixed: A (v1.9 review) — a map-picked start clears the old label, and the From box
      // shows the start's name (was: box "Hotel Hakuba", trip "Dropped pin").
      // A click drops a pin; its card's Start here moves the start (2026-11-25, BC-A1)
      await open(page, "/?mode=walk");
      await searchAndPick(dev, page, "Hotel Hakuba", /Hotel Hakuba/);
      await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
      const w = dev.use.viewport.width;
      const at = await bareMapPoint(page, {
        x: [w - 300, w - 200, w - 400, w - 500],
        y: [200, 260, 320, 380, 440, 500],
      });
      await page.mouse.click(at.x, at.y);
      await pinCard(page).getByRole("button", { name: "Start here" }).click();
      await expect.poll(() => fromParam(page)).not.toMatch(HOTEL.from);
      await expect(searchBox(page)).toHaveValue("Dropped pin");
      await expect(searchBox(page)).not.toHaveValue(HOTEL.name, {
        timeout: 5_000,
      });
    });

    test("a click on a hotel pin starts from that hotel, named", async ({
      page,
    }) => {
      // fixed: E (mouse) — a click drops the hotel's own pin, named, as a tap does (2026-11-25)
      await open(page, "/?mode=walk&from=36.6985,137.8376");
      const pin = await hotelPin(page, {
        minX: 460,
        maxY: dev.use.viewport.height - 60,
      });
      await page.mouse.click(pin.x, pin.y);
      const card = pinCard(page);
      await expect(card.getByRole("heading")).toHaveText(pin.name);
      await card.getByRole("button", { name: "Start here" }).click();
      await expect.poll(() => fromParam(page)).not.toBe("36.69850,137.83760");
      await expect(searchBox(page)).toHaveValue(pin.name, { timeout: 5_000 });
    });
  });
}

test.describe(`${LAPTOP.name}: saved place twice`, () => {
  test.use(LAPTOP.use);
  test("Start from here again after a search: the box shows the saved place", async ({
    page,
  }) => {
    // fixed: S3 — searchLabel only changed on a *different* value, so starting from the
    // same saved place a second time left the last typed name in the box
    await page.addInitScript(() => {
      if (localStorage.getItem("hakuba:saved")) return;
      localStorage.setItem(
        "hakuba:saved",
        JSON.stringify({
          version: 1,
          lists: [
            {
              id: "starred",
              name: "Starred",
              icon: "star",
              hidden: false,
              builtIn: true,
            },
            {
              id: "favorites",
              name: "Favorites",
              icon: "heart",
              hidden: false,
              builtIn: true,
            },
            {
              id: "want-to-go",
              name: "Want to go",
              icon: "flag",
              hidden: false,
              builtIn: true,
            },
          ],
          places: [
            {
              id: "osm:node/tokyu",
              name: "Hakuba Tokyu Hotel",
              coord: { lat: 36.70625, lng: 137.83965 },
              kind: "lodging",
              lists: ["starred"],
              savedAt: "2026-11-03T00:00:00Z",
            },
          ],
        }),
      );
    });
    await open(page, "/?mode=walk");
    const startFromSaved = async () => {
      await page.getByRole("button", { name: "Saved places" }).click();
      await page.getByRole("button", { name: /Starred/ }).click();
      await page.getByRole("button", { name: "Start from here" }).click();
      await expect.poll(() => fromParam(page)).toMatch(TOKYU.from);
    };
    await startFromSaved();
    await expect(searchBox(page)).toHaveValue(TOKYU.name);
    await searchAndPick(LAPTOP, page, "Hotel Hakuba", /Hotel Hakuba/);
    await expect.poll(() => fromParam(page)).toMatch(HOTEL.from);
    await startFromSaved();
    await expect(searchBox(page)).toHaveValue(TOKYU.name, { timeout: 5_000 });
  });
});

// ---------- first visit ----------

for (const dev of DEVICES) {
  test.describe(`${dev.name} first visit`, () => {
    test.use({ ...dev.use, storageState: { cookies: [], origins: [] } });
    test.beforeEach(({ page }) => watchFrames(page));
    test.afterEach(({ page }, info) => reportFrames(page, info));
    // SPEC-web-app v1.30: no title screen; a bare visit opens on the map
    test("a bare visit opens on the map; the first useful action is clear", async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await page.goto("/");
      await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
        timeout: 30_000,
      });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // the in-destination home: what to do now, from Hakuba Station until located.
      // The table has no panel until it is asked for (table-first.spec.ts). Without a GPU this
      // browser is too slow for it, and gets the flat map and its panels once that is measured
      if (process.env.E2E_TABLE !== "1") {
        await expect(page.locator("main")).toHaveAttribute(
          "data-table-look",
          "slow",
          { timeout: 30_000 },
        );
        await expect(
          page.getByRole("button", { name: "All buses" }),
          // the panel slides in by a transition, which waits for a frame (frame-gaps.ts)
        ).toBeInViewport({ timeout: 90_000 });
      } else await page.getByRole("button", { name: "Search · Today" }).click();
      await expect(searchBox(page)).toBeInViewport();
      await expect(
        page.getByRole("region", { name: "Next departures" }),
      ).toBeInViewport();
      // nothing grabs focus (no keyboard pops over the map); the first Tab is the search box
      // (on phones, after the home sheet's handle)
      expect(
        await page.evaluate(() => document.activeElement === document.body),
      ).toBe(true);
      await page.keyboard.press("Tab");
      if (dev.touch) await page.keyboard.press("Tab");
      await expect(searchBox(page)).toBeFocused();
    });
  });
}

// ---------- conditions ----------

test.describe(`${PHONE.name}: search API failing`, () => {
  test.use(PHONE.use);

  test("a 500 from search is shown in place, with the fallbacks named", async ({
    page,
  }) => {
    await page.route("**/api/places/suggest**", (r) =>
      r.fulfill({ status: 500, body: "{}" }),
    );
    await open(page, "/");
    await searchBox(page).fill("Hotel Hakuba");
    await expect(
      page.getByRole("alert").filter({ hasText: "Search is unavailable" }),
    ).toBeInViewport();
  });

  test("with search down, a pasted Maps link still sets the start", async ({
    page,
  }) => {
    // known: R5 — the link is parsed by the same failing /suggest endpoint
    test.fail();
    await page.route("**/api/places/suggest**", (r) =>
      r.fulfill({ status: 500, body: "{}" }),
    );
    await open(page, "/");
    await searchBox(page).fill(
      "https://www.google.com/maps/place/Hotel+Hakuba/@36.6971,137.8539,17z",
    );
    await page
      .getByRole("option", { name: /Hotel Hakuba\s*Other/ })
      .tap({ timeout: 5_000 });
    await expect.poll(() => fromParam(page)).toBe("36.69710,137.85390");
  });

  test("long-press still sets the start while search is down", async ({
    page,
  }) => {
    await page.route("**/api/places/suggest**", (r) =>
      r.fulfill({ status: 500, body: "{}" }),
    );
    await open(page, "/");
    const cdp = await page.context().newCDPSession(page);
    const at = await bareMapPoint(page, {
      x: [200, 120, 280, 80, 320],
      y: [130, 160, 190, 220, 250, 280],
    });
    await touch(cdp, at, 700);
    await pinCard(page).getByRole("button", { name: "Start here" }).tap();
    await expect.poll(() => fromParam(page)).not.toBeNull();
    await expect(searchBox(page)).toHaveValue("Dropped pin");
  });
});

test.describe(`${LAPTOP_SMALL.name}: offline`, () => {
  test.use(LAPTOP_SMALL.use);
  test("typing a hotel while offline says so", async ({ page, context }) => {
    await open(page, "/?mode=walk&resort=happo-one");
    await context.setOffline(true);
    await searchBox(page).fill("Hotel Hakuba");
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: /offline|unavailable|connection/i }),
    ).toBeVisible({ timeout: 6_000 });
  });
});

test.describe(`${SMALL.name}: slow 3G`, () => {
  test.use(SMALL.use);
  test("suggestions still arrive and set the start", async ({ page }) => {
    await open(page, "/");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: (400 * 1024) / 8,
      uploadThroughput: (400 * 1024) / 8,
    });
    await searchBox(page).fill("Hakuba Highland");
    await page
      .getByRole("option", { name: /Highland/ })
      .first()
      .tap({ timeout: 20_000 });
    await page.getByRole("button", { name: "Use as start" }).tap();
    await expect
      .poll(() => fromParam(page), { timeout: 20_000 })
      .not.toBeNull();
  });
});

test.describe(`${PHONE.name}: location`, () => {
  test.use({ ...PHONE.use, permissions: [] });
  test("there is a 'use my location' way to set the start", async ({
    page,
  }) => {
    // fixed: M15 — no control set the start from the device's location
    await open(page, "/");
    await expect(
      page.getByRole("button", {
        name: /my location|current location|near me/i,
      }),
    ).toBeVisible({ timeout: 3_000 });
  });
});

test.describe(`${PHONE.name}: Asia/Taipei time zone`, () => {
  test.use({ ...PHONE.use, timezoneId: "Asia/Taipei" });
  test("setting the start by a Japanese name works the same", async ({
    page,
  }) => {
    await open(page, "/?mode=walk");
    await searchBox(page).fill("ホテル白馬");
    await page
      .getByRole("option", { name: /ホテル白馬/ })
      .first()
      .tap();
    await page.getByRole("button", { name: "Use as start" }).tap();
    await expect
      .poll(() => fromParam(page))
      .toMatch(/^36\.697\d*,137\.853\d*$/);
    await expect(searchBox(page)).toHaveValue(HOTEL.name); // the place, by its English name
  });
});

test.describe(`${LAPTOP.name}: Maps links without coordinates`, () => {
  test.use(LAPTOP.use);

  test("a place link without @lat,lng still finds the named place", async ({
    page,
  }) => {
    // known: S5 — the API returns [] and the UI says "No matches. Paste a Google Maps
    // link…" right after one was pasted; the name in /place/<name>/ is ignored
    test.fail();
    await open(page, "/");
    await searchBox(page).fill(
      "https://www.google.com/maps/place/Hotel+Hakuba/",
    );
    await expect(
      page.getByRole("option", { name: /Hotel Hakuba/ }).first(),
    ).toBeVisible({
      timeout: 5_000,
    });
  });

  test("a short-link outage shows the search alert, not an empty list", async ({
    page,
  }) => {
    await page.route("**/api/places/suggest**", (r) =>
      r.request().url().includes("goo.gl")
        ? r.fulfill({
            status: 502,
            json: {
              code: "UPSTREAM_UNAVAILABLE",
              error: "upstream_unavailable",
              source: "gmaps-link",
            },
          })
        : r.fallback(),
    );
    await open(page, "/");
    await searchBox(page).fill("https://maps.app.goo.gl/AbCdEf123");
    await expect(
      page.getByRole("alert").filter({ hasText: "Search is unavailable" }),
    ).toBeVisible();
    await expect(page.getByText(/No matches/)).toHaveCount(0);
  });
});
