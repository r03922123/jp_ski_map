import { devices, expect, type Page, test } from "@playwright/test";
import type { Resort, ResortSnow } from "@/lib/api";
import { fmtCm } from "@/lib/snow-contract";
import { fixDay } from "./fixed-day";

// SPEC-parchment-map. The catalogue and the buses are the API's own; the snow is fixDay's,
// as CI's API has no way out to the resorts' pages.
const labels = (page: Page) => page.locator("[data-parchment-resort]");
const state = (page: Page, is: string) =>
  expect(page.locator("[data-parchment]")).toHaveAttribute(
    "data-parchment",
    is,
  );

const sheet = (page: Page) => page.locator(".pm-sheet");
/** The map rests at a level and its ink is drawn for it. */
const at = async (page: Page, level: string) => {
  await expect(sheet(page)).toHaveAttribute("data-level", level);
  await expect(sheet(page)).toHaveAttribute("data-settled", "true");
};
const scale = async (page: Page) =>
  Number(await sheet(page).getAttribute("data-scale"));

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

test("the layers panel has the way in, and the page the way back", async ({
  page,
}) => {
  await page.goto("/");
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

const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
test.describe("on a phone", () => {
  test.use({ ...iphone, viewport: { width: 390, height: 844 } });

  test("a tap on a resort brings it above its card, and the valley is one tap away", async ({
    page,
  }) => {
    await page.goto("/parchment?open=1");
    await at(page, "valley");
    const first = await scale(page);
    await labels(page)
      .and(page.locator("[data-parchment-resort='goryu']"))
      .tap();
    await at(page, "resort");
    expect(await scale(page)).toBeGreaterThan(first * 3);
    const card = await page.locator("[data-ink-card='goryu']").boundingBox();
    // the resort's lifts are in the part of the map the card leaves free
    const lifts = await page
      .locator("[data-ink-resort='goryu'] [data-ink-lift]")
      .evaluateAll((all) => all.map((g) => g.getBoundingClientRect().toJSON()));
    expect(lifts.length).toBe(11);
    for (const b of lifts) {
      expect(b.top).toBeGreaterThanOrEqual(0);
      expect(b.bottom).toBeLessThanOrEqual((card?.y ?? 0) + 2);
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(390);
    }
    await page.getByRole("button", { name: "Close" }).tap();
    await expect(page.locator("[data-ink-card]")).toHaveCount(0);
    await at(page, "resort"); // still there, now to look at
    await page.locator("[data-go-level='valley']").tap();
    await at(page, "valley");
    expect(errors).toEqual([]);
  });

  test("two fingers zoom the map, not the page", async ({ page }) => {
    await page.goto("/parchment?open=1");
    await at(page, "valley");
    const first = await scale(page);
    const box = await sheet(page).boundingBox();
    if (!box) throw new Error("no sheet");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", d: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd"
            ? []
            : [
                { x: x - d, y, id: 1 },
                { x: x + d, y, id: 2 },
              ],
      });
    await touch("touchStart", 30);
    for (let d = 40; d <= 120; d += 10) await touch("touchMove", d);
    await touch("touchEnd", 0);
    await expect.poll(() => scale(page)).toBeGreaterThan(first * 2.5);
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  });
});
