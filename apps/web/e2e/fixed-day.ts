import { expect, type Page } from "@playwright/test";

/** Snow, weather, buses and the clock fixed, for the visual baselines. */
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

// each page has its own time; two resorts report no new snow, so theirs is the model's
const at = (i: number) => `2026-12-23T07:3${i}:00+09:00`;
const isModel = (i: number) => i === 7 || i === 8;

const snow = RESORTS.map((resortId, i) => ({
  resortId,
  baseDepthCm: null,
  summitDepthCm: null,
  newSnowCm: i === 9 ? null : 24 - 2 * i,
  newSnowAsOf: isModel(i) ? AS_OF : at(i),
  newSnowSource: isModel(i) ? "Open-Meteo model estimate" : VALLEY,
  temperatureC: -11 + i,
  temperatureAsOf: AS_OF,
  temperatureSource: "Weathernews forecast",
  elevationM: 1829 - 60 * i,
  depthSource: i === 9 ? null : "reported",
  source: i === 9 ? "No depth data" : VALLEY,
  reportedDepthCm: i === 9 ? null : 120 - 10 * i,
  reportedDepthAt: resortId === "happo-one" ? "黒菱" : null,
  asOf: i === 9 ? AS_OF : at(i),
  lifts:
    i === 9 ? null : { open: 9 - i, total: 12, asOf: at(i), source: VALLEY },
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
    surfaceReport:
      i < 5
        ? {
            text: "乾雪",
            source: "Reported (SURF&SNOW)",
            asOf: null,
            fetchedAt: AS_OF,
          }
        : null,
  })),
};
// both forecasts cover every part and agree, so that a part is one number and the list has bars
const ESTIMATED_BY = ["Weathernews forecast", "Open-Meteo model estimate"];
const part = (start: string, end: string, snowCm: number, source: string) => ({
  start,
  end,
  snowCm,
  summitMinC: -12,
  summitMaxC: -6,
  source,
  asOf: AS_OF,
  estimates: ESTIMATED_BY.map((by) => ({ source: by, snowCm, asOf: AS_OF })),
});
export const skiDays = RESORTS.map((resortId, i) => ({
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
    sun: { azimuthDeg: 134 + 15 * h, altitudeDeg: 14 - 3 * h },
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

/** The day's answers, for a test that opens the page itself. */
export async function fixDay(page: Page) {
  await page.clock.setFixedTime(new Date(NOW));
  const answers: [string, unknown][] = [
    ["**/api/snow/resorts", snow],
    // the resorts outside the valley (e2e/japan.spec.ts has its own)
    ["**/api/japan/snow", { source: "Weathernews", asOf: AS_OF, resorts: [] }],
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
}

export async function open(page: Page, url = "/") {
  await fixDay(page);
  await page.goto(url);
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 60_000,
  });
}

/** Nothing on the map is still loading or moving. */
export const settled = (page: Page) =>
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
