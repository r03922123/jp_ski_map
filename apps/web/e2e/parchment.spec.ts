import { expect, test } from "@playwright/test";
import type { Resort, ResortSnow } from "@/lib/api";
import { fmtCm } from "@/lib/snow-contract";
import { fixDay } from "./fixed-day";
import { at, labels, scale, sheet, state } from "./parchment";

// SPEC-parchment-map. The catalogue and the buses are the API's own; the snow is fixDay's,
// as CI's API has no way out to the resorts' pages.
let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await fixDay(page);
});

test("the resorts on the parchment are the API's, north to south, with its snow", async ({
  page,
  request,
}) => {
  const resorts: Resort[] = await (await request.get("/api/resorts")).json();
  const answer = page.waitForResponse("**/api/snow/resorts");
  await page.goto("/parchment?open=1");
  const snow: ResortSnow[] = await (await answer).json();
  await expect(labels(page)).toHaveCount(resorts.length);
  const drawn = await labels(page).evaluateAll((all) =>
    all.map((el) => ({
      id: el.dataset.parchmentResort ?? "",
      y: Number.parseFloat(el.style.top),
    })),
  );
  expect(new Set(drawn.map((d) => d.id))).toEqual(
    new Set(resorts.map((r) => r.id)),
  );
  const north = [...resorts].sort(
    (a, b) => b.accessPoints[0].coord.lat - a.accessPoints[0].coord.lat,
  );
  expect(drawn.sort((a, b) => a.y - b.y).map((d) => d.id)).toEqual(
    north.map((r) => r.id),
  );
  for (const s of snow)
    await expect(
      page.locator(
        `[data-parchment-resort='${s.resortId}'] [data-parchment-depth]`,
      ),
    ).toHaveText(fmtCm(s.reportedDepthCm));
  expect(errors).toEqual([]);
});

test("a link to a resort opens its card, also after a reload", async ({
  page,
}) => {
  await page.goto("/parchment?open=1&resort=goryu");
  for (const again of [false, true]) {
    if (again) await page.reload();
    const card = page.locator("[data-ink-card='goryu']");
    await expect(card.locator("[data-snow-depth]")).toContainText("110cm");
    await expect(card.locator("[data-snow-depth]")).toContainText(
      "Updated · hakubavalley.com · 07:31",
    );
    await expect(card.locator("[data-lift-status]")).toContainText("8 / 12");
  }
  // the one that reported nothing says so; it lies off the map drawn close round Goryu
  await page.locator("[data-go-level='valley']").click();
  await at(page, "valley");
  await labels(page)
    .and(page.locator("[data-parchment-resort='jigatake']"))
    .click();
  const card = page.locator("[data-ink-card='jigatake']");
  await expect(card.locator("[data-snow-depth]")).toContainText("—");
  await expect(card).toContainText("No report today");
  await expect(page).toHaveURL(/open=1&resort=jigatake/);
});

test("footprints walk a chosen line, and stop with the tab hidden", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await page.locator("[data-parchment-route='v2']").click();
  const prints = page.locator("[data-footprints='v2']");
  await expect(prints).toBeAttached();
  await expect(page.locator("[data-line-stops] li").first()).toBeVisible();
  const where = () =>
    prints.locator("[data-footprint]").evaluateAll((feet) =>
      feet
        .map((f) => {
          const m = (f as SVGGElement).getCTM();
          return `${m?.e.toFixed(1)},${m?.f.toFixed(1)}`;
        })
        .join(" "),
    );
  const start = await where();
  await expect.poll(where, { timeout: 15_000 }).not.toBe(start);

  const hide = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => h,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  const paused = () =>
    prints.evaluate((svg) => (svg as SVGSVGElement).animationsPaused());
  await hide(true);
  expect(await paused()).toBe(true);
  await hide(false);
  expect(await paused()).toBe(false);

  // another line: the old walk is gone and the new one begins at its start
  await page.locator("[data-parchment-route='e2']").click();
  await expect(prints).toHaveCount(0);
  await expect(page.locator("[data-footprints='e2']")).toBeAttached();
  await expect(page.locator("[data-footprints]")).toHaveCount(1);
  expect(errors).toEqual([]);
});

