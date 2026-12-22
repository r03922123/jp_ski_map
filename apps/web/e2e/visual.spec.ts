import { expect, type Page, test } from "@playwright/test";
import { devOnly } from "./dev-only";

/**
 * Visual baselines (Phase 2): the map from three fixed viewpoints, and the phone's screens at
 * 390 px. Snow, weather, buses and the clock are fixed, so a difference is the design's. The
 * basemap's tiles are live, so a few pixels may differ. Kept for the Mac that runs the e2e:
 * another system draws text its own way.
 */
test.skip(process.platform !== "darwin", "baselines are from macOS");
test.describe.configure({ timeout: 90_000 });
// no falling snow, no sliding sheet
test.use({ contextOptions: { reducedMotion: "reduce" } });

const NOW = "2026-12-23T08:30:00+09:00";
const AS_OF = "2026-12-23T08:00:00+09:00";
const RESORTS = [
  "happo-one",
  "goryu",
  "hakuba47",
  "iwatake",
  "tsugaike",
  "norikura",
  "cortina",
  "sanosaka",
  "kashimayari",
  "jigatake",
];
const VALLEY = "Reported by the resort (hakubavalley.com)";

const snow = RESORTS.map((resortId, i) => ({
  resortId,
  baseDepthCm: null,
  summitDepthCm: null,
  newSnowCm: i === 9 ? null : 24 - 2 * i,
  newSnowAsOf: AS_OF,
  newSnowSource: "Open-Meteo model estimate",
  temperatureC: -11 + i,
  temperatureAsOf: AS_OF,
  temperatureSource: "Weathernews forecast",
  elevationM: 1829 - 60 * i,
  depthSource: i === 9 ? null : "reported",
  source: i === 9 ? "No depth data" : VALLEY,
  reportedDepthCm: i === 9 ? null : 120 - 10 * i,
  reportedDepthAt: resortId === "happo-one" ? "黒菱" : null,
  asOf: AS_OF,
  lifts:
    i === 9 ? null : { open: 9 - i, total: 12, asOf: AS_OF, source: VALLEY },
}));
const weather = {
  asOf: AS_OF,
  radar: null,
  resorts: RESORTS.map((resortId, i) => ({
    resortId,
    asOf: AS_OF,
    isOpen: i < 7,
    statusText: null,
    snowDepthCm: null,
    snowQuality: null,
    headline: null,
    summitTempC: -11 + i,
    baseTempC: -3,
    windSpeedMs: 3,
    windDirDeg: 270,
    snowfallNext24HCm: 5,
    weatherCode: 400,
    surface: i < 5 ? "powder" : null,
    surfaceSource: i < 5 ? "Reported (SURF&SNOW)" : null,
  })),
};
const part = (start: string, end: string, snowCm: number, source: string) => ({
  start,
  end,
  snowCm,
  summitMinC: -12,
  summitMaxC: -6,
  source,
  asOf: AS_OF,
});
const skiDays = RESORTS.map((resortId, i) => ({
  resortId,
  hoursSource: "Weathernews forecast",
  hoursAsOf: AS_OF,
  days: ["22", "23", "24"].map((eve, n) => {
    const day = `2026-12-${Number(eve) + 1}`;
    return {
      date: day,
      overnight: part(
        `2026-12-${eve}T16:00:00+09:00`,
        `${day}T06:00:00+09:00`,
        14 - i - 4 * n > 0 ? 14 - i - 4 * n : 0,
        "Open-Meteo model estimate",
      ),
      daytime: part(
        `${day}T06:00:00+09:00`,
        `${day}T16:00:00+09:00`,
        6 - n,
        "Weathernews forecast",
      ),
      windMaxMs: 16,
      flags: ["strong_wind", "night_freeze"],
    };
  }),
  hours: Array.from({ length: 24 }, (_, h) => ({
    at: new Date(Date.parse(AS_OF) + h * 3_600_000).toISOString(),
    tempC: -10 + (h % 6),
    snowCm: (h * 7) % 4,
    windMs: 3 + (h % 5),
    weatherCode: 400,
  })),
}));
const bus = (resortId: string, minutes: number, routeId: string) => ({
  resortId,
  lineId: routeId,
  routeId,
  routeName: routeId,
  trip: minutes,
  boardStopId: "stop-jr-hakuba",
  boardStopName: "JR Hakuba Station",
  boardStopCoord: null,
  alightStopId: "x",
  walkS: 40,
  departsAt: new Date(Date.parse(NOW) + minutes * 60_000).toISOString(),
  arrivesAt: null,
  rideS: 60 * (8 + minutes),
  waitS: 0,
  timed: true,
  firstStopName: "",
  sourceFile: "",
  sourceUrl: null,
  rideStops: [],
});
const buses = {
  status: "ok",
  basis: "published",
  nextServiceDate: null,
  newerSourcePending: false,
  resorts: RESORTS.slice(0, 6).map((resortId, i) => ({
    resortId,
    options: [bus(resortId, 6 + 9 * i, i % 2 ? "e3" : "v2")],
  })),
};

