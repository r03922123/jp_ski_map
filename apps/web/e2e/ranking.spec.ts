import { expect, test } from "@playwright/test";

const HOTEL_HAKUBA = "/?from=36.69711,137.85393&mode=walk";

test("walk mode ranks every resort and re-sorts on demand", async ({
  page,
}) => {
  await page.goto(HOTEL_HAKUBA);
  const list = page.getByRole("list", { name: "Ranked resorts" });
  await expect(list.getByRole("listitem")).toHaveCount(10, { timeout: 20_000 });

  // default: the most new snow first, in the same four cells a row, 64 px high
  await expect(page.getByLabel("Sort by")).toHaveValue("new_snow");
  const first = list.getByRole("listitem").first();
  await expect(first.locator("[data-cell]")).toHaveCount(4);
  expect((await first.boundingBox())?.height).toBeCloseTo(64, 0);
  // only what a resort reported has a place; the others follow, whatever a model estimates
  const fallen = await list
    .locator("[data-cell='new-snow']")
    .evaluateAll((cells) =>
      cells.map((c) => {
        const cm = c.querySelector("[data-new-snow='reported']")?.textContent;
        return Number(cm?.match(/([\d.]+) cm/)?.[1] ?? -1);
      }),
    );
  expect(fallen).toEqual([...fallen].sort((a, b) => b - a));

  // nearest first, every walk labelled as an estimate
  await page.getByLabel("Sort by").selectOption("walk_time");
  await expect(page).toHaveURL(/sort=walk_time/);
  await expect(first).toContainText("Happo-One");
  await expect(first).toContainText("~ ");

  // only Happo-One is within a 30 min walk of the hotel (~19 min)
  await page.getByLabel("Max walk").selectOption("30");
  await expect(page).toHaveURL(/maxWalk=30/);
  await expect.poll(() => list.getByRole("listitem").count()).toBeLessThan(10);
  await expect(list.getByRole("listitem").first()).toContainText("Happo-One");
});

test("choosing a ranked resort draws its walk route", async ({ page }) => {
  await page.goto(HOTEL_HAKUBA);

  await page
    .getByRole("list", { name: "Ranked resorts" })
    .getByRole("button", { name: /Tsugaike/ })
    .click({ timeout: 20_000 });

  await expect(page.getByText(/^ETA ~ \d+/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.locator("main")).not.toHaveAttribute(
    "data-route-points",
    "0",
  );
  await expect(page).toHaveURL(/resort=tsugaike/);
  await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText(
    "Open-Meteo",
  );
});