for (const [width, height] of [
  [1280, 900],
  [390, 844],
  [360, 740],
])
  test(`unfolds, skips and folds with nothing off the side at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/parchment");
    const fits = async () =>
      expect(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(0);
    await state(page, "blank");
    await expect(labels(page)).toHaveCount(0);
    await fits();
    // by keyboard: unfold, a resort, a line, fold
    await page.getByRole("button", { name: "Unfold the map" }).press("Enter");
    await state(page, "open");
    await expect(labels(page)).toHaveCount(10);
    await fits();
    await labels(page).first().press("Enter");
    await expect(page.locator("[data-ink-card]")).toBeVisible();
    // the depth is the card's largest text, and no source runs into the one beside it
    const [depth, fresh] = ["[data-snow-depth]", "[data-snow-new]"].map((n) =>
      page.locator(n),
    );
    const size = await depth
      .locator("p")
      .nth(1)
      .evaluate((p) => Number.parseFloat(getComputedStyle(p).fontSize));
    expect(size).toBe(48);
    for (const stat of [depth, fresh])
      expect(
        await stat.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-ink-card]")).toHaveCount(0);
    await expect(labels(page).first()).toBeFocused();
    // no label of the whole valley lies on another or leaves the screen
    await page.getByRole("button", { name: "Whole valley" }).press("Enter");
    await at(page, "valley");
    for (const label of await labels(page).all())
      await expect(label).toBeVisible();
    const boxes = await labels(page).evaluateAll((all) =>
      all.map((el) => el.getBoundingClientRect().toJSON()),
    );
    boxes.forEach((a, i) => {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(width);
      for (const b of boxes.slice(i + 1))
        expect(
          a.left < b.right &&
            b.left < a.right &&
            a.top < b.bottom &&
            b.top < a.bottom,
          `${JSON.stringify(a)} on ${JSON.stringify(b)}`,
        ).toBe(false);
    });
    await page.locator("[data-parchment-route='e1']").press("Enter");
    await expect(
      page.locator("[data-line-detail='e1'] li").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Fold the map" }).press("Enter");
    await state(page, "blank");
    await fits();
    await page.getByRole("button", { name: "Skip reveal" }).press("Enter");
    await state(page, "open");
    expect(errors).toEqual([]);
  });

test("reduced motion: the map at once and no footprints", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/parchment");
  await page.getByRole("button", { name: "Unfold the map" }).click();
  await state(page, "open");
  await page.locator("[data-parchment-route='v2']").click();
  await expect(page.locator("[data-line-stops] li").first()).toBeVisible();
  await expect(page.locator("[data-chosen-line='v2']")).toBeAttached();
  await expect(page.locator("[data-footprints]")).toHaveCount(0);
});

test("no snow answer: an error and no numbers, and the map is still there", async ({
  page,
}) => {
  await page.route("**/api/snow/resorts", (route) =>
    route.fulfill({ status: 502, json: { detail: "down" } }),
  );
  await page.goto("/parchment?open=1");
  await expect(page.getByText("The snow reports can't be read")).toBeVisible();
  await expect(labels(page)).toHaveCount(10);
  await expect(page.locator("[data-parchment-depth]")).toHaveCount(0);
});

for (const name of ["Unfold the map", "Skip reveal"])
  test(`"${name}" pressed before the page's script is there still opens the map`, async ({
    page,
  }) => {
    let press = () => {};
    const pressed = new Promise<void>((done) => {
      press = done;
    });
    await page.route("**/_next/static/**/*.js*", async (route) => {
      await pressed;
      await route.fallback();
    });
    await page.goto("/parchment?resort=goryu", { waitUntil: "commit" });
    await page.getByRole("button", { name }).click({ noWaitAfter: true });
    await expect(page).toHaveURL(/\?open=1&resort=goryu$/);
    press();
    await state(page, "open");
    await expect(page.locator("[data-ink-card='goryu']")).toBeVisible();
  });