async function open(page: Page) {
  await page.clock.setFixedTime(new Date(NOW));
  const answers: [string, unknown][] = [
    ["**/api/snow/resorts", snow],
    ["**/api/snow/ski-days", skiDays],
    ["**/api/weather", weather],
    ["**/api/bus/options?*", buses],
  ];
  for (const [url, json] of answers)
    await page.route(url, (route) => route.fulfill({ json }));
  // the real walks, in the order of the snow above
  await page.route("**/api/rank?*", async (route) => {
    const response = await route.fetch();
    const ranked: { resortId: string; rank: number }[] = await response.json();
    ranked.sort(
      (a, b) => RESORTS.indexOf(a.resortId) - RESORTS.indexOf(b.resortId),
    );
    for (const [i, r] of ranked.entries()) r.rank = i + 1;
    await route.fulfill({ response, json: ranked });
  });
  await page.goto("/");
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
}

/** Nothing on the map is still loading or moving. */
const settled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        const map = (
          window as unknown as {
            __hakubaMap: {
              once: (e: string, f: () => void) => void;
              triggerRepaint: () => void;
            };
          }
        ).__hakubaMap;
        map.once("idle", () => done());
        map.triggerRepaint();
      }),
  );

test.describe("the map", () => {
  test.use({ viewport: { width: 800, height: 560 } });
  for (const [name, center, zoom] of [
    ["happo-summit", [137.806, 36.6985], 13.2],
    ["goryu", [137.833, 36.6625], 13.2],
    ["village", [137.8605, 36.6985], 13.6],
  ] as const)
    test(`viewpoint: ${name}`, async ({ page }) => {
      devOnly("moves the map through window.__hakubaMap");
      await open(page);
      await page.addStyleTag({
        content:
          "body *:not(.maplibregl-map):not(.maplibregl-map *):not(:has(.maplibregl-map)){visibility:hidden!important}.maplibregl-marker,.maplibregl-control-container{display:none!important}",
      });
      await page.evaluate(
        ([center, zoom]) =>
          (
            window as unknown as {
              __hakubaMap: { jumpTo: (o: object) => void };
            }
          ).__hakubaMap.jumpTo({ center, zoom }),
        [center, zoom] as const,
      );
      await settled(page);
      await expect(page).toHaveScreenshot(`map-${name}.png`, {
        maxDiffPixelRatio: 0.005,
      });
    });
});

test.describe("390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const handle = (page: Page) => page.locator("[data-sheet] > button").first();

  test("home: peek, half and full", async ({ page }) => {
    devOnly("waits for the map through window.__hakubaMap");
    await open(page);
    await expect(page.locator("[data-departure-mins]").first()).toBeVisible();
    // the phone folds the map's credits after five seconds
    await expect(page.locator(".maplibregl-compact-show")).toHaveCount(0, {
      timeout: 10_000,
    });
    await settled(page);
    const shot = (name: string) =>
      expect(page).toHaveScreenshot(name, { maxDiffPixelRatio: 0.005 });
    await shot("home-half.png");
    await handle(page).press("ArrowDown");
    await shot("home-peek.png");
    await handle(page).press("ArrowUp");
    await handle(page).press("ArrowUp");
    await expect(page.locator("[data-ranked-resort]")).toHaveCount(10);
    await shot("home-full.png");
  });

  test("resort: half sheet and page", async ({ page }) => {
    await open(page);
    await page
      .locator("[data-resort-marker='happo-one']")
      .dispatchEvent("click");
    const card = page.locator("[data-map-card]");
    await expect(
      card.locator("[data-elevation-profile=terrain]"),
    ).toBeVisible();
    await expect(card).toHaveScreenshot("resort-half.png", {
      maxDiffPixelRatio: 0.002,
    });
    await card.getByRole("button", { name: "Full report" }).click();
    await expect(card.locator("[data-ski-day]")).toBeVisible();
    await expect(card).toHaveScreenshot("resort-page.png", {
      maxDiffPixelRatio: 0.002,
    });
  });
});
