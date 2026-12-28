import { devices, expect, test } from "@playwright/test";
import { fixDay } from "./fixed-day";
import { at, labels, scale, sheet } from "./parchment";

// SPEC-parchment-map on an emulated iPhone, 390 × 844 with touch. A check of its own in CI.
const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
test.use({ ...iphone, viewport: { width: 390, height: 844 } });

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await fixDay(page);
});

test("the whole valley: every lift, the three lakes, and ink only for a report", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  await expect(page.locator("[data-ink-ground] path").first()).toBeAttached();
  await expect(page.locator("[data-ink-lift]")).toHaveCount(92);
  for (const lake of ["Lake Aoki", "Lake Nakatsuna", "Lake Kizaki"])
    await expect(
      page.locator(".pm-name").filter({ hasText: lake }),
    ).toBeVisible();
  const ink = (id: string) => page.locator(`[data-ink-resort='${id}']`);
  await expect(ink("happo-one")).toHaveAttribute("data-snow-ink", "1.00");
  await expect(ink("jigatake")).toHaveAttribute("data-snow-ink", "none");
  await page.locator("[data-go-level='area']").tap();
  await at(page, "area");
  await expect(page.locator("[data-way='link']").first()).toBeAttached();
  await expect(page.locator("[data-ink-station]")).toHaveCount(2 * 92);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("a tap on a resort brings it above its card, and the valley is one tap away", async ({
  page,
}) => {
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  const first = await scale(page);
  await labels(page).and(page.locator("[data-parchment-resort='goryu']")).tap();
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

test("a trip's wait can be read and lies on no resort's name", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-29T09:40:00+09:00"));
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  await page.locator("[data-trip-end='from']").selectOption("cortina");
  await page.locator("[data-trip-end='to']").selectOption("jigatake");
  const wait = page.locator("[data-name='wait']");
  await expect(wait).toHaveText("Wait 30 min");
  await expect(sheet(page)).toHaveAttribute("data-settled", "true");
  await expect(wait).toBeInViewport({ ratio: 1 });
  const size = await wait.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).fontSize),
  );
  expect(size).toBeGreaterThanOrEqual(14);
  const box = await wait.boundingBox();
  if (!box) throw new Error("no wait");
  // both ends of the trip are in the frame with it
  for (const end of ["cortina", "jigatake"])
    await expect(
      labels(page).and(page.locator(`[data-parchment-resort='${end}']`)),
    ).toBeInViewport({ ratio: 1 });
  for (const label of await labels(page).all()) {
    const b = await label.boundingBox();
    if (!b) continue; // out of the frame
    const apart =
      b.x + b.width <= box.x + 1 ||
      box.x + box.width <= b.x + 1 ||
      b.y + b.height <= box.y + 1 ||
      box.y + box.height <= b.y + 1;
    expect(apart, `${await label.textContent()} under the wait`).toBe(true);
  }
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("a trip or a resort's card: opening the one closes the other", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-29T09:40:00+09:00"));
  const trip = page.locator("[data-trip-status]");
  const card = page.locator("[data-ink-card]");
  const wait = page.locator("[data-name='wait']");
  // an address with both shows the trip. CI's runner draws slowly: each stage has its own limit
  await page.goto("/parchment?open=1&resort=goryu&from=cortina&to=jigatake");
  await expect(labels(page)).toHaveCount(10);
  await expect(trip).toContainText("10:10 → 12:28");
  await expect(wait).toBeInViewport({ ratio: 1 });
  await expect(card).toHaveCount(0);
  await expect(sheet(page)).toHaveAttribute("data-settled", "true");
  await labels(page)
    .and(page.locator("[data-parchment-resort='happo-one']"))
    .tap();
  await expect(card).toHaveAttribute("data-ink-card", "happo-one");
  await expect(page.locator("[data-trip-ride]")).toHaveCount(0);
  await expect(page).toHaveURL(/\?open=1&resort=happo-one$/);
  await page.locator("[data-trip-end='from']").selectOption("cortina");
  await page.locator("[data-trip-end='to']").selectOption("jigatake");
  await expect(card).toHaveCount(0);
  await expect(trip).toContainText("10:10 → 12:28");
  await expect(wait).toBeInViewport({ ratio: 1 });
  expect(errors).toEqual([]);
});

