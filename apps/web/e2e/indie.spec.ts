import { expect, test } from "@playwright/test";
import { fixDay } from "./fixed-day";
import { at, labels } from "./parchment";

test("night atlas keeps the timetable and isolates its relief palette", async ({
  page,
}) => {
  await fixDay(page);
  await page.goto("/indie");
  await at(page, "valley");
  const ground = page.locator("[data-ink-ground]").first();
  await expect(ground).toHaveCSS("stroke", "rgb(200, 209, 203)");
  await expect(page.locator("[data-parchment-line]").first()).toHaveCSS(
    "stroke",
    "rgb(102, 250, 255)",
  );
  await expect(page.locator("[data-bus-key]")).toBeVisible();
  await labels(page).first().click();
  await expect(page.locator(".pm-card").first()).toBeVisible();
  await page.goto("/parchment?open=1");
  await at(page, "valley");
  await expect(ground).toHaveCSS("stroke", "rgb(74, 52, 33)");
});

test("reported snow darkens the terrain", async ({ page }) => {
  await fixDay(page);
  await page.goto("/indie");
  await expect(
    page.locator("[data-ink-resort] > g[stroke] > path").first(),
  ).toHaveCSS("stroke", "rgb(36, 23, 11)");
});
test("night rides have a dark casing and matching samples", async ({
  page,
}) => {
  await fixDay(page);
  await page.clock.setFixedTime(new Date("2026-12-29T09:40:00+09:00"));
  await page.goto("/indie?from=cortina&to=jigatake");
  const rides = page.locator("[data-trip-ride]");
  await expect(rides).toHaveCount(2);
  await expect(page.locator(".pm-sample").first()).toHaveCSS(
    "background-color",
    "rgb(9, 37, 52)",
  );
  await expect(
    page.locator("g:has(> [data-trip-ride]) > path").first(),
  ).toHaveCSS("stroke", "rgb(9, 37, 52)");
  for (const [i, color] of [
    "rgb(102, 250, 255)",
    "rgb(206, 171, 255)",
  ].entries()) {
    await expect(rides.nth(i)).toHaveCSS("stroke", color);
    await expect(page.locator(".pm-sample path").nth(i)).toHaveCSS(
      "stroke",
      color,
    );
  }
});