test("the layers panel has the way in, and the page the way back", async ({
  page,
}) => {
  await page.goto("/");
  // the map's buttons are in the server's page: a click before the script is there is lost
  await expect(page.locator("main[data-map-loaded='true']")).toBeAttached({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Map layers" }).click();
  await page.getByRole("link", { name: "Parchment map" }).click();
  await expect(page).toHaveURL(/\/parchment$/);
  await page.getByRole("button", { name: "Skip reveal" }).click();
  await expect(page.locator("[data-unofficial]")).toContainText(
    "Not affiliated",
  );
  await expect(
    page.getByRole("link", { name: "Open the 3D map" }),
  ).toHaveAttribute("href", "/");
});

// --- v1.2: every working part of the valley is drawn, and one can come closer ---

test("lifts, runs, stations, huts and stops are drawn, and landmarks by their level", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  const count = (what: string) => page.locator(what).count();
  await expect(page.locator("[data-ink-resort]")).toHaveCount(10);
  await expect(page.locator("[data-ink-ground] path").first()).toBeAttached();
  expect(await count("[data-ink-lift]")).toBe(92);
  await expect.poll(() => count("[data-ink-stop]")).toBeGreaterThan(80);
  const name = (text: string) =>
    page.locator(".pm-name").filter({ hasText: text });
  for (const text of [
    "Lake Aoki",
    "Lake Nakatsuna",
    "Lake Kizaki",
    "Himekawa",
    "Mt. Shirouma",
    "Mt. Goryu",
  ])
    await expect(name(text)).toBeVisible();
  await expect(page.locator(".pm-name[data-name='hut']")).toHaveCount(0);

  await page.locator("[data-go-level='area']").click();
  await at(page, "area");
  expect(await count("[data-ink-station]")).toBe(2 * 92);
  await expect(page.locator("[data-way='link']").first()).toBeAttached();
  expect(await count(".pm-name[data-name='hut']")).toBeGreaterThan(0);
  expect(await count("[data-ink-place='hut']")).toBeGreaterThan(10);

  await labels(page)
    .and(page.locator("[data-parchment-resort='happo-one']"))
    .click();
  await at(page, "resort");
  await expect(name("Gondola Adam")).toBeVisible();
  expect(await count(".pm-name[data-name='lift']")).toBeGreaterThan(4);
  await expect(name("on foot").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("only a resort's own report of new snow gives it ink", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  const ink = async (id: string) =>
    page.locator(`[data-ink-resort='${id}']`).getAttribute("data-snow-ink");
  await expect.poll(() => ink("happo-one")).toBe("1.00"); // 24 cm, the most
  const [goryu, hakuba47] = [await ink("goryu"), await ink("hakuba47")];
  expect(Number(goryu)).toBeGreaterThan(Number(hakuba47));
  expect(Number(hakuba47)).toBeGreaterThan(0);
  // two have only the model's figure, one has nothing
  for (const id of ["sanosaka", "kashimayari", "jigatake"])
    expect(await ink(id)).toBe("none");
});

test("wheel, drag, buttons and keys move the map, and the wheel gives the page back", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  const first = await scale(page);
  const box = await sheet(page).boundingBox();
  if (!box) throw new Error("no sheet");
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, -120);
  await page.mouse.wheel(0, -120);
  await expect.poll(() => scale(page)).toBeGreaterThan(first * 1.2);
  // a drag that begins on a label moves the map and opens nothing
  const goryu = labels(page).and(
    page.locator("[data-parchment-resort='goryu']"),
  );
  const from = await goryu.boundingBox();
  if (!from) throw new Error("no label");
  await page.mouse.move(from.x + 10, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 70, from.y + 68, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("[data-ink-card]")).toHaveCount(0);
  await expect(sheet(page)).toHaveAttribute("data-settled", "true");
  const to = await goryu.boundingBox();
  expect(Math.abs((to?.y ?? 0) - from.y - 60)).toBeLessThan(45);

  const before = await scale(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => scale(page)).toBeGreaterThan(before * 1.5);
  await sheet(page).focus();
  await page.keyboard.press("-");
  await page.keyboard.press("0");
  await at(page, "valley");
  await expect.poll(() => scale(page)).toBeCloseTo(first, 2);
  expect(errors).toEqual([]);
});

// --- v1.3: a shuttle trip. The timetable is the API's own, on a day that has both lines ---
const TRIP_DAY = "2026-12-29T09:40:00+09:00";

test("Cortina to Jigatake by keyboard: both rides, the wait and four times", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(TRIP_DAY));
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/bus/journeys")) asked.push(r.url());
  });
  await page.goto("/parchment?open=1");
  await expect(page.locator("[data-parchment-line]").first()).toBeAttached();
  await page.getByLabel("From", { exact: true }).focus();
  await page.keyboard.type("Hakuba Cor");
  expect(asked).toEqual([]);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("To", { exact: true })).toBeFocused();
  await page.keyboard.type("Jiga");
  await expect(page).toHaveURL(/\?open=1&from=cortina&to=jigatake$/);
  await expect(page.locator("[data-trip-status]")).toContainText(
    "10:10 → 12:28",
  );
  const trip = page.locator("[data-trip]");
  await expect(trip.locator("time")).toHaveText([
    "10:10",
    "10:50",
    "11:20",
    "12:28",
  ]);
  await expect(trip.locator("[data-trip-wait]")).toHaveText(
    "Wait 30 min at Hakuba Happo Bus Terminal",
  );
  await expect(page.locator("[data-trip-ride]")).toHaveCount(2);
  await expect(page.locator("[data-name='wait']")).toHaveText("Wait 30 min");
  await expect(page.locator("[data-name='ride']")).toHaveText(["V2", "V1"]);
  await expect(page.locator("[data-footprints='trip']")).toBeAttached();
  expect(asked).toHaveLength(1);
  // the same after a reload, and with the resort of the address
  await page.goto("/parchment?open=1&resort=goryu&from=cortina&to=jigatake");
  await expect(page.locator("[data-ink-card='goryu']")).toBeVisible();
  await expect(trip.locator("time")).toHaveCount(4);
  await page.getByRole("button", { name: "日本語" }).click();
  await expect(trip.locator("[data-trip-wait]")).toContainText("待ち時間 30分");
  await expect(trip.locator("time")).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("after the last bus the next day's trip is one press away", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-29T21:00:00+09:00"));
  await page.goto("/parchment?open=1&from=cortina&to=jigatake");
  await expect(page.locator("[data-trip-status]")).toContainText(
    "No shuttle trip left on Tue 29 Dec after 21:00",
  );
  await expect(page.locator("[data-trip-ride]")).toHaveCount(0);
  await page.getByRole("button", { name: "Show Wed 30 Dec" }).click();
  await expect(page.locator("[data-trip-status]")).toContainText("Wed 30 Dec");
  await expect(page.locator("[data-trip-ride]")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("a trip chosen on the page is framed, whatever resort the address had", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(TRIP_DAY));
  const ends = "from=cortina&to=jigatake";
  const wait = page.locator("[data-name='wait']");
  await page.goto(`/parchment?open=1&${ends}`);
  await expect(wait).toBeVisible();
  await expect(sheet(page)).toHaveAttribute("data-settled", "true");
  const whole = await scale(page);
  // an id the API doesn't know is no resort: a short trip is still brought near
  await page.goto("/parchment?open=1&resort=niseko&from=cortina&to=norikura");
  await expect(page.locator("[data-trip-status]")).toContainText("→");
  await expect.poll(() => scale(page)).toBeGreaterThan(whole * 1.05);
  await page.goto(`/parchment?open=1&resort=goryu&${ends}`);
  await expect(page.locator("[data-trip-ride]")).toHaveCount(2);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const to = page.getByLabel("To", { exact: true });
  await to.selectOption("norikura");
  await expect(page.locator("[data-trip-status]")).toContainText("→");
  await expect.poll(() => scale(page)).toBeGreaterThan(whole * 1.05);
  await to.selectOption("jigatake");
  await expect(page.locator("[data-trip-ride]")).toHaveCount(2);
  await expect.poll(() => scale(page)).toBeCloseTo(whole, 2);
  await expect(wait).toBeVisible();
  expect(errors).toEqual([]);
});

test("the Area label for Kashimayari stays inside the sheet", async ({
  page,
}) => {
  await page.goto("/parchment?open=1&resort=kashimayari");
  await at(page, "resort");
  await page.locator("[data-go-level=area]").click();
  await at(page, "area");
  await page.evaluate(() => document.fonts.ready);
  const name = page.locator("[data-parchment-resort=kashimayari]");
  await expect(name).toBeVisible();
  const frame = await sheet(page).boundingBox();
  const box = await name.boundingBox();
  if (!frame || !box) throw new Error("missing label or frame");
  expect(box.x - frame.x).toBeGreaterThanOrEqual(5);
  expect(frame.x + frame.width - box.x - box.width).toBeGreaterThanOrEqual(5);
});