// TEMPORARY (PR 329): what CI's runner does in the order of steps that failed; goes with the next commit
for (const round of [1, 2, 3])
  test(`TEMPORARY the order that failed, ${round}`, async ({ page }) => {
    const start = performance.now();
    const say = (what: string) =>
      console.log(
        `    ${((performance.now() - start) / 1000).toFixed(1)} ${what}`,
      );
    page.on("console", (m) => m.text().startsWith("beat") && say(m.text()));
    page.on("requestfinished", (r) => {
      if (/journeys|bus.lines/.test(r.url())) say(r.url().slice(21, 45));
    });
    // each half second: how late the script's own timer is, the frames drawn since, the status line
    await page.addInitScript(() => {
      let last = performance.now();
      let frames = 0;
      const frame = () => {
        frames++;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      setInterval(() => {
        const now = performance.now();
        const status =
          document.querySelector("[data-trip-status]")?.textContent;
        const drawn = document.querySelectorAll("[data-trip-ride]").length;
        const named = document.querySelectorAll("[data-name='wait']").length;
        console.log(
          `beat ${Math.round(now)} late ${Math.round(now - last - 500)} frames ${frames} rides ${drawn} wait ${named} ${status}`,
        );
        last = now;
        frames = 0;
      }, 500);
    });
    await page.clock.setFixedTime(new Date("2026-12-29T09:40:00+09:00"));
    await page.goto("/parchment?open=1");
    await at(page, "valley");
    await page.locator("[data-trip-end='from']").selectOption("cortina");
    await page.locator("[data-trip-end='to']").selectOption("jigatake");
    const wait = page.locator("[data-name='wait']");
    await expect(wait).toHaveText("Wait 30 min");
    await expect(sheet(page)).toHaveAttribute("data-settled", "true");
    await expect(wait).toBeInViewport({ ratio: 1 });
    const size = await wait.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).fontSize),
    );
    expect(size).toBeGreaterThanOrEqual(14);
    const box = await wait.boundingBox();
    if (!box) throw new Error("no wait");
    // both ends of the trip are in the frame with it
    for (const end of ["cortina", "jigatake"])
      await expect(
        labels(page).and(page.locator(`[data-parchment-resort='${end}']`)),
      ).toBeInViewport({ ratio: 1 });
    for (const label of await labels(page).all()) {
      const b = await label.boundingBox();
      if (!b) continue; // out of the frame
      const apart =
        b.x + b.width <= box.x + 1 ||
        box.x + box.width <= b.x + 1 ||
        b.y + b.height <= box.y + 1 ||
        box.y + box.height <= b.y + 1;
      expect(apart, `${await label.textContent()} under the wait`).toBe(true);
    }
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    // a resort's card takes the trip's place, and the trip the card's
    const card = page.locator("[data-ink-card='happo-one']");
    await labels(page)
      .and(page.locator("[data-parchment-resort='happo-one']"))
      .tap();
    await expect(card).toBeVisible();
    await expect(page.locator("[data-trip-ride]")).toHaveCount(0);
    await expect(page).toHaveURL(/\?open=1&resort=happo-one$/);
    await page.locator("[data-trip-end='from']").selectOption("cortina");
    await page.locator("[data-trip-end='to']").selectOption("jigatake");
    await expect(card).toHaveCount(0);
    await expect(wait).toBeInViewport({ ratio: 1 });
    // an address with both shows the trip
    say("the address with both");
    await page.goto("/parchment?open=1&resort=goryu&from=cortina&to=jigatake");
    await expect(wait).toBeInViewport({ ratio: 1, timeout: 60_000 });
    say("the wait is there");
    await expect(page.locator("[data-ink-card]")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
