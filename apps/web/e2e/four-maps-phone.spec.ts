import { expect, test } from "@playwright/test";
import { MARCH_20, onFixtureDay } from "./bus-fixture";
import { fixDay, skiDays } from "./fixed-day";
import { at } from "./parchment";
import { GPU, tableSeen } from "./table-state";

// SPEC-web-app v1.45.1, SPEC-hakuba-table T12 and SPEC-parchment-map on the owner's iPhone, whose
// browser leaves the page 390×675.
const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
test.use({
  ...GPU,
  storageState: tableSeen(new URL(BASE).origin, "full"),
  viewport: { width: 390, height: 675 },
  isMobile: true,
  hasTouch: true,
});

test("the next bus is in sight as soon as the trip opens", async ({ page }) => {
  await onFixtureDay(page);
  await page.route("**/api/bus/options**", (route) =>
    route.fulfill({ contentType: "application/json", body: MARCH_20 }),
  );
  await page.goto("/?from=36.69711,137.85393&mode=bus&resort=hakuba47");
  await page.getByLabel("Leave after").fill("2026-03-20T08:00");
  const time = page.getByText("08:11 → 08:39");
  await expect(time).toBeVisible();
  // once the sheet has come to rest
  await expect
    .poll(async () => {
      const box = await time.boundingBox();
      return (box?.y ?? 999) + (box?.height ?? 0);
    })
    .toBeLessThanOrEqual(675);

  // the rest of the row is a swipe away, and works
  const free = page.getByLabel("Free shuttles only");
  await free.check();
  await expect(free).toBeChecked();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test("the table: another layer, a coming day and its snowiest resort, a press each", async ({
  page,
}) => {
  await fixDay(page);
  // two forecasts 10 cm apart at night: a coming day is a range
  await page.route("**/api/snow/ski-days", (route) =>
    route.fulfill({
      json: skiDays.map((r) => ({
        ...r,
        days: r.days.map((d) => ({
          ...d,
          overnight: {
            ...d.overnight,
            estimates: d.overnight.estimates.map((e, i) => ({
              ...e,
              snowCm: e.snowCm + 10 * i,
            })),
          },
        })),
      })),
    }),
  );
  await page.goto("/?view=table");
  await page.locator("[data-now='snow']").tap();
  const legend = page.locator("[data-projection-legend]");
  await expect(legend).toHaveAttribute("data-projection-legend", "snow");
  await expect(legend.locator("[data-most-snow]")).toHaveCount(3);
  const box = await legend.boundingBox();
  expect(box?.height ?? 999).toBeLessThanOrEqual(675 * 0.45);

  // light words need a dark ground: the days' row took the light theme's once
  const ground = await legend
    .locator("fieldset:has([data-snow-day])")
    .evaluate((row) => {
      const c = document.createElement("canvas").getContext("2d");
      if (!c) return 255;
      c.fillStyle = getComputedStyle(row).backgroundColor;
      c.fillRect(0, 0, 1, 1);
      return Math.max(...c.getImageData(0, 0, 1, 1).data.slice(0, 3));
    });
  expect(ground).toBeLessThan(90);

  const labels = page.locator("[data-projected='snow']");
  await expect(labels).toHaveCount(10);
  // the card grows with its note: what is pressed next must not move from under the finger
  const top = async (of: string) =>
    Math.round((await legend.locator(of).first().boundingBox())?.y ?? -1);
  const [dayAt, tabAt] = [
    await top("[data-snow-day]"),
    await top("[data-layer-tab]"),
  ];
  await legend.locator("[data-snow-day='2026-12-24']").tap();
  await expect(legend).toContainText("lowest to highest forecast");
  // Happo-One on the 24th has a night of 10 or 20 and a daytime of 5.
  await expect(
    page.locator("[data-resort-marker='happo-one'] [data-projected='snow']"),
  ).toHaveText("15–25 cm");
  await expect(labels.filter({ hasText: "15–25 cm" })).toHaveCount(1);

  expect(await top("[data-snow-day]")).toBe(dayAt);
  // a name cut short is another resort's as well, in a phone's wide font too
  await legend.evaluate((card) => {
    card.style.fontFamily = "Verdana, 'DejaVu Sans', sans-serif";
  });
  expect(
    await legend
      .locator("[data-most-snow] > :first-child")
      .evaluateAll((all) =>
        all
          .filter((e) => e.scrollWidth > e.clientWidth)
          .map((e) => e.textContent),
      ),
  ).toEqual([]);

  await legend.locator("[data-layer-tab='lifts']").tap();
  await expect(legend).toHaveAttribute("data-projection-legend", "lifts");
  expect(await top("[data-layer-tab]")).toBe(tabAt);
  await legend.locator("[data-layer-tab='snow']").tap();
  const first = legend.locator("[data-most-snow]").first();
  const id = await first.getAttribute("data-most-snow");
  await first.tap();
  await expect(page.locator("[data-map-card]")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${id}`));

  // the legend went with the button, so focus is in the card, and comes back to the button
  await expect(page.locator("[data-map-card] :focus")).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(page.locator(`[data-most-snow='${id}']`)).toBeFocused();
});

test("the parchment says what its numbers are, and its buttons clear the card", async ({
  page,
}) => {
  await fixDay(page);
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  await expect(page.locator("[data-depth-key]")).toContainText("snow depth");
  await expect(page.locator("[data-parchment-resort]:visible")).toHaveCount(10);
  // a dot for each bus, which the key puts down to the timetable; names from closer up
  await expect(page.locator("[data-bus-dot]").first()).toBeAttached();
  await expect(page.locator("[data-bus-key]")).toContainText("timetable");
  await page.locator("[data-parchment-resort='goryu']").tap();
  await at(page, "resort");
  const card = await page.locator("[data-ink-card='goryu']").boundingBox();
  for (const name of ["Zoom in", "Zoom out"]) {
    const button = page.getByRole("button", { name });
    const box = await button.boundingBox();
    expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(
      card?.y ?? 0,
    );
    await button.tap(); // nothing lies over it
  }
});
